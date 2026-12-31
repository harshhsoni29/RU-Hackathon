/**
 * Runs party rooms so players on different devices can meet.
 *
 *   GET  /party-api/ping
 *   GET  /party-api/play?kind=open|host|join&name=&mode=&code=&token=   event stream
 *   GET  /party-api/state?token=                                         poll fallback
 *   POST /party-api/send  { token, intent } | { token, leave: true }
 *
 * Room state lives in a shared store. Each request restores the host, ticks due
 * timers, applies the intent, and writes the snapshot back. That is what lets
 * two Vercel Function instances share a match.
 */
import { randomBytes, randomInt } from 'node:crypto';
import { makeRoomCode, normalizeRoomCode } from './src/party/codes.js';
import { createStoreClock } from './src/party/clock.js';
import { createRoomHost } from './src/party/host.js';
import { pickLobby } from './src/party/matchmaking.js';
import { MODES, mergeConfig } from './src/party/rules.js';
import { MSG, message } from './src/party/schema.js';
import { createStore, storeKind } from './src/party/store.js';

const FAST = { rounds: 4, betMs: 5000, dealMs: 500, stepMs: 150, handMaxMs: 2500, tailMs: 300, holdMs: 1500, halftimeMs: 6000, botMs: [200, 800], lobbyMs: 4000, rematchMs: 6000 };
const TOKEN_RE = /^[A-Za-z0-9_-]{16,48}$/;
const PUBLIC_ERRORS = new Set([
  'All rooms are busy. Try again soon.',
  'The game is full. Try again soon.',
  'Unknown way to join',
  'That seat is gone',
  'This room has closed',
  'Room is busy',
  'Online play needs Redis on this host',
  'Too many rooms from this address. Try again later.',
  'slow down',
]);

const rand = () => randomInt(2 ** 32) / 2 ** 32;

function json(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', 'access-control-allow-origin': '*' });
  res.end(JSON.stringify(body));
}

function publicError(error) {
  const msg = error?.message || '';
  if (PUBLIC_ERRORS.has(msg) || msg.startsWith('No room ')) return msg;
  return 'The room could not be updated';
}

function clientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) return forwarded.split(',')[0].trim().slice(0, 64);
  return req.socket?.remoteAddress || 'local';
}

function readBody(req, limit = 2048) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const parts = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) { req.resume(); reject(new Error('too large')); return; }
      parts.push(chunk);
    });
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(parts).toString('utf8') || '{}')); } catch (error) { reject(error); }
    });
    req.on('error', reject);
  });
}

function vercelNeedsRedis() {
  return Boolean(process.env.VERCEL) && storeKind() !== 'redis' && process.env.PARTY_ALLOW_MEMORY !== '1';
}

function stamp(room) {
  return JSON.stringify({
    seats: room.seats, snap: room.snap, eventNo: room.eventNo, drop: room.drop, closed: room.closed,
  });
}

function dueAt(room, graceMs) {
  const times = (room.snap?.clock?.timers || []).map((row) => row.at).filter((n) => Number.isFinite(n));
  for (const seat of Object.values(room.seats || {})) {
    if (!seat.connected) times.push((seat.leftAt || 0) + graceMs);
  }
  return times.length ? Math.min(...times) : Date.now() + 60000;
}

function pollWait(room) {
  const phase = room?.snap?.match?.phase;
  if (phase === 'betting') return 400;
  if (phase === 'playing' || phase === 'settled') return 550;
  if (phase === 'over') return 1400;
  return 900;
}

