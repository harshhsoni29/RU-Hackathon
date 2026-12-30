/**
 * Wall-clock schedule for the always-on public table.
 * Round index and phase come from time alone. Seeds stay on the server until lock.
 */
import { FLIES } from '../brains/styles.js';
import { fliesFor, lineupFor, matchTable, mixSeed, runMatchRound } from '../party/engine.js';
import { oddsFor } from '../party/rules.js';

export const TABLE_EPOCH_MS = Date.UTC(2026, 0, 1);

export const TABLE_PACE = Object.freeze({
  betMs: 15000,
  playMs: 18000,
  holdMs: 6000,
  dealMs: 1700,
  stepMs: 820,
  handMaxMs: 14000,
  tailMs: 1100,
});

export const TABLE_PACE_FAST = Object.freeze({
  betMs: 4000,
  playMs: 6000,
  holdMs: 2000,
  dealMs: 650,
  stepMs: 190,
  handMaxMs: 3000,
  tailMs: 380,
});

export const TABLE_LINEUP = Object.freeze(FLIES.map((fly) => fly.id));

export function cycleMs(pace = TABLE_PACE) {
  return pace.betMs + pace.playMs + pace.holdMs;
}

export function slotAt(now = Date.now(), pace = TABLE_PACE, epoch = TABLE_EPOCH_MS) {
  const cycle = cycleMs(pace);
  const elapsed = Math.max(0, now - epoch);
  const round = Math.floor(elapsed / cycle) + 1;
  const into = elapsed % cycle;
  let phase = 'betting';
  let phaseAt = 0;
  let phaseMs = pace.betMs;
  if (into >= pace.betMs + pace.playMs) {
    phase = 'settled';
    phaseAt = pace.betMs + pace.playMs;
    phaseMs = pace.holdMs;
  } else if (into >= pace.betMs) {
    phase = 'playing';
    phaseAt = pace.betMs;
    phaseMs = pace.playMs;
  }
  return {
    round,
    phase,
    into,
    phaseElapsed: into - phaseAt,
    leftMs: phaseMs - (into - phaseAt),
    cycleMs: cycle,
    pace,
  };
}

export function lineupForRound() {
  return TABLE_LINEUP.slice();
}

export function oddsForRound() {
  return oddsFor(fliesFor(TABLE_LINEUP));
}

export function publicSeed(mac32, round) {
  return mixSeed(mac32 >>> 0, round);
}

export function handPlan(seed, round, pace = TABLE_PACE) {
  // Same deal path as party playback: a fresh match table, then prepareRound.
  const result = runMatchRound(matchTable(TABLE_LINEUP), seed, round);
  const stepMs = Math.min(pace.stepMs, pace.handMaxMs / Math.max(1, result.actions));
  return {
    round,
    seed,
    actions: result.actions,
    seq: result.seq,
    dealMs: pace.dealMs,
    stepMs,
    winners: result.winners,
    handName: result.handName,
    hash: result.hash,
    stacks: result.stacks,
  };
}

export function winnerSeats(winners) {
  return winners.map((id) => TABLE_LINEUP.indexOf(id) + 1).filter((n) => n > 0);
}

/** Lineup helper kept for tests that want a seeded roster; the public table stays on the classic six. */
export { lineupFor };
