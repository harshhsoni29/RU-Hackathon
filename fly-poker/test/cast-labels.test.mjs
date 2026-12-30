/** Action words and label placement. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { EMOTE_WORD, emoteKind, isOut, labelScale, lastEvent, layoutLabels, reactionFor } from '../src/ui/world/cast/labels.js';

const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

test('every action has its word', () => {
  assert.deepEqual(Object.values(EMOTE_WORD).map((w) => w.text),
    ['Checked', 'Called', 'Bet!', 'Raise!', 'All-in!', 'Folded', 'Won!', 'Busted']);
  assert.equal(emoteKind('folded'), 'fold');
  assert.equal(emoteKind('all-in'), 'allin');
  assert.equal(emoteKind('nope'), '');
});

test('bust beats a win, a win beats the action, and a live all-in is not bust', () => {
  assert.equal(reactionFor('a', { stack: 0 }, new Set(['a']), { handLive: false }), 'bust');
  assert.equal(reactionFor('a', { stack: 40 }, new Set(['a']), { handLive: false }), 'win');
  assert.equal(reactionFor('a', { stack: 0, allIn: true }, new Set(), { handLive: true }), 'allin');
  assert.equal(isOut({ stack: 0, allIn: true }, true), false);
  assert.equal(isOut({ stack: 10, folded: true }, true), true);
});

test('words from an earlier street clear, except the move that closed it', () => {
  const state = {
    handNumber: 2, handLive: true, street: 'flop',
    lastActions: [
      { seq: 0, handNumber: 2, street: 'preflop', flyId: 'a', action: 'raise' },
      { seq: 1, handNumber: 2, street: 'preflop', flyId: 'b', action: 'call' },
    ],
  };
  assert.equal(reactionFor('a', { stack: 9 }, new Set(), state), '');
  assert.equal(reactionFor('b', { stack: 9 }, new Set(), state), 'call');
  assert.equal(lastEvent(state).flyId, 'b');
  assert.equal(lastEvent({ ...state, handNumber: 3 }), null);
});

test('labels scale gently with distance and screen size', () => {
  assert.ok(labelScale(6, 1440, 900) > labelScale(14, 1440, 900));
  assert.ok(labelScale(2, 1440, 900) <= 1.1);
  assert.ok(labelScale(40, 390, 844) >= 0.6);
});

test('crowded labels never overlap or leave the bounds', () => {
  const bounds = { left: 6, top: 120, right: 384, bottom: 640 };
  let seed = 3;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let round = 0; round < 40; round++) {
    const boxes = Array.from({ length: 7 }, (_, i) => ({ id: i, x: rnd() * 500 - 60, y: 150 + rnd() * 300, w: 70 + rnd() * 50, h: 24 + rnd() * 36 }));
    const laid = layoutLabels(boxes, bounds);
    assert.deepEqual(laid.map((b) => b.id), boxes.map((b) => b.id));
    laid.forEach((a, i) => {
      assert.ok(a.x >= bounds.left - 1e-6 && a.y >= bounds.top - 1e-6);
      assert.ok(a.x + a.w <= bounds.right + 1e-6 && a.y + a.h <= bounds.bottom + 1e-6);
      for (const b of laid.slice(i + 1)) assert.ok(!hit(a, b));
    });
  }
});

test('labels step around obstacles and higher priority keeps its spot', () => {
  const bounds = { left: 0, top: 0, right: 800, bottom: 600 };
  const [a, b] = layoutLabels([{ x: 100, y: 100, w: 100, h: 30 }, { x: 110, y: 105, w: 100, h: 30, priority: 5 }], bounds);
  assert.equal(b.x, 110);
  assert.equal(b.y, 105);
  assert.ok(!hit(a, b));
  const wall = { x: 300, y: 200, w: 200, h: 100 };
  assert.ok(!hit(layoutLabels([{ x: 350, y: 220, w: 80, h: 30 }], bounds, [wall])[0], wall));
});
