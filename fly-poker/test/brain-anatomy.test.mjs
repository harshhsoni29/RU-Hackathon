import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseAnatomy, prepareAnatomy, signedVolume, boundsOf } from '../src/ui/brain/mesh.js';
import { buildFibres, glomeruli } from '../src/ui/brain/fibres.js';
import { MOTOR_TIPS, FORK, LANDMARK, changeCurve } from '../src/ui/brain/routes.js';

const file = readFileSync(new URL('../assets/brain/anatomy.bin', import.meta.url));
const meta = JSON.parse(readFileSync(new URL('../assets/brain/anatomy.json', import.meta.url), 'utf8'));
const load = () => prepareAnatomy(parseAnatomy(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength)));

test('the packed anatomy is small, faces outward, and maps onto the signal stages', () => {
  assert.ok(file.byteLength < 1.5e6);
  const parts = load();
  assert.ok(parts.length > 20);
  for (const p of parts) assert.ok(signedVolume(p) > 0, `${p.name} faces inward`);
  for (const stage of [0, 1, 2, 3]) assert.ok(parts.some((p) => p.stage === stage), `no region for stage ${stage}`);
});

test('the nerve cord hangs below the brain with its narrow tail at the bottom', () => {
  const cord = load().find((p) => p.name === 'VNC');
  const b = boundsOf(cord.positions);
  const width = (lo, hi) => {
    let a = Infinity; let z = -Infinity;
    for (let i = 0; i < cord.positions.length; i += 3) {
      const y = cord.positions[i + 1];
      if (y >= lo && y <= hi) { a = Math.min(a, cord.positions[i]); z = Math.max(z, cord.positions[i]); }
    }
    return z - a;
  };
  const span = b.hi[1] - b.lo[1];
  assert.ok(width(b.hi[1] - span * 0.4, b.hi[1]) > width(b.lo[1], b.lo[1] + span * 0.2));
  assert.ok(b.hi[1] < LANDMARK.GNG.y);
  assert.ok(FORK.y > b.lo[1] && FORK.y < b.hi[1]);
  for (const tip of MOTOR_TIPS) assert.ok(tip.y < b.lo[1]);
});

test('fibres are plentiful, lighter on phones, and tagged by stage', () => {
  const full = buildFibres(meta.landmarks, MOTOR_TIPS, false);
  const lite = buildFibres(meta.landmarks, MOTOR_TIPS, true);
  assert.ok(full.length >= 300);
  assert.ok(lite.length < full.length * 0.7);
  assert.ok(full.every((f) => f.pts.length > 2 && f.stage >= 0 && f.stage <= 4));
  assert.ok(glomeruli(meta.landmarks).length > 10);
});

test('rewired connections to a move run down the cord', () => {
  const a = { p: { x: 0.08, y: -0.25, z: 0 }, dir: { x: 0, y: -1, z: 0 }, layer: 3, side: 1 };
  const b = { p: { ...MOTOR_TIPS[4] }, dir: { x: 0, y: -1, z: 0 }, layer: 4, side: 0 };
  const mid = changeCurve(a, b).find((p) => p.y < LANDMARK.VNC.y);
  assert.ok(Math.abs(mid.x) < 0.12);
});
