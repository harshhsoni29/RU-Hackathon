import test from 'node:test';
import assert from 'node:assert/strict';
import { TIERS, pickQuality, lowerTier, raiseTier, renderRatio, createFpsGuard } from '../src/ui/world/quality.js';

test('quality query overrides the device default', () => {
  assert.equal(pickQuality('?quality=low', { width: 1440, dpr: 2 }), 'low');
  assert.equal(pickQuality('?quality=HIGH', { width: 390, dpr: 3 }), 'high');
  assert.equal(pickQuality('?quality=ultra', { width: 1440, dpr: 1 }), 'high');
});

test('phones start on medium, desktops on high', () => {
  assert.equal(pickQuality('', { width: 390, dpr: 3 }), 'medium');
  assert.equal(pickQuality('', { width: 1440, dpr: 1 }), 'high');
});

test('tiers step down and back up toward the ceiling', () => {
  assert.equal(lowerTier('high'), 'medium');
  assert.equal(lowerTier('medium'), 'low');
  assert.equal(lowerTier('low'), 'low');
  assert.equal(raiseTier('low', 'high'), 'medium');
  assert.equal(raiseTier('medium', 'high'), 'high');
  assert.equal(raiseTier('medium', 'medium'), 'medium');
  assert.ok(TIERS.high.pixelRatio > TIERS.low.pixelRatio);
});

test('fps guard ignores a brief burst and a one-off hitch', () => {
  const guard = createFpsGuard({ start: 'high', locked: false, floor: 36, holdMs: 160, warmupMs: 200 });
  let now = 0;
  for (let i = 0; i < 30; i++) {
    now += 16;
    guard.sample(now, 60, 16);
  }
  for (let i = 0; i < 3; i++) {
    now += 40;
    guard.sample(now, 20, 40);
  }
  assert.equal(guard.tier, 'high', '120 ms burst must not drop quality');
  now += 180;
  assert.equal(guard.sample(now, 5, 180), 'high');
  now += 400;
  assert.equal(guard.sample(now, 2, 400), 'high');
  for (let i = 0; i < 10; i++) {
    now += 16;
    guard.sample(now, 60, 16);
  }
  assert.equal(guard.tier, 'high');
});

test('fps guard reacts within 250 ms of a sustained slump after warm-up', () => {
  const guard = createFpsGuard({ start: 'high', locked: false, floor: 36, holdMs: 160, warmupMs: 200 });
  let now = 0;
  for (let i = 0; i < 20; i++) {
    now += 16;
    guard.sample(now, 60, 16);
  }
  const slumpAt = now;
  while (now - slumpAt < 250) {
    now += 40;
    guard.sample(now, 20, 40);
  }
  assert.notEqual(guard.tier, 'high');
});

test('fps guard treats a steady 30 Hz cap as healthy', () => {
  const guard = createFpsGuard({ start: 'high', locked: false, floor: 36, holdMs: 160, warmupMs: 200 });
  let now = 0;
  for (let i = 0; i < 80; i++) {
    now += 33;
    guard.sample(now, 30, 33);
  }
  assert.equal(guard.tier, 'high');
});

test('fps guard recovers one tier after sustained healthy frames', () => {
  const guard = createFpsGuard({
    start: 'high', locked: false, floor: 36, holdMs: 160, warmupMs: 200, recoverMs: 400,
  });
  let now = 0;
  for (let i = 0; i < 20; i++) {
    now += 16;
    guard.sample(now, 60, 16);
  }
  for (let i = 0; i < 12; i++) {
    now += 40;
    guard.sample(now, 20, 40);
  }
  assert.notEqual(guard.tier, 'high');
  const dropped = guard.tier;
  for (let i = 0; i < 12; i++) {
    now += 16;
    guard.sample(now, 60, 16);
  }
  assert.equal(guard.tier, dropped, 'recovery waits out the backoff');
  for (let i = 0; i < 40; i++) {
    now += 16;
    guard.sample(now, 60, 16);
  }
  assert.notEqual(guard.tier, dropped);
});

test('locked quality ignores fps', () => {
  const guard = createFpsGuard({ start: 'high', locked: true, floor: 36, holdMs: 160 });
  let now = 0;
  for (let i = 0; i < 40; i++) {
    now += 50;
    guard.sample(now, 10, 50);
  }
  assert.equal(guard.tier, 'high');
});

test('phones draw medium sharper, and dropping a tier on a desktop never adds pixels', () => {
  const phone = { width: 390, dpr: 3 };
  assert.equal(renderRatio('medium', phone), 1.75);
  assert.equal(renderRatio('low', phone), 1);
  assert.equal(renderRatio('medium', { width: 390, dpr: 1 }), 1);
  for (const dpr of [1, 1.25, 2, 3]) {
    const [high, medium, low] = ['high', 'medium', 'low'].map((name) => renderRatio(name, { width: 1440, dpr }));
    assert.ok(high >= medium && medium >= low);
  }
});
