/** Same seed and lineup must give the same hands, and a replay must land on the same table. */
import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_STYLES, createTable, dealHand, fastForward, getFlyInspection, getPublicState,
  hashTable, pickLineup, replayTable, sharedStyles, snapshotTable, step,
} from "../src/contract.js";
import { makeRng } from "../src/poker/rng.js";
import { lineupFor, matchTable, prepareRound, replayMatch, roundTable, runMatchRound, runRound } from "../src/party/engine.js";
import { createPlayback } from "../src/party/playback.js";

const lineup = (seed) => pickLineup(makeRng(seed).next);

function play(table, hands, inspect = false) {
  const log = [];
  for (let h = 0; h < hands; h++) {
    dealHand(table);
    while (table.phase === "betting") {
      if (inspect) getFlyInspection(table, table.flies[table.hand.actor].id);
      const a = step(table);
      log.push([a.handNumber, a.street, a.flyId, a.action, a.amount, a.raiseTo, a.handEnded].join(":"));
    }
  }
  return log;
}

test("same seed and lineup produce identical hands", () => {
  for (const seed of [3, 99, 2026]) {
    const flies = lineup(seed);
    const a = createTable({ seed, flies });
    const b = createTable({ seed, flies });
    assert.deepEqual(play(a, 8), play(b, 8));
    assert.deepEqual(getPublicState(a), getPublicState(b));
    assert.equal(hashTable(a), hashTable(b));
  }
});

test("inspecting brains and interleaving tables does not change play", () => {
  const flies = lineup(5);
  const a = createTable({ seed: 77, flies });
  const b = createTable({ seed: 77, flies });
  const noise = createTable({ seed: 78, flies });
  play(noise, 3);
  assert.deepEqual(play(a, 5), play(b, 5, true));
  assert.equal(hashTable(a), hashTable(b));
});

test("the engine never reads Math.random or the clock", () => {
  const random = Math.random;
  const now = Date.now;
  Math.random = () => { throw new Error("Math.random used"); };
  Date.now = () => { throw new Error("Date.now used"); };
  try {
    play(createTable({ seed: 12, flies: lineup(12) }), 5, true);
  } finally {
    Math.random = random;
    Date.now = now;
  }
});

test("shared styles ignore the Node-only config file", () => {
  const flies = lineup(11);
  const table = createTable({ seed: 1, flies, styles: sharedStyles(flies) });
  for (const fly of table.flies) assert.deepEqual(fly.base, { ...DEFAULT_STYLES[fly.id] });
});

test("fast-forward and replay reach the same state as live play", () => {
  const config = { seed: 55, flies: lineup(3) };
  const live = createTable(config);
  play(live, 2);
  dealHand(live);
  step(live);
  step(live);
  const stepped = fastForward(createTable(config), live.seq);
  assert.equal(stepped.seq, live.seq);
  assert.deepEqual(snapshotTable(stepped), snapshotTable(live));
  const replayed = replayTable(config, live.seq);
  assert.equal(hashTable(replayed), hashTable(live));
  assert.deepEqual(play(finish(replayed), 2), play(finish(live), 2));
});

function finish(table) {
  while (table.phase === "betting") step(table);
  return table;
}

test("snapshot is compact and JSON-safe", () => {
  const table = createTable({ seed: 8, flies: lineup(1) });
  dealHand(table);
  step(table);
  const snap = snapshotTable(table);
  const text = JSON.stringify(snap);
  assert.ok(text.length < 1500, `snapshot is ${text.length} bytes`);
  assert.deepEqual(JSON.parse(text), snap);
  assert.match(hashTable(table), /^[0-9a-f]{8}$/);
});

test("a party round replays to the host's result", () => {
  const flies = lineupFor(4242);
  assert.deepEqual(lineupFor(4242), flies);
  const result = runRound(flies, 9001, 3);
  assert.ok(result.winners.length >= 1);
  const table = fastForward(roundTable(flies, 9001, 3), result.seq);
  assert.equal(table.phase, "between");
  assert.equal(table.handNumber, 3);
  assert.equal(hashTable(table), result.hash);
});

test("flies keep learning across rounds and a late viewer catches up", async () => {
  const ids = lineupFor(4242);
  const seeds = [11, 22, 33, 44, 55];
  const host = matchTable(ids);
  const results = seeds.map((seed, i) => runMatchRound(host, seed, i + 1));
  assert.ok(host.flies.some((fly) => fly.learningLog.length > 1));
  assert.equal(hashTable(replayMatch(ids, seeds)), results[4].hash);
  prepareRound(host, 66, 6);
  for (const fly of host.flies) assert.equal(fly.stack, host.startingStack);

  let shown;
  const view = createPlayback({ seat() {}, show(table) { shown = table; } }, { now: () => 0, hidden: () => false });
  const room = { code: "ABCD", matchNo: 1, lineup: ids, seeds: seeds.slice(0, 4) };
  await view.sync({ ...room, match: { phase: "betting" }, hand: null });
  assert.equal(hashTable(shown), results[3].hash);
  const { seq, hash } = results[4];
  await view.sync({ ...room, seeds, match: { phase: "settled" }, hand: { round: 5, seed: 55, seq, hash, elapsedMs: 0 } });
  assert.equal(hashTable(shown), hash);
});
