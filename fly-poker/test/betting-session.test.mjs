/** Round flow over either transport: budgets on a slow server, one poll at a time, settle events. */
import assert from "node:assert/strict";
import test from "node:test";
import { memoryStore } from "../src/betting/house.js";
import { createLocalHouse } from "../src/betting/local.js";
import { createBettingClient, localTransport } from "../src/betting/client.js";
import { createRemoteHouse } from "../src/betting/remote.js";
import { createSession, createPoller } from "../src/betting/session.js";
import { money, describeResult, slipSummary, fitChip, oddsText, paysText } from "../src/betting/words.js";

const NAMES = ["Vera", "Buzz", "Nib", "Callie", "Mani", "Soni"];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const local = () => localTransport(createLocalHouse({ storage: memoryStore(), npcCount: 0 }));

/** A remote-like transport that answers every call after `delay` ms. */
function slow(delay) {
  const inner = local();
  const t = { kind: "remote", calls: 0 };
  for (const [k, fn] of Object.entries(inner)) {
    if (typeof fn !== "function") continue;
    t[k] = async (...args) => { t.calls++; await sleep(delay); return fn(...args); };
  }
  return t;
}

test("session reports staked, returned and balance after each settled round", async () => {
  const s = createSession(local(), { players: NAMES });
  const seen = [];
  s.onSettle((e) => seen.push(e));
  await s.open(10);
  await s.placeBet(1, 1000);
  await s.lock();
  await s.settle([1]);
  await s.open(10);
  await s.lock();
  await s.settle([2]);
  assert.deepEqual(seen.map(({ staked, returned, balance }) => ({ staked, returned, balance })), [
    { staked: 1000, returned: 5710, balance: 104710 },
    { staked: 0, returned: 0, balance: 104710 },
  ]);
  assert.equal(s.state.balance, 104710);
});

test("onSettle returns an unsubscribe function", async () => {
  const s = createSession(local(), { players: NAMES });
  let n = 0;
  const off = s.onSettle(() => n++);
  await s.open(10);
  await s.lock();
  await s.settle([1]);
  off();
  await s.open(10);
  await s.lock();
  await s.settle([2]);
  assert.equal(n, 1);
});

test("cancelling refunds and is not a settlement", async () => {
  const s = createSession(local(), { players: NAMES });
  let n = 0;
  s.onSettle(() => n++);
  await s.open(10);
  await s.placeBet(1, 500);
  await s.cancel();
  assert.equal(s.state.balance, 100_000);
  assert.equal(n, 0);
});

test("rebet repeats the last bets and splits stakes over the click limit", async () => {
  const s = createSession(local(), { players: NAMES });
  await s.resetBankroll(1_000_000);
  await s.open(10);
  await s.placeBet(3, 20_000);
  await s.placeBet(3, 20_000);
  await s.lock();
  await s.settle([1]);
  await s.ensureOpen();
  assert.equal(await s.rebet(), 40_000);
  assert.equal(s.state.bets[0].amount, 40_000);
});

test("a slow server holds up one deal for about the budget in total", async () => {
  const s = createSession(slow(400), { players: NAMES, budgetMs: 150 });
  const t0 = Date.now();
  await s.ensureOpen();
  await s.rebet();
  await s.lock();
  assert.ok(Date.now() - t0 < 300, `waited ${Date.now() - t0}ms`);
  const t1 = Date.now();
  await s.settle([1]);
  assert.ok(Date.now() - t1 < 300);
});

test("a settlement that lands late still reaches listeners", async () => {
  const t = slow(30);
  const s = createSession(t, { players: NAMES, budgetMs: 1000 });
  await s.open(10);
  await s.placeBet(2, 500);
  s.budgetMs = 10;
  const got = new Promise((r) => s.onSettle(r));
  await s.lock();
  await s.settle([2]);
  const next = s.open(10, 2000);
  const e = await got;
  assert.equal(e.returned, 2855);
  assert.equal(await next, true);
  assert.equal(s.state.round.status, "open");
});

