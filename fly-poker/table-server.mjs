/**
 * Always-on public table. The hand schedule is derived from the wall clock.
 * Redis (or memory) holds only the current round's crowd counts.
 *
 *   GET  /table-api/now
 *   POST /table-api/bet   { round, seats, token }
 */
import { createHmac, randomBytes } from 'node:crypto';
import { HOUSE, computePayouts } from './src/betting/house.js';
import {
  TABLE_PACE, TABLE_PACE_FAST, handPlan, lineupForRound, oddsForRound, publicSeed, slotAt, winnerSeats,
} from './src/house/schedule.js';

const CROWD_TTL_S = 90;

function json(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', 'access-control-allow-origin': '*' });
  res.end(JSON.stringify(body));
}

function readBody(req, limit = 1024) {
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

function secretBytes() {
  const raw = process.env.TABLE_SECRET || '';
  if (raw) return raw;
  if (process.env.VERCEL) return '';
  return 'local-table-secret';
}

function seedFor(round) {
  const secret = secretBytes();
  if (!secret) throw new Error('TABLE_SECRET is required on this host');
  const mac = createHmac('sha256', secret).update(`hand:${round}`).digest();
  return publicSeed(mac.readUInt32BE(0), round);
}

function redisEnv() {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || '';
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || '';
  return url && token ? { url: url.replace(/\/+$/, ''), token } : null;
}

function createCrowdStore() {
  const creds = redisEnv();
  if (!creds && process.env.VERCEL && process.env.PARTY_ALLOW_MEMORY !== '1') {
    return { kind: 'none' };
  }
  if (creds && process.env.PARTY_STORE !== 'memory') return createRedisCrowd(creds);
  return createMemoryCrowd();
}

function createMemoryCrowd() {
  const rounds = new Map();
  const seen = new Map();
  const row = (round) => {
    if (!rounds.has(round)) rounds.set(round, { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 });
    return rounds.get(round);
  };
  return {
    kind: 'memory',
    async counts(round) { return { ...row(round) }; },
    async add(round, token, seats) {
      const key = `${round}:${token}`;
      const had = seen.get(key) || new Set();
      const cur = row(round);
      for (const seat of seats) {
        if (had.has(seat)) continue;
        had.add(seat);
        cur[seat] = (cur[seat] || 0) + 1;
      }
      seen.set(key, had);
      for (const old of [...rounds.keys()]) if (old < round - 1) rounds.delete(old);
      for (const old of [...seen.keys()]) if (!old.startsWith(`${round}:`) && !old.startsWith(`${round - 1}:`)) seen.delete(old);
      return { ...cur };
    },
  };
}

function createRedisCrowd({ url, token }) {
  async function cmd(args) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(args),
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok || payload.error) throw new Error(payload.error || `Redis ${res.status}`);
    return payload.result;
  }
  async function pipe(rows) {
    const res = await fetch(`${url}/pipeline`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(rows),
    });
    const payload = await res.json().catch(() => []);
    if (!res.ok) throw new Error('Redis pipeline failed');
    for (const row of payload) if (row?.error) throw new Error(row.error);
    return payload;
  }
  const crowdKey = (round) => `flytable:crowd:${round}`;
  const seenKey = (round, tok) => `flytable:seen:${round}:${tok}`;

  return {
    kind: 'redis',
    async counts(round) {
      const raw = await cmd(['HGETALL', crowdKey(round)]);
      const out = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };
      if (Array.isArray(raw)) {
        for (let i = 0; i < raw.length; i += 2) out[Number(raw[i])] = Number(raw[i + 1]) || 0;
      } else if (raw && typeof raw === 'object') {
        for (const [k, v] of Object.entries(raw)) out[Number(k)] = Number(v) || 0;
      }
      return out;
    },
    async add(round, tok, seats) {
      const key = seenKey(round, tok);
      const prev = new Set(String(await cmd(['GET', key]) || '').split(',').filter(Boolean).map(Number));
      const next = new Set([...prev, ...seats]);
      const added = [...next].filter((seat) => !prev.has(seat));
      await cmd(['SET', key, [...next].join(','), 'EX', CROWD_TTL_S]);
      if (added.length) {
        const rows = added.map((seat) => ['HINCRBY', crowdKey(round), String(seat), 1]);
        rows.push(['EXPIRE', crowdKey(round), CROWD_TTL_S]);
        await pipe(rows);
      }
      return this.counts(round);
    },
  };
}

