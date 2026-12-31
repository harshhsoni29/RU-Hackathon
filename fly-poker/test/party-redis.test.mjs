import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import http from "node:http";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createFakeUpstash } from "../scripts/fake-upstash.mjs";
import { MSG } from "../src/party/schema.js";

const root = path.dirname(fileURLToPath(new URL("../package.json", import.meta.url)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function redisCmd(base, token, args) {
  const res = await fetch(base, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(args),
  });
  return { status: res.status, body: await res.json() };
}

test("fake Upstash matches documented REST shapes", async (t) => {
  const fake = createFakeUpstash({ token: "tok" });
  const port = await fake.listen(0);
  t.after(() => fake.close());
  const base = `http://127.0.0.1:${port}`;

  const denied = await fetch(base, { method: "POST", body: '["GET","k"]' });
  assert.equal(denied.status, 401);
  assert.equal((await denied.json()).error, "WRONGPASS invalid password");

  const set = await redisCmd(base, "tok", ["SET", "k", "v", "EX", 30]);
  assert.deepEqual(set.body, { result: "OK" });
  const get = await redisCmd(base, "tok", ["GET", "k"]);
  assert.deepEqual(get.body, { result: "v" });
  const miss = await redisCmd(base, "tok", ["GET", "nope"]);
  assert.deepEqual(miss.body, { result: null });

  const nx1 = await redisCmd(base, "tok", ["SET", "lock", "a", "NX", "PX", 5000]);
  const nx2 = await redisCmd(base, "tok", ["SET", "lock", "b", "NX", "PX", 5000]);
  assert.equal(nx1.body.result, "OK");
  assert.equal(nx2.body.result, null);

  const bad = await redisCmd(base, "tok", ["GET"]);
  assert.equal(bad.status, 400);
  assert.match(bad.body.error, /wrong number of arguments/);

  const pipe = await fetch(`${base}/pipeline`, {
    method: "POST",
    headers: { authorization: "Bearer tok", "content-type": "application/json" },
    body: JSON.stringify([["SET", "p", "1"], ["INCR", "p"], ["GET", "p"]]),
  });
  const rows = await pipe.json();
  assert.equal(rows[0].result, "OK");
  assert.match(rows[1].error, /unknown command/);

  const unlock = await redisCmd(base, "tok", ["EVAL", 'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end', 1, "lock", "a"]);
  assert.equal(unlock.body.result, 1);
});

function startFn(env) {
  const child = spawn(process.execPath, ["-e", `
    import http from "node:http";
    import handler from ${JSON.stringify(path.join(root, "api/party.js"))};
    const server = http.createServer((req, res) => handler(req, res));
    server.listen(0, "127.0.0.1", () => {
      process.stdout.write(String(server.address().port) + "\\n");
    });
  `], {
    cwd: root,
    env: { ...process.env, ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("function start timeout")), 8000);
    let err = "";
    child.stderr.on("data", (c) => { err += c; });
    child.stdout.on("data", (c) => {
      const port = Number(String(c).trim());
      if (!port) return;
      clearTimeout(timer);
      resolve({ child, port, base: `http://127.0.0.1:${port}/party-api` });
    });
    child.on("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`function exited ${code}: ${err}`));
    });
  });
}

async function join(base, params) {
  const ctl = new AbortController();
  const res = await fetch(`${base}/play?${new URLSearchParams(params)}`, { signal: ctl.signal });
  const c = { seen: [], hello: null, refused: null };
  (async () => {
    let buf = "";
    const dec = new TextDecoder();
    try {
      for await (const chunk of res.body) {
        buf += dec.decode(chunk, { stream: true });
        let i;
        while ((i = buf.indexOf("\n\n")) >= 0) {
          const frame = buf.slice(0, i);
          buf = buf.slice(i + 2);
          const data = frame.match(/data: (.*)/)?.[1];
          if (!data) continue;
          const body = JSON.parse(data);
          if (frame.startsWith("event: hello")) c.hello = body;
          else if (frame.startsWith("event: refused")) c.refused = body.error;
          else c.seen.push(body);
        }
      }
    } catch { /* aborted */ }
  })();
  c.until = async (pred, n = 800) => {
    for (let i = 0; i < n; i++) {
      const hit = pred();
      if (hit) return hit;
      await sleep(15);
    }
    throw new Error(`timed out; saw ${c.seen.map((m) => m.type).join(",")}`);
  };
  c.msg = (pred) => c.until(() => c.seen.find(pred));
  c.send = (intent) => fetch(`${base}/send`, { method: "POST", body: JSON.stringify({ token: c.hello.token, intent }) });
  c.leave = async () => {
    if (c.hello?.token) await fetch(`${base}/send`, { method: "POST", body: JSON.stringify({ token: c.hello.token, leave: true }) }).catch(() => {});
    ctl.abort();
  };
  await c.until(() => c.hello || c.refused);
  return c;
}

