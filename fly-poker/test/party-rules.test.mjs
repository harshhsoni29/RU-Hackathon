import assert from "node:assert/strict";
import test from "node:test";
import { FLIES } from "../src/contract.js";
import {
  PARTY_CONFIG, allLocked, awards, boostFor, createMatch, endMatch, halftimeAfter, lockRound, nextRound, oddsFor,
  payoutFor, placeBet, publicMatch, settleRound, stakeFor, standings,
} from "../src/party/rules.js";
import { addMatch, loadRecord, saveRecord } from "../src/party/records.js";

const flies = FLIES;
const players = [{ id: "a", name: "Ada" }, { id: "b", name: "Bea" }, { id: "c", name: "Cyd" }];
// Always a 100-chip stake, with no comeback help unless a test asks for it.
const flat = { startingBankroll: 300, stakeShares: [0], minStake: 100, floor: 0, boostMax: 0, rounds: 5 };
const who = (match, id) => match.players.find((p) => p.id === id);
const odds = (match, id) => match.odds.find((o) => o.id === id).odds;
const picks = { a: "vera", b: "mani", c: "buzz" };

function round(match, chosen, winners) {
  for (const [id, fly] of Object.entries(chosen)) match = placeBet(match, id, fly);
  return settleRound(lockRound(match, () => 0), winners);
}

test("fixed odds: long shots pay more and stay inside the caps", () => {
  const rows = oddsFor(flies).sort((x, y) => x.chance - y.chance);
  assert.equal(rows.length, 6);
  for (const row of rows) assert.ok(row.odds >= PARTY_CONFIG.minOdds && row.odds <= PARTY_CONFIG.maxOdds);
  for (let i = 1; i < rows.length; i++) assert.ok(rows[i - 1].odds >= rows[i].odds);
  assert.ok(rows[0].odds > rows[5].odds);
  assert.equal(PARTY_CONFIG.houseMargin, 0.05);
});

test("odds account for who else is at the table", () => {
  const seat = (ids) => oddsFor(ids.map((id) => flies.find((f) => f.id === id) || { id, name: id, style: "loose-passive" }));
  const withMani = seat(["nib", "mani", "vera", "clock", "hex", "soni"]);
  const withMoss = seat(["nib", "moss", "vera", "clock", "hex", "soni"]);
  const nib = (rows) => rows.find((r) => r.id === "nib").chance;
  // Mani takes far more pots from a cautious fly than Moss does.
  assert.ok(nib(withMani) < nib(withMoss) * 0.8);
  const sum = withMani.reduce((s, r) => s + 1 / r.odds, 0);
  assert.ok(sum > 1.02, `prices carry the margin, got ${sum}`);
});

test("a copycat's odds follow the fly it copies", () => {
  const at = (id) => oddsFor(flies, PARTY_CONFIG, { soni: { follow: { [id]: 1 } } }).find((o) => o.id === "soni").odds;
  assert.ok(at("mani") < at("nib"));
});

test("everyone starts equal and picks stay secret until lock", () => {
  const start = createMatch({ players, flies, config: flat });
  assert.deepEqual(start.players.map((p) => p.bankroll), [300, 300, 300]);
  const match = placeBet(start, "a", "vera");
  assert.equal(who(start, "a").bet, null, "rules do not mutate their input");
  assert.equal(who(publicMatch(match, "a"), "a").bet.flyId, "vera");
  assert.deepEqual(who(publicMatch(match, "b"), "a").bet, { locked: true });
  assert.equal(allLocked(match), false);
  const locked = lockRound(match, () => 0);
  assert.equal(who(publicMatch(locked, "b"), "a").bet.flyId, "vera");
  assert.equal(who(locked, "b").bet.auto, true, "the timer picks for idle players");
  assert.equal(who(locked, "a").bankroll, 200);
  assert.equal(standings(locked)[0].bankroll, 300, "stakes count as held while the hand plays");
});

test("bets are final and validated", () => {
  const match = placeBet(createMatch({ players, flies, config: flat }), "a", "vera");
  assert.throws(() => placeBet(match, "a", "mani"));
  assert.throws(() => placeBet(match, "b", "nobody"));
  assert.throws(() => placeBet(match, "zz", "vera"));
  assert.throws(() => placeBet(lockRound(match, () => 0), "b", "vera"));
});

test("a winner pays stake times odds; split pots divide it", () => {
  const start = createMatch({ players, flies, config: flat });
  let match = round(start, picks, ["vera"]);
  assert.equal(who(match, "a").bankroll, 200 + Math.round(100 * odds(match, "vera")));
  assert.equal(who(match, "b").bankroll, 200);
  assert.equal(who(match, "b").delta, -100);
  match = round(start, picks, ["vera", "mani"]);
  assert.equal(who(match, "a").bankroll, 200 + Math.round((100 * odds(match, "vera")) / 2));
});

test("stakes are a gently rising share of the bankroll", () => {
  assert.equal(stakeFor(PARTY_CONFIG, 1, 1000), 100);
  assert.equal(stakeFor(PARTY_CONFIG, 10, 1000), 160);
  assert.equal(stakeFor(PARTY_CONFIG, 99, 1000), 160);
  assert.equal(stakeFor(PARTY_CONFIG, 1, 400), PARTY_CONFIG.minStake);
  assert.equal(stakeFor(PARTY_CONFIG, 2, 40), 40);
});

