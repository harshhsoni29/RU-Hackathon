import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createStoreClock } from "../src/party/clock.js";
import { createRoomHost } from "../src/party/host.js";
import { createPartyServer } from "../party-server.mjs";
import { MSG } from "../src/party/schema.js";
import { createStore } from "../src/party/store.js";

const fast = { rounds: 3, quickPlaySize: 4, betMs: 80, dealMs: 1, stepMs: 0, handMaxMs: 5, tailMs: 1, holdMs: 8, halftimeMs: 8, botMs: [0, 5], lobbyMs: 40, rematchMs: 40, idleRounds: 1000 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test("a store clock snapshot restores remaining work", async () => {
  const clock = createStoreClock();
  const seen = [];
  clock.after(30, () => seen.push("a"));
  const snap = clock.snapshot();
  const next = createStoreClock();
  next.restore(snap, () => () => seen.push("b"));
  next.tick();
  assert.deepEqual(seen, []);
  await new Promise((r) => setTimeout(r, 40));
  next.tick();
  assert.deepEqual(seen, ["b"]);
});

test("host snapshot hides other picks and restores a live match", () => {
  const seen = [];
  const clock = createStoreClock();
  const host = createRoomHost({
    code: "KYTE", config: { ...fast, betMs: 5000 }, mode: "traditional", seed: 9, online: true, clock,
    send: (id, msg) => seen.push({ id, msg }),
  });
  host.join("p1", "Ada");
  host.join("p2", "Bea");
  host.start();
  host.receive("p1", { type: MSG.BET, round: 1, legs: [{ flyId: host.view("p1").match.odds[0].id, stake: 20 }, { flyId: host.view("p1").match.odds[1].id, stake: 20 }] });
  const hidden = host.view("p2").match.players.find((p) => p.id === "p1").bet;
  assert.deepEqual(hidden, { locked: true });
  const snap = host.snapshot();
  const clock2 = createStoreClock();
  const copy = createRoomHost({
    code: "KYTE", config: { ...fast, betMs: 5000 }, online: true, clock: clock2, snapshot: snap,
    send: () => {},
  });
  assert.equal(copy.view("p1").match.players.find((p) => p.id === "p1").bet.legs.length, 2);
  assert.deepEqual(copy.view("p2").match.players.find((p) => p.id === "p1").bet, { locked: true });
});

async function serve(t, extra = {}) {
  const party = createPartyServer({ config: fast, allowFast: true, tickMs: 30, graceMs: 400, ...extra });
  const server = http.createServer((req, res) => party.handle(req, res, new URL(req.url, "http://x")));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}/party-api`;
  t.after(() => { party.close(); server.closeAllConnections(); server.close(); });

  async function join(params) {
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
        await sleep(10);
      }
      throw new Error(`timed out; saw ${c.seen.map((m) => m.type).join(",")}`);
    };
    c.msg = (pred) => c.until(() => c.seen.find(pred));
    c.send = (intent) => fetch(`${base}/send`, { method: "POST", body: JSON.stringify({ token: c.hello.token, intent }) });
    c.leave = async () => {
      if (c.hello?.token) await fetch(`${base}/send`, { method: "POST", body: JSON.stringify({ token: c.hello.token, leave: true }) }).catch(() => {});
      ctl.abort();
    };
    c.drop = () => ctl.abort();
    await c.until(() => c.hello || c.refused);
    return c;
  }
  return { party, join, base };
}

test("two online players split a bet, hide picks, and finish a match", async (t) => {
  const { join } = await serve(t);
  const a = await join({ kind: "host", name: "Ada" });
  const b = await join({ kind: "join", code: a.hello.code, name: "Bea" });
  await a.send({ type: MSG.ADD_BOT });
  await a.send({ type: MSG.START });
  const open = await a.msg((m) => m.type === MSG.ROUND);
  const [flyA, flyB] = open.room.match.odds;
  await a.send({ type: MSG.BET, round: 1, legs: [{ flyId: flyA.id, stake: 20 }, { flyId: flyB.id, stake: 20 }] });
  const peek = await b.msg((m) => m.room?.match?.players.find((p) => p.id === a.hello.playerId)?.bet);
  assert.deepEqual(peek.room.match.players.find((p) => p.id === a.hello.playerId).bet, { locked: true });
  await b.send({ type: MSG.BET, round: 1, flyId: flyA.id });
  const lock = await a.msg((m) => m.type === MSG.LOCK);
  assert.equal(lock.room.match.players.find((p) => p.id === a.hello.playerId).bet.legs.length, 2);
  const end = await a.msg((m) => m.type === MSG.END);
  assert.equal(end.room.match.phase, "over");
  await a.leave();
  await b.leave();
});

test("refresh reconnects to the same seat", async (t) => {
  const { join, base } = await serve(t);
  const a = await join({ kind: "host", name: "Ada" });
  const b = await join({ kind: "join", code: a.hello.code, name: "Bea" });
  await b.msg((m) => m.room?.members.length === 2);
  b.drop();
  await sleep(50);
  const back = await join({ token: b.hello.token });
  assert.equal(back.hello.playerId, b.hello.playerId);
  const lobby = await back.msg((m) => m.room?.members.some((p) => p.id === b.hello.playerId));
  assert.equal(lobby.room.members.length, 2);
  const state = await fetch(`${base}/state?token=${back.hello.token}`);
  assert.equal(state.ok, true);
  await a.leave();
  await back.leave();
});

test("two processes share a file store", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fly-party-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const a = await serve(t, { store: createStore("file"), tickMs: 40 });
  process.env.PARTY_STORE_DIR = dir;
  const storeA = createStore("file");
  const storeB = createStore("file");
  a.party.close();
  const one = await serve(t, { store: storeA, tickMs: 40 });
  const two = await serve(t, { store: storeB, tickMs: 40 });
  const host = await one.join({ kind: "host", name: "Ada" });
  const guest = await two.join({ kind: "join", code: host.hello.code, name: "Bea" });
  await guest.msg((m) => m.room?.members.length === 2);
  await host.send({ type: MSG.ADD_BOT });
  await host.send({ type: MSG.START });
  const round = await guest.msg((m) => m.type === MSG.ROUND);
  await host.send({ type: MSG.BET, round: 1, flyId: round.room.match.odds[0].id });
  await guest.send({ type: MSG.BET, round: 1, flyId: round.room.match.odds[1].id });
  await guest.msg((m) => m.type === MSG.LOCK);
  await host.leave();
  await guest.leave();
});

test("players who arrive together share one public room", async (t) => {
  // Slow room updates hold open the gap between a room being made and its first player sitting down.
  const store = createStore("memory");
  const { withLock } = store;
  store.withLock = (code, fn) => withLock(code, async () => {
    if (!code.startsWith("mm:")) await sleep(40);
    return fn();
  });
  const { join } = await serve(t, { store, config: { ...fast, lobbyMs: 5000, quickPlaySize: 8 } });
  const players = await Promise.all(Array.from({ length: 5 }, (_, i) => join({ kind: "open", name: `P${i}`, mode: "traditional" })));
  assert.deepEqual(players.map((p) => p.refused), Array(5).fill(null));
  assert.equal(new Set(players.map((p) => p.hello.code)).size, 1);
});
