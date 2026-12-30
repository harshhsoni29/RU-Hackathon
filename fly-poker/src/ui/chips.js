/**
 * Chip stacks, bets, and the pot. Each fly's stack sits at SPOTS.stack, bets
 * slide to SPOTS.bet, gather at SPOTS.pot when a street closes, and the pot
 * travels to the winners.
 */

import { SEAT_ANGLES, SPOTS } from './stage.js';
import { shared } from './world/props/bus.js';
import { applyPhase, breakdown, emptyLedger, ledgerFrom, pileLayout, planChips } from './world/props/chip-plan.js';
import { createChipMesh } from './world/props/chipmesh.js';
import { createJobPump, easeInOut, easeOut, lerp, reducedMotion, span } from './world/props/clock.js';

const liveLayers = new Set();
const TIMING = {
  bet: { time: 0.42, stagger: 0.018, hop: 0.1 },
  gather: { time: 0.46, stagger: 0.012, hop: 0.04 },
  payout: { time: 0.62, stagger: 0.014, hop: 0.22 },
};

function seatOf(layer, id) {
  const seats = layer.deps?.seats || [];
  const i = seats.findIndex((s) => s?.id === id);
  if (i >= 0) return seats[i].index ?? i;
  return layer.order.get(id) ?? 0;
}

function amountAt(l, key) {
  if (key === 'pot') return l.pot;
  const cut = key.indexOf(':');
  return (key.startsWith('stack') ? l.stacks : l.bets)[key.slice(cut + 1)] || 0;
}

function layout(layer, key, amount) {
  if (key === 'pot') return pileLayout('pot', amount, SPOTS.pot, 11);
  const cut = key.indexOf(':');
  const kind = key.slice(0, cut);
  const i = Math.min(SEAT_ANGLES.length - 1, seatOf(layer, key.slice(cut + 1)));
  return kind === 'stack'
    ? pileLayout('stack', amount, SPOTS.stack(i), i + 1, SPOTS.cards(i))
    : pileLayout('bet', amount, SPOTS.bet(i), i + 21);
}

function keysOf(l) {
  return ['pot', ...Object.keys(l.stacks).map((id) => `stack:${id}`), ...Object.keys(l.bets).map((id) => `bet:${id}`)];
}

function settle(layer, ledger) {
  layer.ledger = ledger;
  layer.resting = keysOf(ledger).flatMap((k) => layout(layer, k, amountAt(ledger, k)));
  layer.moving = [];
  draw(layer);
}

function draw(layer) {
  const m = layer.chips;
  m.begin();
  for (const d of layer.resting) m.put(d.x, d.y, d.z, d.spin, d.denom);
  for (const d of layer.moving) m.put(d.x, d.y, d.z, d.spin, d.denom, d.tilt);
  m.end();
}

function remember(layer, state) {
  (state?.seats || []).forEach((s, i) => { if (s?.id) layer.order.set(s.id, s.seat ?? i); });
}

export function createChipLayer(scene, deps = {}) {
  if (!scene || typeof scene.add !== 'function') throw new Error('createChipLayer needs a THREE.Scene');
  const chips = createChipMesh();
  scene.add(chips.mesh);
  const layer = {
    scene, deps, chips, group: chips.mesh, pump: createJobPump(),
    ledger: emptyLedger(), resting: [], moving: [], order: new Map(),
    handNumber: null, epoch: 0, fresh: true,
  };
  layer.dispose = () => {
    layer.epoch++;
    layer.pump.dispose();
    chips.dispose();
    liveLayers.delete(layer);
  };
  liveLayers.add(layer);
  return layer;
}

function halt(layer) {
  layer.epoch++;
  layer.pump.flush();
}

export function releaseHand(handNumber) {
  const key = handNumber ?? null;
  for (const layer of liveLayers) {
    if (layer.handNumber === key) continue;
    halt(layer);
    layer.handNumber = key;
    layer.fresh = true;
    settle(layer, { stacks: { ...layer.ledger.stacks }, bets: {}, pot: 0 });
  }
}

