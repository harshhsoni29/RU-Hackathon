/**
 * The poker engine as a party match uses it. A match keeps one table so the flies
 * keep learning, but every fly starts each round with the same chips and each
 * round's deal seed stays secret until bets lock. `runRound` plays a lone hand.
 */
import { FLY_CATALOG, createTable, dealHand, hashTable, pickLineup, sharedStyles, step } from '../contract.js';
import { makeRng } from '../poker/rng.js';
import { followShares } from '../brains/mimic.js';

export const seeded = (seed) => makeRng(seed >>> 0).next;

export function mixSeed(seed, salt) {
  let h = (seed ^ Math.imul(salt + 1, 0x9E3779B1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85EBCA6B);
  h = Math.imul(h ^ (h >>> 13), 0xC2B2AE35);
  return (h ^ (h >>> 16)) >>> 0;
}

/** Lineup as fly ids, so it travels over the wire. */
export function lineupFor(seed) {
  return pickLineup(seeded(seed)).map((fly) => fly.id);
}

export function fliesFor(ids) {
  return ids.map((id) => {
    const fly = FLY_CATALOG.find((row) => row.id === id);
    if (!fly) throw new Error(`unknown fly ${id}`);
    return fly;
  });
}

export function roundTable(ids, seed, round) {
  const flies = fliesFor(ids);
  return createTable({
    seed,
    flies,
    styles: sharedStyles(flies),
    button: (round - 1) % flies.length,
    handNumber: round,
  });
}

/** Winners of the main pot. An uncalled bet handed back is not a win. */
export function handWinners(settlement) {
  if (!settlement) return [];
  if (settlement.showdown && settlement.showed.length) {
    const top = Math.max(...settlement.showed.map((row) => row.score));
    return settlement.showed.filter((row) => row.score === top).map((row) => row.id);
  }
  return settlement.winners.slice(0, 1).map((row) => row.id);
}

/** Play one round to the end with no rendering. */
export function runRound(ids, seed, round) {
  const table = dealHand(roundTable(ids, seed, round));
  let actions = 0;
  while (table.phase === 'betting') {
    step(table);
    actions += 1;
  }
  const winners = handWinners(table.lastSettlement);
  const handName = table.lastSettlement.showed.find((row) => row.id === winners[0])?.handName || '';
  return {
    winners,
    handName,
    actions,
    seq: table.seq,
    hash: hashTable(table),
    stacks: Object.fromEntries(table.flies.map((fly) => [fly.id, fly.stack])),
  };
}

/* ---------- A whole match on one table: brains carry over, chips reset ---------- */

/** One table for the whole match, so what the flies learn stays with them. */
export function matchTable(ids) {
  return roundTable(ids, 0, 1);
}

/** Fresh chips and a fresh deck for the next round. `seq` counts from zero each round. */
export function prepareRound(table, seed, round) {
  const n = table.flies.length;
  for (const fly of table.flies) fly.stack = table.startingStack;
  table.seed = seed >>> 0;
  table.rng = makeRng(table.seed);
  table.button = (round - 2 + n * 2) % n;
  table.handNumber = round - 1;
  table.seq = 0;
  table.hand = null;
  table.showcase = null;
  table.phase = 'between';
  table.message = null;
  return table;
}

/** Rebuild a match table from the seeds of the rounds already played. */
export function replayMatch(ids, seeds) {
  const table = matchTable(ids);
  seeds.forEach((seed, i) => finishRound(prepareRound(table, seed, i + 1)));
  return table;
}

function finishRound(table) {
  dealHand(table);
  let actions = 0;
  const changed = new Set();
  while (table.phase === 'betting') {
    const fly = table.flies[table.hand.actor];
    const before = fly.policyCompare.disagreements;
    step(table);
    if (fly.policyCompare.disagreements > before) changed.add(fly.id);
    actions += 1;
  }
  return { actions, changed };
}

const HABIT = { fold: 'folds', check: 'checks', call: 'calls', bet: 'bets', raise: 'raises' };

function learnedNote(record) {
  if (!record) return '';
  const moved = (key) => record.deltas.find((d) => d.parameter === key)?.delta || 0;
  const agg = moved('aggression');
  if (agg) return agg > 0 ? 'Getting bolder' : 'Getting calmer';
  const fold = moved('foldToPressure');
  if (fold) return fold > 0 ? 'Folds more now' : 'Folds less now';
  if (HABIT[record.habit] && Math.abs(record.lean || 0) > 1e-6 && record.rewire >= 0.15) {
    return `${HABIT[record.habit][0].toUpperCase()}${HABIT[record.habit].slice(1)} ${record.lean > 0 ? 'more' : 'less'}`;
  }
  return '';
}

/** What players may know about each fly between rounds. */
export function scoutTable(table, changed = new Set()) {
  return Object.fromEntries(table.flies.map((fly) => {
    const last = fly.learningLog[0];
    const row = { note: learnedNote(last), changed: changed.has(fly.id), net: fly.stats.netChips };
    if (fly.mimic) {
      row.follow = Object.fromEntries(Object.entries(followShares(fly.mimic)).map(([id, v]) => [id, Math.round(v * 1000) / 1000]));
      row.changed = false;
      row.note = '';
    } else {
      row.bold = Math.round(((fly.params.aggression / (fly.base.aggression || 1)) - 1 - (fly.params.foldToPressure - fly.base.foldToPressure)) * 1000) / 1000;
    }
    return [fly.id, row];
  }));
}

/** Play the next round of a match table to the end. */
export function runMatchRound(table, seed, round) {
  prepareRound(table, seed, round);
  const { actions, changed } = finishRound(table);
  const winners = handWinners(table.lastSettlement);
  const handName = table.lastSettlement.showed.find((row) => row.id === winners[0])?.handName || '';
  return {
    winners, handName, actions, seq: table.seq, hash: hashTable(table),
    stacks: Object.fromEntries(table.flies.map((fly) => [fly.id, fly.stack])),
    scout: scoutTable(table, changed),
  };
}
