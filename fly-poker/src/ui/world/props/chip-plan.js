/**
 * Pure chip logic: how an amount breaks into discs, where discs rest, and which
 * moves take the table from one ledger to the next.
 * A ledger is { stacks: {id: n}, bets: {id: n}, pot: n } in real chips.
 */

import { TABLE } from '../../stage.js';

export const DENOMS = [5, 25, 100, 500];
export const CHIP_R = 0.085;
export const CHIP_H = 0.03;
/** How many discs of each small denomination a pile keeps before trading up. */
const KEEP = [8, 8, 12];

/** Disc denominations for an amount, largest first (bottom of the pile). */
export function breakdown(amount) {
  if (!Number.isFinite(amount) || amount <= 0) return [];
  let left = Math.max(5, Math.round(amount / 5) * 5);
  const counts = [0, 0, 0, 0];
  for (let d = 0; d < 3; d++) {
    const next = DENOMS[d + 1];
    let n = (left % next) / DENOMS[d];
    const per = next / DENOMS[d];
    while (n + per <= KEEP[d] && left - (n + per) * DENOMS[d] >= 0) n += per;
    counts[d] = n;
    left -= n * DENOMS[d];
  }
  counts[3] = left / DENOMS[3];
  const out = [];
  for (let d = 3; d >= 0; d--) for (let i = 0; i < counts[d]; i++) out.push(d);
  return out;
}

const GAP = CHIP_R * 2 + 0.012;
// Column offsets in (across, outward) units of one chip width.
const SHAPES = {
  stack: { max: 12, cols: [[0, 0], [1, 0], [0.5, -0.87], [2, 0], [1.5, -0.87], [1, -1.74]] },
  bet: { max: 12, cols: [[0, 0], [1, 0], [-1, 0], [0.5, 0.87], [-0.5, 0.87]] },
  pot: { max: 10, cols: [[0, 0], [1.05, 0.1], [-1.05, 0.05], [0.5, 0.95], [-0.55, 0.95], [2.1, 0.2], [-2.1, 0.15], [1.6, 1], [-1.6, 1], [3.1, 0.4], [-3.1, 0.4]] },
};

const noise = (n) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s) - 0.5;
};

/** Resting discs for a pile at `at`. Stacks grow away from `away` (their hole cards). */
export function pileLayout(kind, amount, at, seed = 0, away = null) {
  const discs = breakdown(amount);
  const shape = SHAPES[kind] || SHAPES.stack;
  const cols = Math.min(shape.cols.length, Math.max(1, Math.ceil(discs.length / shape.max)));
  const per = Math.ceil(discs.length / cols);
  let ox = at.x - TABLE.x;
  let oz = at.z - TABLE.z;
  const len = Math.hypot(ox, oz) || 1;
  ox /= len; oz /= len;
  let ax = -oz;
  let az = ox;
  if (kind === 'pot') { ax = 1; az = 0; ox = 0; oz = 1; }
  if (away && (at.x - away.x) * ax + (at.z - away.z) * az < 0) { ax = -ax; az = -az; }
  const out = [];
  for (let i = 0; i < discs.length; i++) {
    const c = Math.min(cols - 1, Math.floor(i / per));
    const level = i - c * per;
    const [u, v] = shape.cols[c];
    const j = kind === 'pot' ? 0.02 : 0.008;
    out.push({
      x: at.x + (ax * u + ox * v) * GAP + noise(seed * 31 + i) * j,
      y: TABLE.top + CHIP_H * (level + 0.5),
      z: at.z + (az * u + oz * v) * GAP + noise(seed * 17 + i + 99) * j,
      spin: noise(seed + i * 7.3) * 6.28,
      denom: discs[i],
    });
  }
  return out;
}

export const emptyLedger = () => ({ stacks: {}, bets: {}, pot: 0 });