test("nobody is knocked out: low bankrolls are topped up", () => {
  let match = createMatch({ players, flies });
  for (let i = 1; i < PARTY_CONFIG.rounds; i++) {
    match = round(match, picks, ["vera"]);
    assert.equal(match.phase, "settled");
    assert.ok(who(match, "b").bankroll >= PARTY_CONFIG.floor);
    match = nextRound(match);
  }
  assert.ok(who(match, "b").rescued > 0);
  match = round(match, picks, ["vera"]);
  assert.equal(match.phase, "over");
  assert.equal(match.last.rows[1].rescue, 0, "no top-up after the last round");
  const table = standings(match);
  assert.equal(table[0].id, "a");
  assert.equal(table[1].place, table[2].place, "ties share a place");
});

test("players behind the pack get a boost on their winnings", () => {
  assert.equal(boostFor(PARTY_CONFIG, 1, 400, 1000), 0, "not in the opening rounds");
  assert.equal(boostFor(PARTY_CONFIG, 5, 950, 1000), 0);
  assert.ok(boostFor(PARTY_CONFIG, 5, 850, 1000) > 0);
  assert.equal(boostFor(PARTY_CONFIG, 5, 400, 1000), PARTY_CONFIG.boostMax);
  assert.equal(payoutFor(5, 100, 1, 0.5), 700, "the boost applies to profit only");

  let match = createMatch({ players, flies });
  const same = { a: "vera", b: "mani", c: "vera" };
  match = nextRound(round(match, same, ["vera"]));
  match = nextRound(round(match, same, ["vera"]));
  assert.equal(who(match, "a").boost, 0);
  const { boost } = who(match, "b");
  assert.ok(boost > 0);
  match = round(match, same, ["mani"]);
  const row = match.last.rows[1];
  assert.equal(row.bonus, payoutFor(odds(match, "mani"), row.stake, 1, boost) - payoutFor(odds(match, "mani"), row.stake, 1));
});

test("halftime falls halfway and the match ends after the last round", () => {
  assert.equal(halftimeAfter(PARTY_CONFIG.rounds), 5);
  let match = createMatch({ players, flies, config: { ...flat, rounds: 4, startingBankroll: 1000 } });
  const halves = [];
  for (let i = 1; i <= 4; i++) {
    match = round(match, picks, ["vera"]);
    if (match.last.halftime) halves.push(i);
    if (i < 4) match = nextRound(match);
  }
  assert.deepEqual(halves, [2]);
  assert.equal(match.phase, "over");
  assert.equal(match.endReason, "rounds");
  assert.equal(who(match, "a").bestStreak, 4);
  const won = Object.fromEntries(awards(match).map((a) => [a.key, a]));
  assert.equal(won.reads.id, "a");
  assert.equal(won.streak.value, 4);
  assert.equal(won.comeback, undefined);
});

test("the personal record counts each match once", () => {
  const data = new Map();
  const store = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) };
  const done = publicMatch(round(createMatch({ players, flies, config: { ...flat, rounds: 1 } }), picks, ["vera"]), "a");
  const first = addMatch(loadRecord(store), done, "a", "m1");
  assert.equal(first.matches, 1);
  assert.equal(first.wins, 1);
  assert.equal(addMatch(first, done, "a", "m1"), first);
  assert.equal(addMatch(first, done, "watcher", "m2"), first);
  saveRecord(first, store);
  assert.deepEqual(loadRecord(store), first);
  data.set("fly-party-record", "{broken");
  assert.equal(loadRecord(store).matches, 0);
});

test("an endless match runs past the limit until it is ended", () => {
  let match = createMatch({ players, flies, config: { mode: "endless" } });
  assert.throws(() => endMatch(match));
  assert.throws(() => endMatch(round(createMatch({ players, flies }), picks, ["vera"])));
  for (let i = 1; i <= 15; i++) {
    match = round(match, picks, ["vera"]);
    assert.equal(match.phase, "settled");
    assert.equal(match.last.halftime, false);
    match = nextRound(match);
  }
  assert.equal(publicMatch(match, "a").rounds, 0);
  assert.equal(publicMatch(match, "a").share, PARTY_CONFIG.endlessShare);
  const bank = who(match, "a").bankroll;
  const done = endMatch(lockRound(placeBet(match, "a", "vera"), () => 0));
  assert.equal(done.phase, "over");
  assert.equal(done.round, 15);
  assert.equal(who(done, "a").bankroll, bank, "stakes in play come back");

  const rec = addMatch({ matches: 0, awards: {}, last: "" }, publicMatch(done, "a"), "a", "e1");
  assert.equal(rec.matches, 0, "endless runs are kept apart");
  assert.equal(rec.endless.longest, 15);
  assert.equal(rec.endless.bestStreak, 15);
});

test("newcomers join an endless match between rounds", () => {
  let match = round(createMatch({ players, flies, config: { mode: "endless" } }), picks, ["vera"]);
  match = nextRound(match, null, [players[0], players[1], { id: "d", name: "Dee" }]);
  assert.deepEqual(match.players.map((p) => p.id), ["a", "b", "d"]);
  assert.equal(who(match, "d").bankroll, PARTY_CONFIG.startingBankroll);
  assert.deepEqual(endMatch(match).players.map((p) => p.id), ["a", "b"]);
});
