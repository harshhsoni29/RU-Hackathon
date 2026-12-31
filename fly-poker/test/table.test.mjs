import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import { TABLE_EPOCH_MS, TABLE_LINEUP, TABLE_PACE, cycleMs, handPlan, publicSeed, slotAt } from "../src/house/schedule.js";
import { createTable, dealHand, getPublicState, hashTable, refillStacks, step } from "../src/contract.js";
import { matchTable, prepareRound, runMatchRound } from "../src/party/engine.js";
import { createTableServer } from "../table-server.mjs";

test("schedule is continuous and lands on round boundaries", () => {
  const cycle = cycleMs(TABLE_PACE);
  const a = slotAt(TABLE_EPOCH_MS, TABLE_PACE);
  assert.equal(a.round, 1);
  assert.equal(a.phase, "betting");
  assert.equal(a.leftMs, TABLE_PACE.betMs);

  const lock = slotAt(TABLE_EPOCH_MS + TABLE_PACE.betMs, TABLE_PACE);
  assert.equal(lock.round, 1);
  assert.equal(lock.phase, "playing");

  const hold = slotAt(TABLE_EPOCH_MS + TABLE_PACE.betMs + TABLE_PACE.playMs, TABLE_PACE);
  assert.equal(hold.phase, "settled");

  const next = slotAt(TABLE_EPOCH_MS + cycle, TABLE_PACE);
  assert.equal(next.round, 2);
  assert.equal(next.phase, "betting");

  const later = slotAt(TABLE_EPOCH_MS + cycle * 50 + 1234, TABLE_PACE);
  const again = slotAt(TABLE_EPOCH_MS + cycle * 50 + 1234, TABLE_PACE);
  assert.deepEqual(later, again);
});

test("two clocks at the same instant agree, and seeds stay hidden until lock", async (t) => {
  const now = TABLE_EPOCH_MS + cycleMs(TABLE_PACE) * 3 + 1000;
  const a = createTableServer({ now: () => now });
  const b = createTableServer({ now: () => now });
  const serve = async (table) => {
    const server = http.createServer((req, res) => table.handle(req, res, new URL(req.url, "http://x")));
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    t.after(() => { server.closeAllConnections(); server.close(); });
    return `http://127.0.0.1:${server.address().port}`;
  };
  const one = await serve(a);
  const two = await serve(b);
  const left = await (await fetch(`${one}/table-api/now`)).json();
  const right = await (await fetch(`${two}/table-api/now`)).json();
  assert.equal(left.round, right.round);
  assert.equal(left.phase, right.phase);
  assert.equal(left.phase, "betting");
  assert.equal(left.hand, undefined);
  assert.equal(left.winners, undefined);

  const playAt = TABLE_EPOCH_MS + cycleMs(TABLE_PACE) * 3 + TABLE_PACE.betMs + 50;
  const playing = createTableServer({ now: () => playAt });
  const base = await serve(playing);
  const live = await (await fetch(`${base}/table-api/now`)).json();
  assert.equal(live.phase, "playing");
  assert.equal(typeof live.hand.seed, "number");
  const plan = handPlan(live.hand.seed, live.round, TABLE_PACE);
  assert.equal(plan.seq, live.hand.seq);
});

test("crowd counts are shared for the current round only", async (t) => {
  const now = TABLE_EPOCH_MS + 500;
  const table = createTableServer({ now: () => now });
  const server = http.createServer((req, res) => table.handle(req, res, new URL(req.url, "http://x")));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  await fetch(`${base}/table-api/bet`, { method: "POST", body: JSON.stringify({ round: 1, seats: [1, 2], token: "ada" }) });
  await fetch(`${base}/table-api/bet`, { method: "POST", body: JSON.stringify({ round: 1, seats: [1], token: "bea" }) });
  await fetch(`${base}/table-api/bet`, { method: "POST", body: JSON.stringify({ round: 1, seats: [1], token: "ada" }) });
  await fetch(`${base}/table-api/bet`, { method: "POST", body: JSON.stringify({ round: 1, seats: [1, 3], token: "ada" }) });
  const nowBody = await (await fetch(`${base}/table-api/now`)).json();
  assert.equal(nowBody.crowd[1], 2);
  assert.equal(nowBody.crowd[2], 1);
  assert.equal(nowBody.crowd[3], 1);
});

test("publicSeed changes with the round", () => {
  assert.notEqual(publicSeed(1, 1), publicSeed(1, 2));
});