test("an open that misses its deadline leaves no live round behind", async () => {
  const t = slow(40);
  const s = createSession(t, { players: NAMES, budgetMs: 20 });
  assert.equal(await s.open(10, 20), false);
  await s.idle();
  const snap = await t.snapshot();
  assert.ok(!snap.round || snap.round.status === "cancelled");
});

test("polls never overlap", async () => {
  let live = 0, peak = 0, runs = 0;
  const p = createPoller(async () => { live++; runs++; peak = Math.max(peak, live); await sleep(30); live--; }, 5);
  p.start();
  p.start();
  p.now();
  p.now();
  await sleep(150);
  p.stop();
  await sleep(50);
  const after = runs;
  await sleep(40);
  assert.equal(peak, 1);
  assert.ok(runs >= 2);
  assert.equal(runs, after);
});

test("remote transport keeps the saved user when the server is only slow", async () => {
  let id = 7;
  const calls = [];
  const fetchImpl = async (url, init) => { calls.push(init.method + " " + url); throw new TypeError("network"); };
  const r = createRemoteHouse({ apiBase: "http://x", fetchImpl, getUserId: () => id, setUserId: (v) => { id = v; } });
  await assert.rejects(r.snapshot());
  assert.equal(id, 7);
  assert.ok(!calls.some((c) => c.startsWith("POST")));
});

test("remote transport maps the API onto the shared shape", async () => {
  let id = null;
  const round = { id: 3, status: "open", players: [] };
  const routes = {
    "POST /users": { id: 9, balance: 5000 },
    "GET /users/9": { id: 9, balance: 5000 },
    "GET /rounds/latest": round,
    "GET /users/9/bets": [{ round_id: 3, seat: 1, amount: 100, status: "active" }, { round_id: 2 }],
    "POST /rounds/3/lock": { ...round, status: "locked" },
  };
  const fetchImpl = async (url, init) => {
    const key = init.method + " " + url.replace("http://x", "");
    if (key.endsWith("/lock")) assert.ok(init.headers["X-API-Key"]);
    return { ok: key in routes, status: key in routes ? 200 : 404, json: async () => routes[key] };
  };
  const r = createRemoteHouse({ apiBase: "http://x", fetchImpl, getUserId: () => id, setUserId: (v) => { id = v; } });
  const snap = await r.snapshot();
  assert.equal(id, 9);
  assert.equal(snap.balance, 5000);
  assert.equal(snap.bets.length, 1);
  assert.equal((await r.lock(3)).status, "locked");
});

test("the default client works without localStorage", async () => {
  const c = createBettingClient({ search: "", storage: null });
  assert.equal(c.kind, "local");
  assert.equal((await c.snapshot()).balance, 100_000);
});

test("words for money, results and the slip", () => {
  assert.equal(money(100_000), "$1,000");
  assert.equal(money(2855), "$28.55");
  assert.equal(money(-500), "−$5");
  assert.equal(oddsText(5.71), "5.71×");
  assert.equal(oddsText(0), "–");
  assert.equal(paysText(2855), "Pays $28.55");
  const round = { winner_seats: [1, 2], players: NAMES.map((name, i) => ({ seat: i + 1, name, odds: 5 })) };
  const win = describeResult({ staked: 500, returned: 1250, balance: 100_750, round });
  assert.equal(win.kind, "win");
  assert.equal(win.amount, "+$7.50");
  assert.match(win.line, /Vera & Buzz split/);
  const loss = describeResult({ staked: 500, returned: 0, balance: 0, round });
  assert.equal(loss.kind, "loss");
  assert.equal(loss.amount, "−$5");
  const one = slipSummary([{ seat: 1, amount: 500 }], round);
  assert.deepEqual([one.staked, one.best, one.count], [500, 2500, 1]);
  const two = slipSummary([{ seat: 1, amount: 500 }, { seat: 2, amount: 1000 }], round);
  assert.deepEqual([two.staked, two.best, two.count], [1500, 5000, 2]);
});

test("fitChip drops to the largest chip that still fits", () => {
  const chips = [100, 500, 2500];
  assert.equal(fitChip(chips, 500, 1000), 500);
  assert.equal(fitChip(chips, 2500, 700), 500);
  assert.equal(fitChip(chips, 2500, 50), 2500);
});
