/**
 * Shared room store. Memory is enough for one local process. File storage lets two
 * local processes share rooms. Redis (Upstash REST) is the store that works across
 * Vercel Function instances.
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOM_TTL_S = 60 * 60 * 4;
const LOCK_MS = 8000;
const UNLOCK = 'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end';

function redisEnv() {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || '';
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || '';
  return url && token ? { url: url.replace(/\/+$/, ''), token } : null;
}

export function storeKind() {
  if (process.env.PARTY_STORE === 'memory') return 'memory';
  if (process.env.PARTY_STORE === 'file' || process.env.PARTY_STORE_DIR) return 'file';
  if (process.env.PARTY_STORE === 'redis' || redisEnv()) return 'redis';
  return 'memory';
}

export function createStore(kind = storeKind()) {
  if (kind === 'file') return createFileStore(process.env.PARTY_STORE_DIR || path.join(process.cwd(), '.party-store'));
  if (kind === 'redis') {
    const creds = redisEnv();
    if (!creds) throw new Error('Redis store needs UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN');
    return createRedisStore(creds);
  }
  return createMemoryStore();
}

function createMemoryStore() {
  const rooms = new Map();
  const sessions = new Map();
  const locks = new Map();
  const versions = new Map();
  return {
    kind: 'memory',
    async getRoom(code) { return rooms.has(code) ? structuredClone(rooms.get(code)) : null; },
    async putRoom(code, room) {
      rooms.set(code, structuredClone(room));
      versions.set(code, room.version || 0);
    },
    async delRoom(code) { rooms.delete(code); versions.delete(code); },
    async listCodes() { return [...rooms.keys()]; },
    async getVersion(code) { return versions.get(code) || 0; },
    async getMeta(code) {
      const room = rooms.get(code);
      return room ? { version: room.version || 0, nextDue: room.nextDue || 0 } : { version: 0, nextDue: 0 };
    },
    async getSession(token) { return sessions.has(token) ? structuredClone(sessions.get(token)) : null; },
    async putSession(token, session) { sessions.set(token, structuredClone(session)); },
    async delSession(token) { sessions.delete(token); },
    async withLock(code, fn) {
      const prev = locks.get(code) || Promise.resolve();
      let release;
      const next = new Promise((resolve) => { release = resolve; });
      locks.set(code, prev.then(() => next));
      await prev;
      try { return await fn(); }
      finally {
        release();
        if (locks.get(code) === next) locks.delete(code);
      }
    },
  };
}

function createFileStore(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const roomPath = (code) => path.join(dir, `room-${code}.json`);
  const tokPath = (token) => path.join(dir, `tok-${token}.json`);
  const lockPath = (code) => path.join(dir, `lock-${code}`);

  const read = (file) => {
    try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
    catch { return null; }
  };
  const write = (file, value) => {
    const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(value));
    fs.renameSync(tmp, file);
  };

  return {
    kind: 'file',
    async getRoom(code) { return read(roomPath(code)); },
    async putRoom(code, room) { write(roomPath(code), room); },
    async delRoom(code) { try { fs.unlinkSync(roomPath(code)); } catch { /* gone */ } },
    async listCodes() {
      return fs.readdirSync(dir).filter((n) => n.startsWith('room-') && n.endsWith('.json')).map((n) => n.slice(5, -5));
    },
    async getVersion(code) { return read(roomPath(code))?.version || 0; },
    async getMeta(code) {
      const room = read(roomPath(code));
      return room ? { version: room.version || 0, nextDue: room.nextDue || 0 } : { version: 0, nextDue: 0 };
    },
    async getSession(token) { return read(tokPath(token)); },
    async putSession(token, session) { write(tokPath(token), session); },
    async delSession(token) { try { fs.unlinkSync(tokPath(token)); } catch { /* gone */ } },
    async withLock(code, fn) {
      const file = lockPath(code);
      const start = Date.now();
      for (;;) {
        try {
          const fd = fs.openSync(file, 'wx');
          fs.writeFileSync(fd, String(process.pid));
          fs.closeSync(fd);
          break;
        } catch (error) {
          if (error.code !== 'EEXIST') throw error;
          try {
            const age = Date.now() - fs.statSync(file).mtimeMs;
            if (age > LOCK_MS) fs.unlinkSync(file);
          } catch { /* raced */ }
          if (Date.now() - start > LOCK_MS) throw new Error('Room is busy');
          await new Promise((r) => setTimeout(r, 15));
        }
      }
      try { return await fn(); }
      finally { try { fs.unlinkSync(file); } catch { /* gone */ } }
    },
  };
}