test("hand plan matches a fresh playback table and stays off the wire until lock", async (t) => {
  const seed = 4242;
  const plan = handPlan(seed, 7, TABLE_PACE);
  const table = matchTable(TABLE_LINEUP);
  const played = runMatchRound(table, seed, 7);
  assert.equal(played.hash, plan.hash);
  const again = matchTable(TABLE_LINEUP);
  prepareRound(again, seed, 7);
  dealHand(again);
  while (again.phase === "betting") step(again);
  assert.equal(hashTable(again), plan.hash);

  const playAt = TABLE_EPOCH_MS + cycleMs(TABLE_PACE) * 6 + TABLE_PACE.betMs + 20;
  const settledAt = playAt + TABLE_PACE.playMs;
  const nextBet = TABLE_EPOCH_MS + cycleMs(TABLE_PACE) * 7 + 20;
  const serve = async (now) => {
    const tableServer = createTableServer({ now: () => now });
    const server = http.createServer((req, res) => tableServer.handle(req, res, new URL(req.url, "http://x")));
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    t.after(() => { server.closeAllConnections(); server.close(); });
    return `http://127.0.0.1:${server.address().port}`;
  };
  const playing = await (await fetch(`${await serve(playAt)}/table-api/now`)).json();
  const settled = await (await fetch(`${await serve(settledAt)}/table-api/now`)).json();
  const betting = await (await fetch(`${await serve(nextBet)}/table-api/now`)).json();
  assert.equal(playing.phase, "playing");
  assert.equal(playing.hand.hash, undefined);
  assert.equal(settled.phase, "settled");
  assert.equal(typeof settled.hand.hash, "string");
  assert.ok(Array.isArray(settled.winnerSeats));
  assert.equal(betting.phase, "betting");
  assert.equal(betting.hand, undefined);
  assert.equal(betting.prev.round, betting.round - 1);
  assert.deepEqual(betting.prev.winnerSeats, settled.winnerSeats);
});

test("visit wallet reports the real payout and settles bets left behind", async () => {
  const { createVisitHouse } = await import("../src/house/visit.js");
  const { createSession } = await import("../src/betting/session.js");
  let now = TABLE_EPOCH_MS + cycleMs(TABLE_PACE) * 10 + 1000;
  const server = createTableServer({ now: () => now });
  const fetchImpl = async (url) => (url.includes("/now")
    ? { ok: true, json: () => server.snapshot(false) } : { ok: false });
  const visit = createVisitHouse({ fetchImpl });
  const session = createSession(visit, { players: ["a"] });
  const results = [];
  session.onSettle((e) => results.push(e));
  await session.open(10);
  for (let seat = 1; seat <= 6; seat++) await session.placeBet(seat, 1000);
  now += TABLE_PACE.betMs + TABLE_PACE.playMs;
  const snap = await visit.pull({ fresh: true });
  await session.refresh();
  await session.settle(snap.winnerSeats);
  assert.equal(results.length, 1);
  assert.equal(results[0].staked, 6000);
  assert.ok(results[0].returned > 0);
  assert.equal(results[0].balance, 100000 - 6000 + results[0].returned);

  now = TABLE_EPOCH_MS + cycleMs(TABLE_PACE) * 11 + 1000;
  await visit.pull({ fresh: true });
  await session.open(10);
  await session.placeBet(1, 1000);
  now += cycleMs(TABLE_PACE) * 5;
  const before = visit.pendingRound();
  assert.ok(before);
  await visit.pull({ fresh: true });
  assert.equal(visit.pendingRound(), 0);
  assert.equal((await visit.snapshot()).balance, results[0].balance);
});

test("a solo sit ends after its last hand and stacks refill between hands", () => {
  const table = createTable({ seed: 5, handLimit: 3, resetStacks: true });
  for (let hand = 1; hand <= 3; hand++) {
    dealHand(table);
    assert.equal(table.flies.reduce((sum, fly) => sum + fly.stack, 0), 5985, "blinds come out of fresh stacks");
    let guard = 0;
    while (table.phase === "betting" && guard++ < 300) step(table);
    assert.equal(table.handNumber, hand);
  }
  const state = getPublicState(table);
  assert.equal(state.canDeal, false);
  assert.equal(state.handLimit, 3);
  dealHand(table);
  assert.equal(table.handNumber, 3);
  assert.equal(table.message, "Session over");
  refillStacks(table);
  assert.ok(table.flies.every((fly) => fly.stack === 1000));
  assert.equal(getPublicState(createTable({ seed: 5 })).handLimit, 0);
});
