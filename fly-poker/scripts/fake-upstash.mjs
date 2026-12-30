/**
 * Local stand-in for the Upstash Redis REST API.
 * Speaks the documented JSON command, pipeline, and error shapes.
 *
 *   POST /                 ["SET","k","v","EX",10]
 *   POST /pipeline         [["GET","k"],["SET","k","v"]]
 *   GET  /get/k
 *   Authorization: Bearer <token>
 */
import http from 'node:http';

export function createFakeUpstash({ token = 'test-token' } = {}) {
  const data = new Map(); // key -> { value, expireAt, type, set? }
  let commands = 0;

  const now = () => Date.now();
  const alive = (key) => {
    const row = data.get(key);
    if (!row) return null;
    if (row.expireAt && row.expireAt <= now()) { data.delete(key); return null; }
    return row;
  };

  function fail(msg) {
    const err = new Error(msg);
    err.redis = true;
    throw err;
  }

  function run(args) {
    if (!Array.isArray(args) || !args.length) fail('ERR wrong number of arguments');
    commands += 1;
    const cmd = String(args[0]).toUpperCase();
    const a = args.slice(1).map((v) => (v == null ? '' : String(v)));

    if (cmd === 'GET') {
      if (a.length !== 1) fail("ERR wrong number of arguments for 'get' command");
      const row = alive(a[0]);
      return row ? row.value : null;
    }
    if (cmd === 'SET') {
      if (a.length < 2) fail("ERR wrong number of arguments for 'set' command");
      const key = a[0];
      const value = a[1];
      let ex = null;
      let px = null;
      let nx = false;
      let xx = false;
      for (let i = 2; i < a.length; i++) {
        const flag = a[i].toUpperCase();
        if (flag === 'EX') ex = Number(a[++i]);
        else if (flag === 'PX') px = Number(a[++i]);
        else if (flag === 'NX') nx = true;
        else if (flag === 'XX') xx = true;
        else fail('ERR syntax error');
      }
      const exists = Boolean(alive(key));
      if (nx && exists) return null;
      if (xx && !exists) return null;
      const expireAt = px != null ? now() + px : ex != null ? now() + ex * 1000 : 0;
      data.set(key, { type: 'string', value, expireAt });
      return 'OK';
    }
    if (cmd === 'DEL') {
      let n = 0;
      for (const key of a) if (alive(key) && data.delete(key)) n += 1;
      return n;
    }
    if (cmd === 'EXISTS') {
      let n = 0;
      for (const key of a) if (alive(key)) n += 1;
      return n;
    }
    if (cmd === 'SADD') {
      if (a.length < 2) fail("ERR wrong number of arguments for 'sadd' command");
      let row = alive(a[0]);
      if (!row) { row = { type: 'set', set: new Set(), expireAt: 0 }; data.set(a[0], row); }
      if (row.type !== 'set') fail('WRONGTYPE Operation against a key holding the wrong kind of value');
      let n = 0;
      for (const m of a.slice(1)) if (!row.set.has(m)) { row.set.add(m); n += 1; }
      return n;
    }
    if (cmd === 'SREM') {
      const row = alive(a[0]);
      if (!row) return 0;
      if (row.type !== 'set') fail('WRONGTYPE Operation against a key holding the wrong kind of value');
      let n = 0;
      for (const m of a.slice(1)) if (row.set.delete(m)) n += 1;
      return n;
    }
    if (cmd === 'SMEMBERS') {
      const row = alive(a[0]);
      if (!row) return [];
      if (row.type !== 'set') fail('WRONGTYPE Operation against a key holding the wrong kind of value');
      return [...row.set];
    }
    if (cmd === 'HINCRBY') {
      if (a.length !== 3) fail("ERR wrong number of arguments for 'hincrby' command");
      let row = alive(a[0]);
      if (!row) { row = { type: 'hash', hash: new Map(), expireAt: 0 }; data.set(a[0], row); }
      if (row.type !== 'hash') fail('WRONGTYPE Operation against a key holding the wrong kind of value');
      const next = (Number(row.hash.get(a[1])) || 0) + Number(a[2]);
      row.hash.set(a[1], String(next));
      return next;
    }
    if (cmd === 'HGETALL') {
      const row = alive(a[0]);
      if (!row) return [];
      if (row.type !== 'hash') fail('WRONGTYPE Operation against a key holding the wrong kind of value');
      return [...row.hash.entries()].flat();
    }
    if (cmd === 'EXPIRE') {
      const row = alive(a[0]);
      if (!row) return 0;
      row.expireAt = now() + Number(a[1]) * 1000;
      return 1;
    }
    if (cmd === 'EVAL') {
      // Unlock script used by the party store: delete the key only if it still holds our id.
      const script = a[0] || '';
      const nkeys = Number(a[1]);
      const keys = a.slice(2, 2 + nkeys);
      const argv = a.slice(2 + nkeys);
      if (!/redis\.call\("get"/.test(script) && !/redis\.call\('get'/.test(script)) fail('ERR unknown script');
      const row = alive(keys[0]);
      if (row && row.value === argv[0]) { data.delete(keys[0]); return 1; }
      return 0;
    }
    fail(`ERR unknown command '${cmd}'`);
  }

  function readBody(req) {
    return new Promise((resolve, reject) => {
      const parts = [];
      req.on('data', (c) => parts.push(c));
      req.on('end', () => resolve(Buffer.concat(parts).toString('utf8')));
      req.on('error', reject);
    });
  }

  const server = http.createServer(async (req, res) => {
    const send = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    const auth = req.headers.authorization || '';
    const url = new URL(req.url || '/', 'http://upstash.local');
    const qToken = url.searchParams.get('_token');
    if (auth !== `Bearer ${token}` && qToken !== token) {
      return send(401, { error: 'WRONGPASS invalid password' });
    }
    if (!['GET', 'POST', 'HEAD', 'PUT'].includes(req.method)) {
      return send(405, { error: 'Method Not Allowed' });
    }
    try {
      if (url.pathname === '/pipeline' && req.method === 'POST') {
        const batch = JSON.parse(await readBody(req) || '[]');
        const out = batch.map((row) => {
          try { return { result: run(row) }; }
          catch (error) { return { error: error.message }; }
        });
        return send(200, out);
      }
      let args;
      if (req.method === 'POST' && (url.pathname === '/' || url.pathname === '')) {
        args = JSON.parse(await readBody(req) || '[]');
      } else {
        const parts = url.pathname.replace(/^\//, '').split('/').filter(Boolean).map(decodeURIComponent);
        args = parts;
        if (req.method === 'POST') {
          const body = await readBody(req);
          if (body) args.push(body);
        }
      }
      return send(200, { result: run(args) });
    } catch (error) {
      return send(400, { error: error.redis ? error.message : 'ERR invalid request' });
    }
  });

  return {
    server,
    get commands() { return commands; },
    resetCount() { commands = 0; },
    listen(port = 0) {
      return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server.address().port)));
    },
    close() { server.close(); },
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const fake = createFakeUpstash({ token: process.env.UPSTASH_REDIS_REST_TOKEN || 'test-token' });
  const port = await fake.listen(Number(process.env.PORT) || 8079);
  console.log(`fake upstash on ${port}`);
}