function createRedisStore({ url, token }) {
  async function request(pathname, body) {
    const res = await fetch(`${url}${pathname}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    const payload = await res.json().catch(() => ({}));
    if (res.status === 401) throw new Error(payload.error || 'WRONGPASS invalid password');
    if (Array.isArray(payload)) {
      for (const row of payload) if (row?.error) throw new Error(row.error);
      return payload;
    }
    if (!res.ok || payload.error) throw new Error(payload.error || `Redis ${res.status}`);
    return payload.result;
  }
  const cmd = (args) => request('', args);
  const pipe = (rows) => request('/pipeline', rows);

  const roomKey = (code) => `flyparty:room:${code}`;
  const verKey = (code) => `flyparty:ver:${code}`;
  const tokKey = (tok) => `flyparty:tok:${tok}`;
  const lockKey = (code) => `flyparty:lock:${code}`;
  const indexKey = 'flyparty:rooms';

  return {
    kind: 'redis',
    async getRoom(code) {
      const raw = await cmd(['GET', roomKey(code)]);
      return raw ? JSON.parse(raw) : null;
    },
    async putRoom(code, room) {
      await pipe([
        ['SET', roomKey(code), JSON.stringify(room), 'EX', ROOM_TTL_S],
        ['SET', verKey(code), `${room.version || 0}|${room.nextDue || 0}`, 'EX', ROOM_TTL_S],
        ['SADD', indexKey, code],
      ]);
    },
    async delRoom(code) {
      await pipe([
        ['DEL', roomKey(code)],
        ['DEL', verKey(code)],
        ['SREM', indexKey, code],
      ]);
    },
    async listCodes() {
      const codes = await cmd(['SMEMBERS', indexKey]) || [];
      if (!codes.length) return [];
      const lives = await pipe(codes.map((code) => ['EXISTS', roomKey(code)]));
      const live = [];
      const gone = [];
      codes.forEach((code, i) => {
        if (lives[i]?.result) live.push(code);
        else gone.push(code);
      });
      if (gone.length) await cmd(['SREM', indexKey, ...gone]);
      return live;
    },
    async getVersion(code) {
      const meta = await this.getMeta(code);
      return meta.version;
    },
    async getMeta(code) {
      const raw = await cmd(['GET', verKey(code)]);
      if (!raw) return { version: 0, nextDue: 0 };
      const [version, nextDue] = String(raw).split('|');
      return { version: Number(version) || 0, nextDue: Number(nextDue) || 0 };
    },
    async getSession(tok) {
      const raw = await cmd(['GET', tokKey(tok)]);
      return raw ? JSON.parse(raw) : null;
    },
    async putSession(tok, session) {
      await cmd(['SET', tokKey(tok), JSON.stringify(session), 'EX', ROOM_TTL_S]);
    },
    async delSession(tok) { await cmd(['DEL', tokKey(tok)]); },
    async withLock(code, fn) {
      const key = lockKey(code);
      const id = `${process.pid}-${Date.now()}-${Math.random()}`;
      const start = Date.now();
      for (;;) {
        const ok = await cmd(['SET', key, id, 'NX', 'PX', LOCK_MS]);
        if (ok === 'OK') break;
        if (Date.now() - start > LOCK_MS) throw new Error('Room is busy');
        await new Promise((r) => setTimeout(r, 25));
      }
      try { return await fn(); }
      finally {
        await cmd(['EVAL', UNLOCK, 1, key, id]);
      }
    },
  };
}
