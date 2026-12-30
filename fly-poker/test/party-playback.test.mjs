/** Party playback clears the table view between antes without mutating host state. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { hashTable } from '../src/contract.js';
import { lineupFor, matchTable, prepareRound, replayMatch, runMatchRound } from '../src/party/engine.js';
import { createPlayback } from '../src/party/playback.js';

test('between antes refreshes bare while showcase stays on the table', async () => {
  const ids = lineupFor(77);
  const seeds = [101, 202];
  const host = matchTable(ids);
  const results = seeds.map((seed, i) => runMatchRound(host, seed, i + 1));
  const table = replayMatch(ids, seeds);
  assert.ok(table.showcase);
  let calls = [];
  const game = {
    seat() {},
    async show(t, opts = {}) {
      calls.push({ showcase: t.showcase, opts });
    },
  };
  const pb = createPlayback(game, { now: () => 0, hidden: () => false });
  const room = { code: 'ZZZZ', matchNo: 1, lineup: ids, seeds, match: { phase: 'betting' } };
  pb.sync({ ...room, hand: null });
  const bare = calls.filter((c) => c.opts.betweenBets);
  assert.ok(bare.length >= 1);
  assert.ok(bare.every((c) => c.showcase));
  assert.equal(hashTable(table), results[1].hash);
});

test('sync returns before a slow table animation finishes', () => {
  const ids = lineupFor(77);
  let started = 0;
  const game = {
    seat() {},
    show() {
      started += 1;
      return new Promise(() => {});
    },
  };
  const pb = createPlayback(game, { now: () => 0, hidden: () => false });
  const room = { code: 'ZZZZ', matchNo: 1, lineup: ids, seeds: [101], match: { phase: 'betting' } };
  const ret = pb.sync({ ...room, hand: null });
  assert.equal(ret, undefined);
  assert.ok(started >= 1);
});

test('prepareRound clears hand and showcase but keeps fly learning', () => {
  const ids = lineupFor(88);
  const table = matchTable(ids);
  runMatchRound(table, 55, 1);
  const played = table.flies[0].stats.handsPlayed;
  const logLen = table.flies[0].learningLog.length;
  assert.ok(table.showcase);
  prepareRound(table, 99, 2);
  assert.equal(table.hand, null);
  assert.equal(table.showcase, null);
  assert.equal(table.phase, 'between');
  assert.equal(table.flies[0].stats.handsPlayed, played);
  assert.equal(table.flies[0].learningLog.length, logLen);
  assert.equal(table.flies[0].stack, table.startingStack);
});