export function createPartyServer({
  config = {}, maxRooms = 100, maxPlayers = 400, beatMs = 15000, allowFast = false,
  store = createStore(), graceMs = 45000, tickMs = 200, streamMs = 0, maxCreates = 8,
} = {}) {
  const streams = new Map(); // token -> { res, id, code }
  const creates = new Map(); // ip -> timestamps
  const kind = store.kind;
  const limitStream = streamMs || (process.env.VERCEL ? 240000 : 0);

  const beat = setInterval(() => {
    for (const s of streams.values()) {
      try { s.res.write(': beat\n\n'); } catch { /* closed */ }
    }
  }, beatMs);
  beat.unref?.();

  const ticker = tickMs ? setInterval(() => { tickAll().catch(() => {}); }, tickMs) : null;
  ticker?.unref?.();

  function roomConfig(fast) {
    return fast ? { ...config, ...FAST } : config;
  }

  function makeHost(room, outbox) {
    const clock = createStoreClock();
    const host = createRoomHost({
      code: room.code,
      config: roomConfig(room.fast),
      mode: room.mode,
      open: room.open,
      online: true,
      seed: room.seed,
      clock,
      snapshot: room.snap || null,
      send(id, msg) { outbox.push({ to: id, msg }); },
      onDrop: (id) => { room.drop = room.drop || []; room.drop.push(id); },
    });
    return { host, clock };
  }

  async function loadRoom(code) {
    return store.getRoom(code);
  }

  async function saveRoom(room) {
    room.updatedAt = Date.now();
    room.version = (room.version || 0) + 1;
    room.nextDue = dueAt(room, graceMs);
    await store.putRoom(room.code, room);
  }

  function applyOutbox(room, outbox) {
    room.eventNo = room.eventNo || 0;
    room.events = room.events || [];
    for (const row of outbox) {
      room.eventNo += 1;
      room.events.push({ n: room.eventNo, to: row.to, msg: row.msg });
    }
    if (room.events.length > 120) room.events = room.events.slice(-80);
  }

  function fanout(room, outbox) {
    for (const row of outbox) {
      for (const s of streams.values()) {
        if (s.code === room.code && s.id === row.to) {
          if (s.res.writableEnded || s.res.destroyed) continue;
          try { s.res.write(`data: ${JSON.stringify(row.msg)}\n\n`); } catch { /* closed */ }
        }
      }
    }
  }

  async function dropSeat(room, host, id, reason) {
    const seat = room.seats[id];
    if (!seat) return;
    delete room.seats[id];
    await store.delSession(seat.token);
    const live = streams.get(seat.token);
    if (live) {
      try {
        if (reason) live.res.write(`data: ${JSON.stringify(message(MSG.CLOSED, { reason }))}\n\n`);
        live.res.end();
      } catch { /* closed */ }
      streams.delete(seat.token);
    }
    host.leave(id);
  }

  async function expire(room, host) {
    const now = Date.now();
    for (const [id, seat] of Object.entries(room.seats)) {
      if (seat.connected) continue;
      if (now - (seat.leftAt || 0) < graceMs) continue;
      await dropSeat(room, host, id, 'You left the room');
    }
    for (const id of room.drop || []) {
      const seat = room.seats[id];
      if (!seat) continue;
      delete room.seats[id];
      await store.delSession(seat.token);
      room.closing = room.closing || [];
      room.closing.push(seat.token);
    }
    room.drop = [];
  }

  function closeDropped(room) {
    for (const token of room.closing || []) {
      const live = streams.get(token);
      if (live) {
        try { live.res.end(); } catch { /* closed */ }
        streams.delete(token);
      }
    }
    room.closing = [];
  }

  async function withRoom(code, fn) {
    return store.withLock(code, async () => {
      const room = await loadRoom(code);
      if (!room || room.closed) return fn(null, null);
      const before = stamp(room);
      const outbox = [];
      const { host } = makeHost(room, outbox);
      host.tick();
      const result = await fn(room, host, outbox);
      await expire(room, host);
      room.snap = host.snapshot();
      applyOutbox(room, outbox);
      const changed = stamp(room) !== before || outbox.length > 0;
      if (!Object.keys(room.seats).length) {
        host.close();
        room.closed = true;
        await store.delRoom(code);
        await refreshHint();
      } else if (changed) {
        await saveRoom(room);
      }
      fanout(room, outbox);
      closeDropped(room);
      return result;
    });
  }

  async function tickAll() {
    const codes = await store.listCodes();
    const now = Date.now();
    for (const code of codes) {
      try {
        const meta = store.getMeta ? await store.getMeta(code) : { nextDue: 0 };
        if (meta.nextDue && now < meta.nextDue) continue;
        await withRoom(code, async () => {});
      } catch { /* one room */ }
    }
  }

  function allowCreate(ip) {
    const now = Date.now();
    const window = (creates.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000);
    if (window.length >= maxCreates) {
      creates.set(ip, window);
      return false;
    }
    window.push(now);
    creates.set(ip, window);
    return true;
  }

  async function openRoom(mode, open, fast) {
    const codes = await store.listCodes();
    if (codes.length >= maxRooms) throw new Error('All rooms are busy. Try again soon.');
    let code;
    do code = makeRoomCode(rand); while (codes.includes(code) || await store.getRoom(code));
    const room = {
      code, open, fast, mode, seed: randomInt(2 ** 32), seats: {}, snap: null,
      version: 0, eventNo: 0, events: [], drop: [], closed: false, nextDue: Date.now() + 1000,
    };
    await store.putRoom(code, room);
    await refreshHint();
    return room;
  }

  /** Find a room and take a seat in it. `seat(room)` resolves false if the room closed first. */
  async function enterRoom(kindName, code, mode, fast, seat) {
    const must = async (room) => {
      if (!await seat(room)) throw new Error('This room has closed');
      return room;
    };
    if (kindName === 'host') return must(await openRoom(mode, false, fast));
    if (kindName === 'join') {
      const room = await store.getRoom(normalizeRoomCode(code));
      if (!room || room.closed) throw new Error(`No room ${normalizeRoomCode(code) || 'with that code'}`);
      return must(room);
    }
    if (kindName !== 'open') throw new Error('Unknown way to join');
    // Seat the player before letting the next one look: a room with nobody in it is never picked,
    // so players arriving together would each open their own.
    return store.withLock(`mm:${mode}:${fast ? 1 : 0}`, async () => {
      const list = [];
      for (const c of await store.listCodes()) {
        const room = await store.getRoom(c);
        if (!room || !room.open || room.fast !== fast || room.closed) continue;
        const humans = Object.keys(room.seats).length;
        const running = Boolean(room.snap?.match) && room.snap.match.phase !== 'over';
        list.push({ mode: room.snap?.nextMode || room.mode, humans, running, round: room.snap?.match?.round || 0, room });
      }
      const size = mergeConfig(config).quickPlaySize;
      const found = pickLobby(list, mode, size, rand)?.room;
      if (found && await seat(found)) return found;
      return must(await openRoom(mode, true, fast));
    });
  }

  async function attach(req, res, q) {
    res.writeHead(200, {
      'content-type': 'text/event-stream', 'cache-control': 'no-store',
      'x-accel-buffering': 'no', 'access-control-allow-origin': '*',
    });
    res.flushHeaders();

    const refuse = (error) => {
      res.end(`event: refused\ndata: ${JSON.stringify({ error })}\n\n`);
    };

    if (vercelNeedsRedis()) return refuse('Online play needs Redis on this host');
    if ((req.url || '').length > 800) return refuse('bad request');

    const tokenIn = q.get('token');
    if (tokenIn && !TOKEN_RE.test(tokenIn)) return refuse('That seat is gone');
    let session = tokenIn ? await store.getSession(tokenIn) : null;
    let room;
    let playerId;
    let token = tokenIn;

    const takeSeat = (code) => withRoom(code, async (live, host) => {
      if (!live) return false;
      live.seats[playerId] = {
        token, name: (q.get('name') || live.seats[playerId]?.name || '').slice(0, 40),
        connected: true, seenAt: Date.now(), leftAt: 0,
      };
      host.join(playerId, live.seats[playerId].name);
      return true;
    });

    try {
      if (session) {
        room = await store.getRoom(session.code);
        if (!room || !room.seats[session.playerId]) throw new Error('That seat is gone');
        playerId = session.playerId;
        if (!await takeSeat(room.code)) throw new Error('This room has closed');
      } else {
        let players = 0;
        for (const c of await store.listCodes()) {
          const r = await store.getRoom(c);
          players += r ? Object.keys(r.seats).length : 0;
        }
        if (players >= maxPlayers) throw new Error('The game is full. Try again soon.');
        const kindName = q.get('kind');
        if (kindName === 'host' || kindName === 'open') {
          if (!allowCreate(clientIp(req))) throw new Error('Too many rooms from this address. Try again later.');
        }
        const mode = MODES.includes(q.get('mode')) ? q.get('mode') : 'traditional';
        playerId = `p${randomBytes(6).toString('hex')}`;
        token = randomBytes(24).toString('base64url');
        room = await enterRoom(kindName, q.get('code'), mode, allowFast && q.get('fast') === '1', async ({ code }) => {
          session = { token, playerId, code };
          await store.putSession(token, session);
          return takeSeat(code);
        });
      }
    } catch (error) {
      // A failed reconnect keeps its saved seat, so the player can try again.
      if (session && token !== tokenIn) await store.delSession(token);
      return refuse(publicError(error));
    }

    const live = await store.getRoom(room.code);
    res.write(`event: hello\ndata: ${JSON.stringify({ token, playerId, code: room.code, eventNo: live?.eventNo || 0 })}\n\n`);
    streams.set(token, { res, id: playerId, code: room.code });

    let seen = 0;
    let lastVer = live?.version || 0;
    const pushNew = async () => {
      const cur = await store.getRoom(room.code);
      if (!cur) {
        if (!res.writableEnded && !res.destroyed) {
          try { res.write(`data: ${JSON.stringify(message(MSG.CLOSED, { reason: 'The room closed' }))}\n\n`); res.end(); } catch { /* closed */ }
        }
        return false;
      }
      lastVer = cur.version || lastVer;
      for (const ev of cur.events || []) {
        if (ev.n <= seen || ev.to !== playerId) continue;
        seen = ev.n;
        if (res.writableEnded || res.destroyed) return false;
        try { res.write(`data: ${JSON.stringify(ev.msg)}\n\n`); } catch { return false; }
        if (ev.msg?.type === MSG.CLOSED) {
          try { res.end(); } catch { /* closed */ }
          return false;
        }
      }
      return cur;
    };
    await pushNew();

    const started = Date.now();
    let poll = 0;
    const schedule = (ms) => {
      poll = setTimeout(loop, ms);
    };
    const loop = async () => {
      if (res.writableEnded || res.destroyed) return;
      if (limitStream && Date.now() - started > limitStream) {
        try { res.end(); } catch { /* closed */ }
        return;
      }
      let wait = 900;
      try {
        const meta = store.getMeta ? await store.getMeta(room.code) : { version: lastVer + 1, nextDue: 0 };
        const due = !meta.nextDue || Date.now() >= meta.nextDue;
        if (due) {
          try { await withRoom(room.code, async () => {}); } catch { /* busy */ }
        }
        if (due || meta.version !== lastVer) {
          const cur = await pushNew();
          if (!cur) return;
          wait = pollWait(cur);
        } else {
          wait = Math.max(300, Math.min(pollWait({ snap: { match: { phase: '' } } }), (meta.nextDue || Date.now() + 900) - Date.now()));
        }
      } catch { /* keep polling */ }
      if (!res.writableEnded && !res.destroyed) schedule(wait);
    };
    schedule(400);

    const close = async () => {
      clearTimeout(poll);
      streams.delete(token);
      try {
        await withRoom(room.code, async (cur) => {
          if (!cur?.seats[playerId]) return;
          cur.seats[playerId].connected = false;
          cur.seats[playerId].leftAt = Date.now();
        });
      } catch { /* room gone */ }
    };
    req.on('close', () => { close(); });
  }

  async function post(req, res) {
    if (vercelNeedsRedis()) return json(res, 503, { error: 'Online play needs Redis on this host' });
    if ((req.url || '').length > 800) return json(res, 400, { error: 'bad request' });
    let body;
    try { body = await readBody(req); } catch { return json(res, 400, { error: 'bad request' }); }
    if (body?.token && !TOKEN_RE.test(body.token)) return json(res, 404, { error: 'not in a room' });
    const session = body?.token ? await store.getSession(body.token) : null;
    if (!session && body?.leave) return json(res, 200, {});
    if (!session) return json(res, 404, { error: 'not in a room' });
    const room = await store.getRoom(session.code);
    if (!room?.seats[session.playerId]) return json(res, 404, { error: 'not in a room' });

    if (body.leave) {
      await withRoom(session.code, async (cur, host) => {
        if (!cur) return;
        await dropSeat(cur, host, session.playerId);
      });
      return json(res, 200, {});
    }

    try {
      let limited = false;
      await withRoom(session.code, async (cur, host) => {
        if (!cur?.seats[session.playerId]) return;
        const seat = cur.seats[session.playerId];
        const now = Date.now();
        if (now - (seat.window || 0) > 5000) { seat.window = now; seat.count = 0; }
        seat.count = (seat.count || 0) + 1;
        seat.seenAt = now;
        if (seat.count > 30) { limited = true; return; }
        host.receive(session.playerId, body.intent);
      });
      if (limited) return json(res, 429, { error: 'slow down' });
    } catch (error) {
      return json(res, 500, { error: publicError(error) });
    }
    return json(res, 200, {});
  }

  async function state(req, res, q) {
    if (vercelNeedsRedis()) return json(res, 503, { error: 'Online play needs Redis on this host' });
    const token = q.get('token');
    if (!token || !TOKEN_RE.test(token)) return json(res, 404, { error: 'not in a room' });
    const session = await store.getSession(token);
    if (!session) return json(res, 404, { error: 'not in a room' });
    let payload = null;
    try {
      await withRoom(session.code, async (cur, host) => {
        if (!cur?.seats[session.playerId]) return;
        cur.seats[session.playerId].connected = true;
        cur.seats[session.playerId].seenAt = Date.now();
        const view = host.view(session.playerId);
        const type = view.match ? ({ betting: MSG.ROUND, playing: MSG.LOCK, settled: MSG.SETTLE, over: MSG.END }[view.match.phase]) : MSG.LOBBY;
        payload = { hello: { token: session.token, playerId: session.playerId, code: session.code }, msg: message(type, { room: view }) };
      });
    } catch (error) {
      return json(res, 500, { error: publicError(error) });
    }
    if (!payload) return json(res, 404, { error: 'not in a room' });
    return json(res, 200, payload);
  }

  let roomHint = 0;
  const refreshHint = async () => { roomHint = (await store.listCodes()).length; };

  return {
    get rooms() { return roomHint; },
    store,
    async roomCount() { await refreshHint(); return roomHint; },
    handle(req, res, url) {
      if (req.method === 'OPTIONS' && url.pathname.startsWith('/party-api/')) {
        res.writeHead(204, {
          'access-control-allow-origin': '*',
          'access-control-allow-methods': 'GET, POST, OPTIONS',
          'access-control-allow-headers': 'content-type',
        });
        res.end();
        return true;
      }
      if (!url.pathname.startsWith('/party-api/')) return false;
      const route = url.pathname.slice('/party-api/'.length);
      if (route === 'ping' && req.method === 'GET') {
        if (vercelNeedsRedis()) json(res, 503, { party: 0, error: 'Online play needs Redis on this host' });
        else json(res, 200, { party: 1, store: kind });
      } else if (route === 'play' && req.method === 'GET') attach(req, res, url.searchParams).catch(() => { try { res.end(); } catch { /* closed */ } });
      else if (route === 'state' && req.method === 'GET') state(req, res, url.searchParams).catch(() => json(res, 500, { error: 'state failed' }));
      else if (route === 'send' && req.method === 'POST') post(req, res).catch(() => { try { res.destroy(); } catch { /* closed */ } });
      else json(res, 404, { error: 'not found' });
      return true;
    },
    close() {
      clearInterval(beat);
      if (ticker) clearInterval(ticker);
      for (const s of streams.values()) {
        try { s.res.end(); } catch { /* closed */ }
      }
      streams.clear();
    },
  };
}

let singleton;
export function getPartyServer() {
  if (!singleton) {
    const redis = storeKind() === 'redis';
    singleton = createPartyServer({
      allowFast: process.env.PARTY_ALLOW_FAST === '1' || !process.env.VERCEL,
      tickMs: process.env.VERCEL || redis ? 0 : 200,
      streamMs: Number(process.env.PARTY_STREAM_MS) || 0,
    });
  }
  return singleton;
}
