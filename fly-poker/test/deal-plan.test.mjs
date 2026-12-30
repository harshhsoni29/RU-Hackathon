/** Card layout and deal planning. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { SEAT_ANGLES, SPOTS, TABLE } from '../src/ui/stage.js';
import {
  boardPose, cardFootprint, dealOrder, holePose, holeSignature, holeYaw, muckPose, planDeal, planLength, seatAxes, tableBare, viewYaw,
} from '../src/ui/world/props/deal-plan.js';

const seats = [
  { id: 'a', holeCards: ['As', 'Ks'] },
  { id: 'b', holeCards: [] },
  { id: 'c', holeCards: ['Kh', '2c'] },
  { id: 'd', holeCards: ['Qd', '7d'] },
];
const VIEWS = [{ top: false, yaw: 0 }, { top: true, yaw: 0 }, { top: false, yaw: Math.PI / 2 }, { top: true, yaw: Math.PI / 2 }];
const onFelt = (p, margin = 0) => ((p.x / (TABLE.feltRx - margin)) ** 2 + (p.z / (TABLE.feltRz - margin)) ** 2) <= 1;
const inside = (box, p, pad = 0) => Math.abs(p.x - box.x) < box.hx + pad && Math.abs(p.z - box.z) < box.hz + pad;

test('view yaw follows the camera on the ground and the up vector overhead', () => {
  assert.ok(Math.abs(viewYaw({ x: 0, y: 6, z: 9 }, { x: 0, y: 1, z: 0 }, false)) < 1e-9);
  assert.ok(Math.abs(viewYaw({ x: 15, y: 11, z: 0.1 }, { x: 0, y: 1, z: 0 }, false) - Math.PI / 2) < 1e-9);
  assert.ok(Math.abs(viewYaw({ x: 0, y: 12, z: 0.4 }, { x: 0, y: 0, z: -1 }, true)) < 1e-9);
  assert.ok(Math.abs(viewYaw({ x: 1, y: 24, z: 0 }, { x: -1, y: 0, z: 0 }, true) - Math.PI / 2) < 1e-9);
});

test('hole cards rest near their seat spot, on the felt, clear of their own stack', () => {
  for (const view of VIEWS) {
    SEAT_ANGLES.forEach((_, i) => {
      const a = holePose(i, 0, view);
      const b = holePose(i, 1, view);
      const spot = SPOTS.cards(i);
      const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
      assert.ok(Math.hypot(mid.x - spot.x, mid.z - spot.z) < 0.45, `seat ${i} drifts`);
      for (const pose of [a, b]) {
        assert.ok(onFelt(pose, 0.15));
        assert.ok(pose.y >= TABLE.top);
        assert.ok(!inside(cardFootprint(pose), SPOTS.stack(i), 0.08), `seat ${i} covers its stack ${JSON.stringify(view)}`);
      }
    });
  }
});

test('board cards sit in a centered row without covering bets or the pot', () => {
  for (const view of VIEWS) {
    const row = [0, 1, 2, 3, 4].map((i) => boardPose(i, view));
    assert.ok(Math.abs(row[2].x - SPOTS.board.x) < 1e-9);
    assert.ok(Math.abs((row[0].x + row[4].x) / 2 - SPOTS.board.x) < 1e-9);
    for (let i = 1; i < 5; i++) {
      const l = cardFootprint(row[i - 1]);
      const r = cardFootprint(row[i]);
      assert.ok(r.x - r.hx >= l.x + l.hx - 1e-6, 'board cards overlap');
    }
    for (const pose of row) {
      const box = cardFootprint(pose);
      assert.ok(!inside(box, SPOTS.pot, 0.25), 'board covers pot');
      SEAT_ANGLES.forEach((_, i) => assert.ok(!inside(box, SPOTS.bet(i), 0.1), `board covers bet ${i} ${JSON.stringify(view)}`));
    }
  }
});

test('rail cards tilt up toward the viewer and top-view cards lie flat', () => {
  const rail = holePose(1, 0, VIEWS[0]);
  assert.ok(rail.tilt > 0.15 && rail.tilt < 0.45);
  assert.equal(holePose(1, 0, VIEWS[1]).tilt, 0);
  assert.equal(boardPose(0, VIEWS[1]).tilt, 0);
});

test('each hole pair sits side by side in front of its own fly', () => {
  for (const view of VIEWS) {
    SEAT_ANGLES.forEach((_, i) => {
      const a = holePose(i, 0, view);
      const b = holePose(i, 1, view);
      const { spot, out, tan } = seatAxes(i);
      const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
      assert.ok(Math.hypot(mid.x - spot.x, mid.z - spot.z) < 0.5, `seat ${i} drifts from its fly`);
      for (let j = 0; j < SEAT_ANGLES.length; j++) {
        if (j === i) continue;
        const other = SPOTS.cards(j);
        assert.ok(Math.hypot(mid.x - spot.x, mid.z - spot.z) <= Math.hypot(mid.x - other.x, mid.z - other.z) + 1e-6);
      }
      if (view.top) {
        assert.ok(Math.abs(Math.atan2(Math.sin(a.yaw - view.yaw), Math.cos(a.yaw - view.yaw))) < 1e-9);
        const right = { x: Math.cos(view.yaw), z: -Math.sin(view.yaw) };
        const along = Math.abs((b.x - a.x) * right.x + (b.z - a.z) * right.z);
        assert.ok(along > a.w * 1.02, `seat ${i} top pair is not side by side`);
        const boxA = cardFootprint(a);
        const boxB = cardFootprint(b);
        const ox = boxA.hx + boxB.hx - Math.abs(a.x - b.x);
        const oz = boxA.hz + boxB.hz - Math.abs(a.z - b.z);
        assert.ok(!(ox > 0.01 && oz > 0.01), `seat ${i} top cards overlap`);
      } else {
        const along = (b.x - a.x) * tan.x + (b.z - a.z) * tan.z;
        const radial = Math.abs((b.x - a.x) * out.x + (b.z - a.z) * out.z);
        assert.ok(along > 0.28, `seat ${i} pair is not side by side`);
        assert.ok(radial < 0.04, `seat ${i} pair is not aligned to the seat`);
      }
      if (!view.top) {
        const yaw = holeYaw(i, view);
        assert.ok(Math.abs(Math.atan2(Math.sin(a.yaw - yaw), Math.cos(a.yaw - yaw))) < 1e-9);
        const snapped = Math.round(SEAT_ANGLES[i] / (Math.PI / 2)) * (Math.PI / 2);
        if (Math.abs(Math.sin(SEAT_ANGLES[i])) > 0.2 && Math.abs(Math.cos(SEAT_ANGLES[i])) > 0.2) {
          assert.ok(Math.abs(Math.atan2(Math.sin(yaw - snapped), Math.cos(yaw - snapped))) > 0.2, `seat ${i} still snaps to a quarter turn`);
        }
        const topZ = -Math.cos(a.yaw);
        const camZ = Math.cos(view.yaw);
        assert.ok(topZ * camZ <= 0.05, `seat ${i} card top points toward the camera`);
        assert.ok(Math.abs(Math.sin(a.yaw - view.yaw)) < 0.92, `seat ${i} card is edge-on to the camera`);
      }
      const boxA = cardFootprint(a);
      const boxB = cardFootprint(b);
      assert.ok(!inside(boxA, SPOTS.stack(i), 0.06) && !inside(boxB, SPOTS.stack(i), 0.06));
    });
  }
});

test('deal order starts left of the button, ends on it, and skips empty seats', () => {
  assert.deepEqual(dealOrder(seats, 'a').map((s) => s.id), ['c', 'd', 'a']);
  assert.deepEqual(dealOrder(seats, 'c').map((s) => s.id), ['d', 'a', 'c']);
});

test('folded cards muck beside the deck', () => {
  const to = muckPose(3, 0);
  assert.ok(Math.hypot(to.x - SPOTS.deck.x, to.z - SPOTS.deck.z) < 1.3);
  assert.ok(onFelt(to, 0.2));
});

test('a new hand deals one card per seat per round with a stagger', () => {
  const state = { handNumber: 3, buttonId: 'a', board: [], seats };
  const plan = planDeal(null, state);
  assert.equal(plan.holeKey, holeSignature(state));
  assert.deepEqual(plan.tasks.map((t) => t.id + t.index), ['c0', 'd0', 'a0', 'c1', 'd1', 'a1']);
  for (let i = 1; i < plan.tasks.length; i++) assert.ok(plan.tasks[i].delay > plan.tasks[i - 1].delay);
  assert.ok(planLength(plan) < 2.2);
});

test('the flop flips one card after another, and repeats add nothing', () => {
  const state = { handNumber: 3, buttonId: 'a', board: [], seats };
  const first = planDeal(null, state);
  const flop = planDeal(first, { ...state, board: ['Th', '9h', '2s'] });
  assert.equal(flop.holeChanged, false);
  assert.deepEqual(flop.tasks.map((t) => t.index), [0, 1, 2]);
  for (let i = 1; i < 3; i++) assert.ok(flop.tasks[i].flipAt > flop.tasks[i - 1].flipAt);
  assert.equal(planDeal(flop, { ...state, board: ['Th', '9h', '2s'] }).tasks.length, 0);
});

test('a newly folded seat is mucked once', () => {
  const state = { handNumber: 3, buttonId: 'a', board: [], seats };
  const first = planDeal(null, state);
  const folded = { ...state, seats: seats.map((s) => (s.id === 'c' ? { ...s, folded: true } : s)) };
  const next = planDeal(first, folded);
  assert.deepEqual(next.mucks, ['c']);
  assert.deepEqual(planDeal(next, folded).mucks, []);
});

test('a bare table has no holes or board even after a dealt hand plan', () => {
  const dealt = { handNumber: 2, handLive: false, board: ['As', 'Ks', 'Qs'], seats };
  assert.ok(!tableBare(dealt));
  const plan = planDeal(null, dealt);
  const bare = { handNumber: 2, handLive: false, board: [], seats: seats.map((s) => ({ ...s, holeCards: [] })) };
  assert.ok(tableBare(bare));
  assert.equal(planDeal(plan, bare).tasks.length, 0);
});

test('a live hand is never treated as a bare table', () => {
  assert.equal(tableBare({ handLive: true, board: [], seats: seats.map((s) => ({ ...s, holeCards: [] })) }), false);
  assert.equal(tableBare({ handLive: true, board: [], seats }), false);
});