/** Match stacks, bets, and the pot to a public state. */
export function syncStacks(state) {
  if (!state?.seats) return;
  for (const layer of liveLayers) {
    halt(layer);
    remember(layer, state);
    const target = ledgerFrom(state);
    const opening = layer.fresh && state.handLive && Object.keys(target.bets).length > 0;
    layer.fresh = false;
    if (state.handNumber != null) layer.handNumber = state.handNumber;
    if (opening && !reducedMotion()) {
      // Blinds slide out as the cards go round.
      const before = { stacks: { ...target.stacks }, bets: {}, pot: target.pot };
      for (const [id, n] of Object.entries(target.bets)) before.stacks[id] += n;
      settle(layer, before);
      play(layer, planChips(before, null, state), target, 0.25);
      continue;
    }
    settle(layer, target);
  }
}

/** Build per-disc flights for one phase and leave the untouched discs resting. */
function stage(layer, phase) {
  const before = layer.ledger;
  const after = applyPhase(before, phase);
  const touched = new Set(phase.moves.flatMap((m) => [m.from, m.to]));
  const resting = [];
  for (const k of new Set([...keysOf(before), ...keysOf(after)])) {
    const a = amountAt(before, k), b = amountAt(after, k);
    resting.push(...layout(layer, k, touched.has(k) ? Math.min(a, b) : a));
  }
  const flights = [];
  const used = new Map();
  const take = (key, n, total) => {
    const all = layout(layer, key, total);
    const start = used.get(key) ?? all.length;
    used.set(key, Math.max(0, start - n));
    return (i) => all[Math.max(0, Math.min(all.length - 1, start - 1 - (i % Math.max(1, n))))];
  };
  for (const m of phase.moves) {
    const discs = breakdown(m.amount);
    const src = take(m.from, discs.length, amountAt(before, m.from));
    const dst = take(m.to, discs.length, amountAt(after, m.to));
    discs.forEach((denom, i) => {
      const a = src(i), b = dst(i);
      if (a && b) flights.push({ a, b, i, x: a.x, y: a.y, z: a.z, spin: a.spin, denom, tilt: 0 });
    });
  }
  layer.resting = resting;
  layer.moving = flights;
  return after;
}

async function play(layer, phases, target, delay = 0) {
  const epoch = layer.epoch;
  for (const phase of phases) {
    if (phase.kind === 'payout') delay = Math.max(delay, 0.3, (shared.holdUntil || 0) - performance.now() / 1000);
    if (delay > 0) await layer.pump.wait(delay);
    delay = 0.06;
    if (epoch !== layer.epoch) return;
    const after = stage(layer, phase);
    const { time, stagger, hop } = TIMING[phase.kind];
    const ease = phase.kind === 'bet' ? easeOut : easeInOut;
    const lag = (f) => Math.min(0.3, f.i * stagger);
    const total = time + layer.moving.reduce((m, f) => Math.max(m, lag(f)), 0);
    await layer.pump.run({
      duration: total,
      apply(u) {
        if (epoch !== layer.epoch) return;
        for (const f of layer.moving) {
          const k = span(u * total, lag(f), lag(f) + time);
          const t = ease(k);
          const arc = Math.sin(Math.PI * k);
          f.x = lerp(f.a.x, f.b.x, t);
          f.z = lerp(f.a.z, f.b.z, t);
          f.y = lerp(f.a.y, f.b.y, t) + arc * hop;
          f.spin = f.a.spin + t * 3;
          f.tilt = arc * hop * 1.5;
        }
        draw(layer);
      },
    });
    if (epoch !== layer.epoch) return;
    settle(layer, after);
  }
  if (target && epoch === layer.epoch) settle(layer, target);
}

export async function playChipAnimation(layer, action, publicState) {
  if (!layer?.chips) return;
  const state = publicState?.seats ? publicState : null;
  if (layer.pump.size) {
    halt(layer);
    if (layer.target) settle(layer, layer.target);
  }
  remember(layer, state);
  const hand = action?.handNumber ?? state?.handNumber;
  if (hand != null) layer.handNumber = hand;
  layer.fresh = false;
  const target = state ? ledgerFrom(state) : null;
  layer.target = target;
  if (reducedMotion() && target) { settle(layer, target); return; }
  // Let the deal layer announce a runout in this same tick before payouts are timed.
  await null;
  await play(layer, planChips(layer.ledger, action, state), target);
}
