/** Chip breakdown, pile layout, and movement planning. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createTable, dealHand, getPublicState, step } from '../src/contract.js';
import { SPOTS, TABLE } from '../src/ui/stage.js';
import {
  CHIP_R, DENOMS, applyPhase, breakdown, chipTotal, emptyLedger, ledgerFrom, pileLayout, planChips,
} from '../src/ui/world/props/chip-plan.js';

const count = (a) => breakdown(a).length;
const sum = (a) => breakdown(a).reduce((s, d) => s + DENOMS[d], 0);

test('no chips means an empty felt, and any chips show at least one', () => {
  assert.equal(count(0), 0);
  assert.equal(count(-3), 0);
  assert.equal(count(1), 1);
  assert.equal(count(5), 1);
  assert.equal(count(10), 2);
});

test('discs add up to the real amount and grow with it', () => {
  for (const a of [5, 15, 40, 135, 1000, 2345, 6000]) assert.equal(sum(a), a);
  assert.ok(count(1000) >= 16 && count(1000) <= 32);
  assert.ok(count(3000) > count(1000));
  assert.ok(count(1000) > count(400));
  assert.ok(count(6000) <= 90);
});

test('piles stay compact and on the felt', () => {
  for (const [kind, at] of [['stack', SPOTS.stack(1)], ['bet', SPOTS.bet(1)], ['pot', SPOTS.pot]]) {
    const discs = pileLayout(kind, 6000, at, 3);
    assert.equal(discs.length, count(6000));
    for (const d of discs) {
      assert.ok(Math.hypot(d.x - at.x, d.z - at.z) < (kind === 'pot' ? 0.7 : 0.32), kind);
      assert.ok(d.y > TABLE.top);
      assert.ok(((d.x / TABLE.feltRx) ** 2 + (d.z / TABLE.feltRz) ** 2) < 1);
    }
  }
  assert.ok(CHIP_R > 0);
});

const live = (bets, pot, stacks = {}) => ({
  handLive: true, pot,
  seats: ['a', 'b', 'c'].map((id) => ({ id, stack: stacks[id] ?? 1000, bet: bets[id] || 0 })),
});

test('the center pot excludes chips still sitting at bet spots', () => {
  const l = ledgerFrom(live({ a: 40, c: 20 }, 85));
  assert.equal(l.pot, 25);
  assert.equal(l.bets.a, 40);
});

test('a bet slides from the stack to the bet spot', () => {
  const before = ledgerFrom(live({}, 0));
  const phases = planChips(before, { flyId: 'a', action: 'bet', amount: 50 }, live({ a: 50 }, 50, { a: 950 }));
  assert.equal(phases.length, 1);
  assert.deepEqual(phases[0].moves, [{ from: 'stack:a', to: 'bet:a', amount: 50 }]);
});

test('the call that closes a street lands first, then every bet gathers', () => {
  const before = ledgerFrom(live({ a: 50 }, 50, { a: 950 }));
  const after = live({}, 100, { a: 950, b: 950 });
  const phases = planChips(before, { flyId: 'b', action: 'call', amount: 50 }, after);
  assert.deepEqual(phases.map((p) => p.kind), ['bet', 'gather']);
  assert.equal(phases[1].moves.length, 2);
  assert.deepEqual(phases.reduce(applyPhase, before), ledgerFrom(after));
});

test('the pot is shared between winners in proportion', () => {
  const before = ledgerFrom(live({ a: 100, b: 100 }, 400, { a: 800, b: 800 }));
  const after = { handLive: false, pot: 0, seats: [{ id: 'a', stack: 1100 }, { id: 'b', stack: 900 }, { id: 'c', stack: 1000 }] };
  const phases = planChips(before, { flyId: 'b', action: 'check', handEnded: true, winners: [{ id: 'a', amount: 300 }, { id: 'b', amount: 100 }] }, after);
  assert.deepEqual(phases.map((p) => p.kind), ['gather', 'payout']);
  assert.deepEqual(phases[1].moves.map((m) => m.amount), [300, 100]);
  assert.deepEqual(phases.reduce(applyPhase, before), ledgerFrom(after));
});

test('over real hands every plan conserves chips and ends on the true state', () => {
  const table = createTable({ seed: 7 });
  for (let h = 0; h < 12; h++) {
    dealHand(table);
    let ledger = ledgerFrom(getPublicState(table));
    for (let action = step(table); action; action = step(table)) {
      const state = getPublicState(table);
      const phases = planChips(ledger, action, state);
      const total = chipTotal(ledger);
      for (const p of phases) {
        ledger = applyPhase(ledger, p);
        assert.equal(chipTotal(ledger), total);
      }
      assert.deepEqual(ledger, ledgerFrom(state));
    }
  }
});

test('an empty ledger is safe', () => {
  assert.equal(chipTotal(emptyLedger()), 0);
});