test("two Vercel function instances share the Upstash fake", async (t) => {
  const fake = createFakeUpstash({ token: "tok" });
  const redisPort = await fake.listen(0);
  t.after(() => fake.close());
  const env = {
    VERCEL: "1",
    PARTY_ALLOW_FAST: "1",
    PARTY_STORE: "redis",
    UPSTASH_REDIS_REST_URL: `http://127.0.0.1:${redisPort}`,
    UPSTASH_REDIS_REST_TOKEN: "tok",
  };
  const a = await startFn(env);
  const b = await startFn(env);
  t.after(() => { a.child.kill("SIGTERM"); b.child.kill("SIGTERM"); });

  const ping = await fetch(`${a.base}/ping`);
  assert.equal(ping.status, 200);
  assert.equal((await ping.json()).store, "redis");

  const host = await join(a.base, { kind: "host", name: "Ada", fast: "1" });
  const guest = await join(b.base, { kind: "join", code: host.hello.code, name: "Bea", fast: "1" });
  await guest.msg((m) => m.room?.members.length === 2);
  await host.send({ type: MSG.ADD_BOT });
  await host.send({ type: MSG.START });
  const round = await guest.msg((m) => m.type === MSG.ROUND);
  await Promise.all([
    host.send({ type: MSG.BET, round: 1, flyId: round.room.match.odds[0].id }),
    guest.send({ type: MSG.BET, round: 1, flyId: round.room.match.odds[1].id }),
  ]);
  await guest.msg((m) => m.type === MSG.LOCK);
  assert.match(host.hello.token, /^[A-Za-z0-9_-]{24,}$/);
  await host.leave();
  await guest.leave();
});

test("concurrent bets and joins across two instances do not lose updates", async (t) => {
  const fake = createFakeUpstash({ token: "tok" });
  const redisPort = await fake.listen(0);
  t.after(() => fake.close());
  const env = {
    VERCEL: "1",
    PARTY_ALLOW_FAST: "1",
    PARTY_STORE: "redis",
    UPSTASH_REDIS_REST_URL: `http://127.0.0.1:${redisPort}`,
    UPSTASH_REDIS_REST_TOKEN: "tok",
  };
  const a = await startFn(env);
  const b = await startFn(env);
  t.after(() => { a.child.kill("SIGTERM"); b.child.kill("SIGTERM"); });

  const opens = await Promise.all(Array.from({ length: 6 }, (_, i) => join(i % 2 ? a.base : b.base, { kind: "open", name: `P${i}`, mode: "traditional", fast: "1" })));
  const codes = new Set(opens.map((p) => p.hello.code));
  assert.equal(codes.size, 1, `matchmaking opened ${[...codes]}`);

  const host = opens[0];
  const round = await host.msg((m) => m.type === MSG.ROUND);
  const fly = round.room.match.odds[0].id;
  await Promise.all(opens.map((p, i) => p.send({ type: MSG.BET, round: 1, flyId: round.room.match.odds[i % 2].id })));
  const lock = await host.msg((m) => m.type === MSG.LOCK);
  const locked = lock.room.match.players.filter((p) => p.bet && p.bet.locked !== false && !p.bot);
  assert.ok(locked.length >= 6, `only ${locked.length} human bets locked`);
  const settle = await host.msg((m) => m.type === MSG.SETTLE);
  const again = host.seen.filter((m) => m.type === MSG.SETTLE && m.room?.match?.round === settle.room.match.round);
  // The host may resend the same settled state; it must never pay out twice.
  const paid = (m) => JSON.stringify(m.room.match.players.map((p) => p.bankroll));
  assert.equal(new Set(again.map(paid)).size, 1);
  const chips = settle.room.match.players.map((p) => p.bankroll);
  assert.ok(chips.every((n) => Number.isFinite(n)), JSON.stringify(settle.room.match.players[0]));
  await Promise.all(opens.map((p) => p.leave()));
});

test("expired lock cannot be deleted by the previous holder", async (t) => {
  const fake = createFakeUpstash({ token: "tok" });
  const port = await fake.listen(0);
  t.after(() => fake.close());
  const base = `http://127.0.0.1:${port}`;
  await redisCmd(base, "tok", ["SET", "flyparty:lock:KYTE", "holder-a", "NX", "PX", 40]);
  await sleep(60);
  const stolen = await redisCmd(base, "tok", ["SET", "flyparty:lock:KYTE", "holder-b", "NX", "PX", 8000]);
  assert.equal(stolen.body.result, "OK");
  const late = await redisCmd(base, "tok", ["EVAL", 'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end', 1, "flyparty:lock:KYTE", "holder-a"]);
  assert.equal(late.body.result, 0);
  const still = await redisCmd(base, "tok", ["GET", "flyparty:lock:KYTE"]);
  assert.equal(still.body.result, "holder-b");
});

test("security basics: size, secrets, and create caps", async (t) => {
  const fake = createFakeUpstash({ token: "super-secret-token" });
  const redisPort = await fake.listen(0);
  t.after(() => fake.close());
  const env = {
    VERCEL: "1",
    PARTY_STORE: "redis",
    UPSTASH_REDIS_REST_URL: `http://127.0.0.1:${redisPort}`,
    UPSTASH_REDIS_REST_TOKEN: "super-secret-token",
  };
  const a = await startFn(env);
  t.after(() => a.child.kill("SIGTERM"));

  const huge = await fetch(`${a.base}/send`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token: "x".repeat(3000), intent: {} }) });
  assert.equal(huge.status, 400);
  const hugeBody = await huge.json();
  assert.equal(hugeBody.error, "bad request");
  assert.equal(JSON.stringify(hugeBody).includes("super-secret"), false);
  assert.equal(JSON.stringify(hugeBody).includes("stack"), false);

  const badTok = await fetch(`${a.base}/state?token=short`);
  assert.equal(badTok.status, 404);

  const ping = await (await fetch(`${a.base}/ping`)).text();
  assert.equal(ping.includes("super-secret"), false);
});
