/**
 * Pure house math and the in-browser house. Rules:
 * integer cents, odds as hundredths, dead-heat split pots, 25% round cap.
 *
 * Run: node --test fly-poker/test/house.test.mjs
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  HOUSE,
  computePayouts,
  memoryStore,
  npcBetTime,
  npcPickSeat,
  payoutFor,
  priceField,
  priceOdds,
  roundCap,
} from "../src/betting/house.js";
import { createLocalHouse } from "../src/betting/local.js";
import { oddsText } from "../src/betting/words.js";

const NAMES = ["Vera", "Buzz", "Nib", "Callie", "Mani", "Soni"];
const ODDS = [250, 400, 500, 800, 1200];

function bet(id, seat, amount) {
  return { id, seat, amount };
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function house(opts = {}) {
  return createLocalHouse({
    storage: opts.storage || memoryStore(),
    now: opts.now || (() => 1_000),
    random: opts.random || mulberry32(opts.seed ?? 1),
    npcCount: opts.npcCount ?? 0,
    ...opts,
  });
}

// ---------------------------------------------------------------- odds
test("odds start even and follow win rate", () => {
  const even = priceOdds([0, 0, 0, 0, 0], 0, 500);
  assert.equal(new Set(even).size, 1);
  assert.equal(even[0], 476); // 5-way coin flip less a 5% margin
  const skewed = priceOdds([30, 10, 5, 3, 2], 50, 500);
  assert.deepEqual(skewed, [...skewed].sort((a, b) => a - b));
  assert.ok(skewed.reduce((s, o) => s + 1 / (o / 100), 0) > 1);
});

test("six even flies price at 5.71 after the margin", () => {
  const even = priceOdds([0, 0, 0, 0, 0, 0], 0, 500);
  assert.equal(even[0], 571);
  assert.equal(oddsText(even[0] / 100), "5.71×");
});

test("longshot odds are capped", () => {
  const skewed = priceOdds([100, 1, 1, 1, 1, 1], 105, 500);
  assert.ok(Math.max(...skewed) <= HOUSE.MAX_ODDS);
  assert.ok(skewed[0] < skewed[skewed.length - 1]);
});

test("odds never drop below 1.01", () => {
  const odds = priceOdds([1000, 0, 0, 0, 0, 0], 1000, 500);
  assert.ok(odds.every((o) => o >= 101));
});

// ---------------------------------------------------------------- payouts
test("winning bet pays stake times odds", () => {
  const { payouts, houseTake } = computePayouts(
    [bet(1, 1, 1000), bet(2, 2, 3000)],
    [1],
    ODDS,
  );
  assert.deepEqual(payouts, { 1: 2500, 2: 0 });
  assert.equal(houseTake, 4000 - 2500);
});

test("lone bettor on the winner still wins", () => {
  const { payouts, houseTake } = computePayouts([bet(1, 3, 500)], [3], ODDS);
  assert.deepEqual(payouts, { 1: 2500 });
  assert.equal(houseTake, -2000);
});

test("split pot uses the dead-heat rule", () => {
  const { payouts } = computePayouts(
    [bet(1, 1, 2000), bet(2, 2, 2000), bet(3, 3, 6000)],
    [1, 2],
    ODDS,
  );
  assert.deepEqual(payouts, { 1: 2500, 2: 4000, 3: 0 });
});

test("payoutFor matches integer floor division", () => {
  assert.equal(payoutFor(1000, 571, 1), 5710);
  assert.equal(payoutFor(333, 571, 2), 950); // 333 * 571 / 200 = 950.715 → 950
});

for (const amounts of [[333, 777, 1001], [101, 103, 107], [999999, 1, 1]]) {
  test(`money is conserved for stakes ${amounts.join(",")}`, () => {
    const bets = [bet(1, 1, amounts[0]), bet(2, 1, amounts[1]), bet(3, 2, amounts[2])];
    const { payouts, houseTake } = computePayouts(bets, [1], ODDS);
    const paid = Object.values(payouts).reduce((s, n) => s + n, 0);
    assert.equal(paid + houseTake, amounts.reduce((s, n) => s + n, 0));
    assert.ok(Object.values(payouts).every((p) => p >= 0));
  });
}

// ---------------------------------------------------------------- caps
test("round cap is 25% of bankroll, at least the minimum bet", () => {
  assert.equal(roundCap(100_000, 0), 25_000);
  assert.equal(roundCap(75_000, 25_000), 25_000);
  assert.equal(roundCap(200, 0), 100);
  assert.equal(roundCap(0, 0), 100);
});

// ---------------------------------------------------------------- NPC crowd
test("odds NPCs favour the favourite", () => {
  const random = mulberry32(1);
  const odds = [200, 800, 800, 800, 800];
  const picks = Array.from({ length: 2000 }, () => npcPickSeat("odds", odds, random));
  assert.ok(picks.filter((s) => s === 1).length > picks.filter((s) => s === 2).length * 5);
  assert.ok(picks.filter((s) => s === 2).length > 0);
  const spread = Array.from({ length: 2000 }, () => npcPickSeat("random", odds, random));
  for (let s = 1; s <= 5; s++) {
    const n = spread.filter((x) => x === s).length;
    assert.ok(n > 300 && n < 500, `seat ${s} got ${n}`);
  }
});

test("NPC timing leans late with a last-second rush", () => {
  const random = mulberry32(7);
  const times = Array.from({ length: 4000 }, () => npcBetTime(10, random));
  assert.ok(Math.min(...times) >= 0 && Math.max(...times) <= 10);
  assert.ok(times.filter((t) => t > 9).length > 600);
  assert.ok(times.filter((t) => t > 5).length > times.filter((t) => t <= 5).length);
});

// ---------------------------------------------------------------- local house: bets, caps, withdraw
test("place a bet, stack the same seat, and refuse after lock", () => {
  const h = house();
  h.openRound({ players: NAMES });
  const first = h.placeBet({ seat: 1, amount: 1000 });
  assert.equal(first.balance, HOUSE.STARTING_BALANCE - 1000);
  const second = h.placeBet({ seat: 1, amount: 500 });
  assert.equal(second.round.players[0].pool, 1500);
  assert.equal(h.myBets().length, 1);
  assert.equal(h.myBets()[0].amount, 1500);
  h.lock();
  assert.throws(() => h.placeBet({ seat: 1, amount: 1000 }), /closed|lock/i);
});

test("round cap blocks a stake over 25% of bankroll", () => {
  const h = house();
  h.openRound({ players: NAMES });
  h.placeBet({ seat: 1, amount: 25_000 });
  assert.throws(() => h.placeBet({ seat: 2, amount: 100 }), /cap/i);
});

test("withdraw takes a partial stake, a whole seat, or everything", () => {
  const h = house();
  h.openRound({ players: NAMES });
  h.placeBet({ seat: 1, amount: 2000 });
  h.placeBet({ seat: 2, amount: 1000 });
  const partial = h.withdraw({ seat: 1, amount: 500 });
  assert.equal(partial.withdrawn, 500);
  const rest = h.withdraw({ seat: 1 });
  assert.equal(rest.withdrawn, 1500);
  h.placeBet({ seat: 1, amount: 2000 });
  const all = h.withdraw({});
  assert.equal(all.withdrawn, 3000);
  assert.equal(h.balance, HOUSE.STARTING_BALANCE);
  assert.equal(h.latest().total_pool, 0);
});

test("settle pays winners and cancel refunds", () => {
  const h = house();
  h.openRound({ players: NAMES });
  const odds = h.latest().players[0].odds;
  h.placeBet({ seat: 1, amount: 1000 });
  h.lock();
  const settled = h.settle([1]);
  const paid = Math.floor(1000 * Math.round(odds * 100) / 100);
  assert.equal(h.balance, HOUSE.STARTING_BALANCE - 1000 + paid);
  assert.equal(settled.round.status, "settled");
  assert.equal(h.myBets()[0].payout, paid);

  h.openRound({ players: NAMES });
  h.placeBet({ seat: 2, amount: 2000 });
  const before = h.balance;
  h.cancel();
  assert.equal(h.balance, before + 2000);
  assert.equal(h.latest().status, "cancelled");
});

test("split pot pays each winning seat stake times odds over k", () => {
  const h = house();
  h.openRound({ players: NAMES });
  const view = h.latest();
  const o1 = Math.round(view.players[0].odds * 100);
  const o2 = Math.round(view.players[1].odds * 100);
  h.placeBet({ seat: 1, amount: 2000 });
  h.placeBet({ seat: 2, amount: 2000 });
  h.lock();
  h.settle([1, 2]);
  const paid = Math.floor(2000 * o1 / 200) + Math.floor(2000 * o2 / 200);
  assert.equal(h.balance, HOUSE.STARTING_BALANCE - 4000 + paid);
});

test("rebuy restores a broke bankroll and refuses while chips remain", () => {
  const h = house();
  h.setBalance(0);
  assert.equal(h.rebuy().balance, HOUSE.STARTING_BALANCE);
  assert.throws(() => h.rebuy(), /chips/i);
});

// ---------------------------------------------------------------- persistence
test("bankroll survives a reload from the same store", () => {
  const storage = memoryStore();
  const a = house({ storage });
  a.openRound({ players: NAMES });
  a.placeBet({ seat: 1, amount: 2500 });
  a.lock();
  a.settle([2]);
  const left = a.balance;
  assert.equal(left, HOUSE.STARTING_BALANCE - 2500);

  const b = house({ storage });
  assert.equal(b.balance, left);
});

test("known flies open at odds from their measured win rates", () => {
  const h = house();
  h.openRound({ players: NAMES });
  const odds = h.latest().players.map((p) => p.odds);
  const at = (name) => odds[NAMES.indexOf(name)];
  assert.ok(at("Mani") < at("Buzz") && at("Buzz") < at("Vera") && at("Vera") < at("Nib"));
  assert.ok(odds.reduce((s, o) => s + 1 / o, 0) > 1);
  for (let i = 0; i < 8; i++) {
    h.lock();
    h.settle([1]);
    h.openRound({ players: NAMES });
  }
  assert.deepEqual(h.latest().players.map((p) => p.odds), odds);
});

test("flies that cannot win are left out of the price", () => {
  const h = house();
  h.openRound({ players: NAMES });
  const all = h.latest().players.map((p) => p.odds);
  h.openRound({ players: NAMES, live: [true, false, true, true, true, true] });
  const short = h.latest().players.map((p) => p.odds);
  assert.equal(short[1], HOUSE.MAX_ODDS / 100);
  for (const i of [0, 2, 3, 4, 5]) assert.ok(short[i] < all[i]);
});

test("an unknown lineup still prices from its own history", () => {
  const h = house();
  const names = ["Ann", "Bob", "Cy"];
  h.openRound({ players: names });
  assert.equal(new Set(h.latest().players.map((p) => p.odds)).size, 1);
  h.lock();
  h.settle([2]);
  h.openRound({ players: names });
  const odds = h.latest().players.map((p) => p.odds);
  assert.ok(odds[1] < odds[0]);
});

test("resetBankroll writes the new amount through", () => {
  const storage = memoryStore();
  const a = house({ storage });
  a.resetBankroll(50_000);
  assert.equal(a.balance, 50_000);
  const b = house({ storage });
  assert.equal(b.balance, 50_000);
});

// ---------------------------------------------------------------- long sessions and edges
test("a stake left in play by a reload is refunded", () => {
  const storage = memoryStore();
  const a = house({ storage });
  a.openRound({ players: NAMES });
  a.placeBet({ seat: 1, amount: 2500 });
  a.lock();
  const b = house({ storage });
  assert.equal(b.balance, HOUSE.STARTING_BALANCE);
  assert.equal(house({ storage }).balance, HOUSE.STARTING_BALANCE, "refunded once");
});

test("saved state stays small over a long session", () => {
  const storage = memoryStore();
  const h = house({ storage, npcCount: 100 });
  for (let i = 0; i < 260; i++) {
    h.openRound({ players: NAMES, window_seconds: 10 });
    h.placeBet({ seat: 1, amount: 100 });
    h.lock();
    h.settle([(i % 6) + 1]);
  }
  assert.ok(storage.getItem(HOUSE.STORE_KEY).length < 40_000);
});

test("corrupt saved state falls back to a fresh bankroll", () => {
  for (const raw of ["{nope", JSON.stringify({ v: 2, balance: -5 }), JSON.stringify({ v: 2, balance: "x" })]) {
    const h = house({ storage: memoryStore({ [HOUSE.STORE_KEY]: raw }) });
    assert.equal(h.balance, HOUSE.STARTING_BALANCE);
    h.openRound({ players: NAMES });
  }
});

test("stakes outside the per-click limits are refused", () => {
  const h = house();
  h.setBalance(1_000_000);
  h.openRound({ players: NAMES });
  assert.throws(() => h.placeBet({ seat: 1, amount: 99 }));
  assert.throws(() => h.placeBet({ seat: 1, amount: 25_001 }));
  assert.throws(() => h.placeBet({ seat: 1, amount: 150.5 }));
  assert.throws(() => h.placeBet({ seat: 7, amount: 100 }));
});

test("withdraw refuses too much, nothing, and locked rounds", () => {
  const h = house();
  h.openRound({ players: NAMES });
  assert.throws(() => h.withdraw({}), /no bets/i);
  h.placeBet({ seat: 1, amount: 500 });
  assert.throws(() => h.withdraw({ seat: 1, amount: 600 }), /more than/i);
  h.lock();
  assert.throws(() => h.withdraw({}), /closed/i);
});

test("a round settles only once and a split win counts half", () => {
  const h = house();
  h.openRound({ players: NAMES });
  h.lock();
  h.settle([1, 2]);
  assert.throws(() => h.settle([1]), /already/i);
  const odds = h.openRound({ players: NAMES }).players.map((p) => Math.round(p.odds * 100));
  h.openRound({ players: NAMES });
  assert.deepEqual(odds, h.latest().players.map((p) => Math.round(p.odds * 100)));
});

test("resetBankroll drops bets in play so the amount is exact", () => {
  const h = house();
  h.openRound({ players: NAMES });
  h.placeBet({ seat: 1, amount: 1000 });
  h.lock();
  h.resetBankroll(20_000);
  h.settle([1]);
  assert.equal(h.balance, 20_000);
});

test("the crowd trickles in and is all in at lock", () => {
  let t = 1000;
  const h = house({ npcCount: 40, now: () => t });
  const crowd = (r) => r.players.reduce((n, p) => n + p.npcs, 0);
  assert.equal(crowd(h.openRound({ players: NAMES, window_seconds: 10 })), 0);
  t += 5;
  const mid = crowd(h.latest());
  assert.ok(mid > 0 && mid < 40);
  assert.equal(crowd(h.lock()), 40);
  assert.equal(h.balance, HOUSE.STARTING_BALANCE);
});

test("priceField shares the field by rate and table context", () => {
  const rate = { a: 0.5, b: 0.3, c: 0.2 };
  const even = priceField(["a", "b", "c"], null, rate, {});
  assert.ok(even[0] < even[1] && even[1] < even[2]);
  const hurt = priceField(["a", "b", "c"], null, rate, { b: { a: 0.5 } });
  assert.ok(hurt[1] > even[1] && hurt[0] < even[0]);
  const unknown = priceField(["a", "zz", "c"], null, rate, {});
  assert.ok(unknown.every((o) => o > 100));
});