export function ledgerFrom(state) {
  const l = emptyLedger();
  let out = 0;
  for (const s of state?.seats || []) {
    if (!s?.id) continue;
    l.stacks[s.id] = Math.max(0, Number(s.stack) || 0);
    const bet = Math.max(0, Number(s.bet) || 0);
    if (bet > 0) { l.bets[s.id] = bet; out += bet; }
  }
  l.pot = Math.max(0, (Number(state?.pot) || 0) - out);
  return l;
}

const total = (o) => Object.values(o).reduce((a, b) => a + b, 0);
export const chipTotal = (l) => total(l.stacks) + total(l.bets) + l.pot;

function bump(l, key, d) {
  if (key === 'pot') { l.pot += d; return; }
  const cut = key.indexOf(':');
  const bag = key.startsWith('stack') ? l.stacks : l.bets;
  const id = key.slice(cut + 1);
  bag[id] = (bag[id] || 0) + d;
  if (bag === l.bets && bag[id] <= 0) delete bag[id];
}

export function applyPhase(ledger, phase) {
  const l = { stacks: { ...ledger.stacks }, bets: { ...ledger.bets }, pot: ledger.pot };
  for (const m of phase.moves) {
    bump(l, m.from, -m.amount);
    bump(l, m.to, m.amount);
  }
  return l;
}

function winnersOf(action) {
  const list = Array.isArray(action?.winners) ? action.winners
    : action?.wonBy == null ? [] : [].concat(action.wonBy);
  return list
    .map((w) => (typeof w === 'string' ? { id: w, amount: action.amount || 1 } : { id: w?.id || w?.flyId, amount: Number(w?.amount) || 0 }))
    .filter((w) => w.id && w.amount > 0);
}

const SPENDS = new Set(['bet', 'call', 'raise']);

/**
 * Ordered phases [{ kind: 'bet'|'gather'|'payout', moves: [{from, to, amount}] }].
 * The engine clears street bets in the same step that closes a street, so the
 * closing bet is replayed from the action before everything gathers.
 */
export function planChips(before, action, state) {
  const phases = [];
  let now = before;
  const push = (kind, moves) => {
    const real = moves.filter((m) => m.amount > 0);
    if (!real.length) return;
    const phase = { kind, moves: real };
    phases.push(phase);
    now = applyPhase(now, phase);
  };
  const winners = winnersOf(action);
  const target = state?.seats ? ledgerFrom(state) : null;
  const ended = Boolean(action?.handEnded || winners.length);
  const type = action?.action || action?.type;

  if (action?.flyId && SPENDS.has(type) && action.amount > 0) {
    const have = now.stacks[action.flyId] ?? 0;
    push('bet', [{ from: `stack:${action.flyId}`, to: `bet:${action.flyId}`, amount: Math.min(have, action.amount) }]);
  }
  if (!ended && target) {
    // Catch up on any bet we did not see, such as blinds.
    const closed = total(target.bets) === 0;
    if (!closed) {
      push('bet', Object.entries(target.bets).map(([id, n]) => ({
        from: `stack:${id}`, to: `bet:${id}`, amount: Math.min(now.stacks[id] ?? 0, n - (now.bets[id] || 0)),
      })));
    }
  }
  if (ended || (target && total(target.bets) === 0)) {
    push('gather', Object.entries(now.bets).map(([id, n]) => ({ from: `bet:${id}`, to: 'pot', amount: n })));
  }
  if (ended && now.pot > 0) {
    let shares;
    if (target) {
      shares = Object.keys(target.stacks).map((id) => ({ id, amount: target.stacks[id] - (now.stacks[id] ?? 0) }));
    } else {
      const w = total(Object.fromEntries(winners.map((x, i) => [i, x.amount])));
      let left = now.pot;
      shares = winners.map((x, i) => {
        const amount = i === winners.length - 1 ? left : Math.floor((now.pot * x.amount) / w);
        left -= amount;
        return { id: x.id, amount };
      });
    }
    push('payout', shares.map((s) => ({ from: 'pot', to: `stack:${s.id}`, amount: s.amount })));
  }
  return phases;
}