export function createTableServer({ now = () => Date.now(), crowd = createCrowdStore() } = {}) {
  const cache = new Map();

  function paceFor(fast) {
    const allowFast = process.env.PARTY_ALLOW_FAST === '1' || !process.env.VERCEL;
    return fast && allowFast ? TABLE_PACE_FAST : TABLE_PACE;
  }

  function plan(round, pace) {
    const key = `${round}:${pace.betMs}`;
    if (!cache.has(key)) cache.set(key, handPlan(seedFor(round), round, pace));
    if (cache.size > 8) cache.delete(cache.keys().next().value);
    return cache.get(key);
  }

  async function snapshot(fast) {
    if (crowd.kind === 'none') throw new Error('The public table needs Redis on this host');
    if (!secretBytes()) throw new Error('TABLE_SECRET is required on this host');
    const pace = paceFor(fast);
    const slot = slotAt(now(), pace);
    const odds = oddsForRound();
    const counts = await crowd.counts(slot.round);
    const body = {
      table: 1,
      round: slot.round,
      phase: slot.phase,
      leftMs: slot.leftMs,
      elapsedMs: slot.phaseElapsed,
      lineup: lineupForRound(),
      odds: odds.map((row) => ({ id: row.id, name: row.name, odds: row.odds })),
      crowd: counts,
      pace: { betMs: pace.betMs, playMs: pace.playMs, holdMs: pace.holdMs },
    };
    if (slot.round > 1) {
      const prev = plan(slot.round - 1, pace);
      body.prev = { round: slot.round - 1, winnerSeats: winnerSeats(prev.winners), handName: prev.handName };
    }
    if (slot.phase !== 'betting') {
      const hand = plan(slot.round, pace);
      body.hand = {
        round: hand.round,
        seed: hand.seed,
        actions: hand.actions,
        seq: hand.seq,
        dealMs: hand.dealMs,
        stepMs: hand.stepMs,
        elapsedMs: slot.phase === 'playing' ? slot.phaseElapsed : pace.playMs,
      };
      if (slot.phase === 'settled') {
        body.hand.hash = hand.hash;
        body.winners = hand.winners;
        body.winnerSeats = winnerSeats(hand.winners);
        body.handName = hand.handName;
      }
    }
    return body;
  }

  return {
    crowd,
    snapshot,
    handle(req, res, url) {
      if (!url.pathname.startsWith('/table-api/')) return false;
      if (req.method === 'OPTIONS') {
        res.writeHead(204, {
          'access-control-allow-origin': '*',
          'access-control-allow-methods': 'GET, POST, OPTIONS',
          'access-control-allow-headers': 'content-type',
        });
        res.end();
        return true;
      }
      const route = url.pathname.slice('/table-api/'.length);
      const fast = url.searchParams.get('fast') === '1';
      if (route === 'now' && req.method === 'GET') {
        snapshot(fast).then((body) => json(res, 200, body)).catch((error) => {
          json(res, 503, { error: error.message === 'TABLE_SECRET is required on this host' || error.message === 'The public table needs Redis on this host' ? error.message : 'The table is unavailable' });
        });
        return true;
      }
      if (route === 'bet' && req.method === 'POST') {
        readBody(req).then(async (body) => {
          const slot = slotAt(now(), paceFor(fast));
          if (slot.phase !== 'betting' || Number(body.round) !== slot.round) {
            return json(res, 409, { error: 'Betting is closed' });
          }
          const seats = [...new Set((body.seats || []).map(Number).filter((n) => n >= 1 && n <= 6))];
          if (!seats.length) return json(res, 400, { error: 'Pick a fly first' });
          const token = String(body.token || '').slice(0, 48) || randomBytes(8).toString('hex');
          const counts = await crowd.add(slot.round, token, seats);
          json(res, 200, { crowd: counts, round: slot.round });
        }).catch(() => json(res, 400, { error: 'bad request' }));
        return true;
      }
      json(res, 404, { error: 'not found' });
      return true;
    },
  };
}

export function settleVisit(bets, winnerSeatsList, oddsHundredths) {
  return computePayouts(bets, winnerSeatsList, oddsHundredths);
}

export { HOUSE };

let singleton;
export function getTableServer() {
  if (!singleton) singleton = createTableServer();
  return singleton;
}
