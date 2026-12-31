import test from 'node:test';
import assert from 'node:assert/strict';
import { DEALER_ANGLE, SEAT, SEAT_ANGLES, TABLE, ovalPoint } from '../src/ui/stage.js';
import { fitRailPose, fitTopPose, hudBand, isPortrait, padsFromHud, railPoints, restingBox } from '../src/ui/world/framing.js';

test('portrait is taller than wide', () => {
  assert.equal(isPortrait(390, 844), true);
  assert.equal(isPortrait(1440, 900), false);
});

test('hud band leaves room between header and dock', () => {
  const band = hudBand(900, 93, 122);
  assert.ok(band.top > 0 && band.bottom < 1);
  assert.ok(band.bottom - band.top > 0.6);
});

test('hidden hud uses small fallback pads', () => {
  const pads = padsFromHud({ height: 900, width: 1440, hudHidden: true, titleOpen: false });
  assert.ok(pads.headerPx < 40 && pads.dockPx < 40);
});

test('visible hud pads follow the live boxes', () => {
  const pads = padsFromHud({
    height: 900, width: 1440, hudHidden: false, titleOpen: false, headerBottom: 96, dockTop: 760,
  });
  assert.equal(pads.headerPx, 96);
  assert.equal(pads.dockPx, 140);
});

test('rail points cover every seat, the dealer, and the felt', () => {
  const pts = railPoints();
  assert.ok(pts.length >= 6 + 1 + 4);
  const dealer = ovalPoint(DEALER_ANGLE, SEAT.rx + 0.16, 0.15);
  assert.ok(pts.some((p) => Math.hypot(p.x - dealer.x, p.z - dealer.z) < 0.05));
  for (const angle of SEAT_ANGLES) {
    const seat = ovalPoint(angle, SEAT.rx, SEAT.rz);
    assert.ok(pts.some((p) => Math.hypot(p.x - seat.x, p.z - seat.z) < 0.05));
  }
});

test('desktop rail pose looks from the open near side', () => {
  const pose = fitRailPose({
    width: 1440, height: 900, headerPx: 93, dockPx: 122,
  });
  assert.ok(pose.position.z > 4);
  assert.ok(Math.abs(pose.position.x) < 1.2);
  assert.ok(pose.fov >= 40 && pose.fov <= 70);
  assert.equal(pose.portrait, false);
});

test('portrait rail pose turns the table so the long axis fills the tall screen', () => {
  const pose = fitRailPose({
    width: 390, height: 844, headerPx: 150, dockPx: 230,
  });
  assert.equal(pose.portrait, true);
  assert.ok(Math.abs(pose.position.x) > Math.abs(pose.position.z));
});

test('top pose sits above the felt and respects the hud band', () => {
  const pose = fitTopPose({
    width: 1440, height: 900, headerPx: 93, dockPx: 122,
  });
  assert.ok(pose.position.y > TABLE.top + 6);
  assert.ok(pose.far > 40);
});

test('portrait top pose uses a sideways up vector', () => {
  const pose = fitTopPose({
    width: 390, height: 844, headerPx: 150, dockPx: 230,
  });
  assert.ok(Math.abs(pose.up.x) > 0.5);
  assert.ok(Math.abs(pose.up.y) < 0.1);
});

test('portrait rail pose moves the table up when the dock grows', () => {
  const low = fitRailPose({ width: 390, height: 844, headerPx: 150, dockPx: 200 });
  const high = fitRailPose({ width: 390, height: 844, headerPx: 150, dockPx: 390 });
  assert.ok(high.target.y < low.target.y);
  assert.ok(high.dist >= low.dist);
});

test('hud bars are measured where they rest', () => {
  const offsetParent = { getBoundingClientRect: () => ({ top: 0 }) };
  const dock = { offsetParent, offsetTop: 662, offsetHeight: 232, getBoundingClientRect: () => ({ top: 676 }) };
  assert.deepEqual(restingBox(dock), { top: 662, bottom: 894, height: 232 });
  assert.equal(restingBox({ offsetParent: null, offsetTop: 0, offsetHeight: 0 }), null);
  assert.equal(restingBox(null), null);
});
