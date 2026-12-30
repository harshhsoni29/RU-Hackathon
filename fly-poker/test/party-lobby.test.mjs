import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import { createPartyServer } from "../party-server.mjs";
import { pickLobby } from "../src/party/matchmaking.js";
import { MSG } from "../src/party/schema.js";
import { createChannelTransport } from "../src/party/transport/channel.js";

const fast = { rounds: 2, quickPlaySize: 4, betMs: 30, dealMs: 1, stepMs: 0, handMaxMs: 5, tailMs: 1, holdMs: 5, halftimeMs: 5, botMs: [0, 5], lobbyMs: 150, rematchMs: 100, idleRounds: 1000 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function serve(t, config = {}) {
  const party = createPartyServer({ config: { ...fast, ...config } });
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
    c.until = async (pred) => {
      for (let i = 0; i < 600; i++) {
        const hit = pred();
        if (hit) return hit;
        await sleep(5);
      }
      throw new Error(`timed out; saw ${c.seen.map((m) => m.type).join(",")}`);
    };
    c.msg = (pred) => c.until(() => c.seen.find(pred));
    c.send = (intent) => fetch(`${base}/send`, { method: "POST", body: JSON.stringify({ token: c.hello.token, intent }) });
    c.leave = async () => {
      if (c.hello?.token) {
        await fetch(`${base}/send`, { method: "POST", body: JSON.stringify({ token: c.hello.token, leave: true }) }).catch(() => {});
      }
      ctl.abort();
    };
    await c.until(() => c.hello || c.refused);
    return c;
  }
  return { party, join, base };
}

test("matchmaking picks an open lobby of the same mode with space", () => {
  const room = (o) => ({ mode: "traditional", humans: 1, running: false, round: 0, ...o });
  const a = room({ id: "a" });
  const b = room({ id: "b" });
  const list = [room({ running: true }), room({ humans: 8 }), room({ mode: "endless" }), a, b];
  assert.equal(pickLobby(list, "traditional", 8, () => 0), a);
  assert.equal(pickLobby(list, "traditional", 8, () => 0.99), b);
  assert.equal(pickLobby([room({ running: true })], "traditional", 8), null);
  const live = room({ mode: "endless", running: true, round: 20 });
  assert.equal(pickLobby([live], "endless", 8), live);
});

test("strangers share a public lobby that starts and restarts by itself", async (t) => {
  const { party, join, base } = await serve(t);
  const priv = await join({ kind: "host", name: "Priv" });
  const a = await join({ kind: "open", name: "Ada" });
  const b = await join({ kind: "open", name: "Bea" });
  assert.notEqual(a.hello.code, priv.hello.code, "hosted rooms stay private");
  assert.equal(a.hello.code, b.hello.code);
  const lobby = await a.msg((m) => m.type === MSG.LOBBY);
  assert.equal(lobby.room.open, true);
  assert.equal(lobby.room.ownerId, null);
  assert.ok(!JSON.stringify(lobby).includes(a.hello.token));
  await a.send({ type: MSG.START });
  await a.msg((m) => m.type === MSG.ERROR);
  const first = await b.msg((m) => m.type === MSG.ROUND);
  assert.equal(first.room.match.players.length, 4, "bots fill the seats");
  await b.msg((m) => m.type === MSG.END);
  await b.msg((m) => m.type === MSG.ROUND && m.room.matchNo === 2);
  const bad = await fetch(`${base}/send`, { method: "POST", body: JSON.stringify({ token: a.hello.playerId, intent: {} }) });
  assert.equal(bad.status, 404, "a public id cannot act for a player");
  await a.leave(); await b.leave(); await priv.leave();
  await a.until(() => party.rooms === 0);
});

test("ending a run in a public endless lobby only ends it for you", async (t) => {
  const { join } = await serve(t);
  const a = await join({ kind: "open", name: "Ada", mode: "endless" });
  await a.msg((m) => m.type === MSG.SETTLE);
  const b = await join({ kind: "open", name: "Bea", mode: "endless" });
  assert.equal(a.hello.code, b.hello.code);
  await b.msg((m) => m.room?.match?.players.some((p) => p.id === b.hello.playerId));
  await a.send({ type: MSG.FINISH });
  const end = await a.msg((m) => m.type === MSG.END);
  assert.equal(end.room.match.endReason, "ended");
  await b.msg((m) => m.type === MSG.ROUND && m.room.match.round > end.room.match.round + 1);
  assert.ok(!b.seen.some((m) => m.type === MSG.END));
});

test("idle players are dropped and hosted rooms pass to the next player", async (t) => {
  const { join } = await serve(t, { idleRounds: 2, rounds: 5 });
  const a = await join({ kind: "open", name: "Ada" });
  await a.msg((m) => m.type === MSG.CLOSED);
  assert.match((await join({ kind: "join", code: "ZZZZ" })).refused, /ZZZZ/);
  const h = await join({ kind: "host", name: "Hal" });
  const g = await join({ kind: "join", code: h.hello.code, name: "Gus" });
  await g.msg((m) => m.type === MSG.LOBBY);
  await h.leave();
  await g.msg((m) => m.room?.ownerId === g.hello.playerId);
});

test("without a server, tabs find each other's public lobby", async () => {
  const a = createChannelTransport({ config: fast, seekMs: 60 });
  const b = createChannelTransport({ config: fast, seekMs: 60 });
  try {
    const one = await a.join({ nickname: "Ada", mode: "traditional" });
    const two = await b.join({ nickname: "Bea", mode: "traditional" });
    assert.equal(one.code, two.code);
  } finally {
    b.leave();
    a.leave();
  }
});

test("a solo player in a local lobby starts, finishes and replays at will", async () => {
  const t = createChannelTransport({ config: { ...fast, lobbyMs: 60000, idleRounds: 1 }, seekMs: 30 });
  const seen = [];
  t.onMessage((m) => seen.push(m));
  const until = async (pred) => {
    for (let i = 0; i < 600; i++) {
      const hit = seen.find(pred);
      if (hit) return hit;
      await sleep(5);
    }
    throw new Error("timed out");
  };
  try {
    await t.join({ nickname: "Ada", mode: "traditional" });
    assert.equal((await until((m) => m.type === MSG.LOBBY)).room.solo, true);
    assert.equal(t.canPause(), true);
    t.send({ type: MSG.START });
    const end = await until((m) => m.type === MSG.END);
    assert.equal(end.room.leftMs, 0, "no forced rematch");
    assert.ok(!seen.some((m) => m.type === MSG.CLOSED), "never dropped for idling");
    t.send({ type: MSG.START });
    await until((m) => m.type === MSG.ROUND && m.room.matchNo === 2);
  } finally {
    t.leave();
  }
});
