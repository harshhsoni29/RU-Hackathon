/** Fine anatomical fibres that sit under the signal. Pure geometry, no three.js. */

import { FORK, LANDMARK, nerveWay, through, unit } from './routes.js';

// from, to, count, stage of the signal that lights the tract
const TRACTS = [
  ['ME_R', 'LO_R', 22, 0], ['ME_L', 'LO_L', 22, 0],
  ['ME_R', 'LOP_R', 14, 0], ['ME_L', 'LOP_L', 14, 0],
  ['LO_R', 'LH_R', 12, 1], ['LO_L', 'LH_L', 12, 1],
  ['LO_R', 'MB_CA_R', 12, 1], ['LO_L', 'MB_CA_L', 12, 1],
  ['AL_R', 'LH_R', 12, 1], ['AL_L', 'LH_L', 12, 1],
  ['AL_R', 'MB_CA_R', 14, 1], ['AL_L', 'MB_CA_L', 14, 1],
  ['MB_CA_R', 'MB_PED_R', 12, 1], ['MB_CA_L', 'MB_PED_L', 12, 1],
  ['MB_PED_R', 'MB_VL_R', 12, 1], ['MB_PED_L', 'MB_VL_L', 12, 1],
  ['MB_PED_R', 'MB_ML_R', 10, 2], ['MB_PED_L', 'MB_ML_L', 10, 2],
  ['MB_VL_R', 'FB', 10, 2], ['MB_VL_L', 'FB', 10, 2],
  ['LH_R', 'FB', 10, 2], ['LH_L', 'FB', 10, 2],
  ['LH_R', 'LH_L', 12, 2], ['LO_R', 'LO_L', 12, 2],
  ['PB', 'FB', 10, 2], ['FB', 'EB', 12, 2],
  ['FB', 'GNG', 16, 3], ['LH_R', 'GNG', 10, 3], ['LH_L', 'GNG', 10, 3], ['SAD', 'GNG', 10, 3],
];

const mix = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });

function curve(a, b, n, bow) {
  const mid = mix(a, b, 0.5);
  return through([a, { x: mid.x + bow.x, y: mid.y + bow.y, z: mid.z + bow.z }, b], n);
}

/** A point inside the ellipsoid that fits a region's box. */
function inside(L, i, fill = 0.7) {
  const [x0, x1, y0, y1, z0, z1] = L.bb;
  const th = unit(i, 11) * Math.PI * 2;
  const ph = Math.acos(2 * unit(i, 12) - 1);
  const r = Math.cbrt(unit(i, 13)) * fill;
  return {
    x: (x0 + x1) / 2 + (Math.sin(ph) * Math.cos(th) * r * (x1 - x0)) / 2,
    y: (y0 + y1) / 2 + (Math.cos(ph) * r * (y1 - y0)) / 2,
    z: (z0 + z1) / 2 + (Math.sin(ph) * Math.sin(th) * r * (z1 - z0)) / 2,
  };
}

/** Returns { pts, stage } polylines. `lite` roughly halves the count for phones. */
export function buildFibres(landmarks, tips, lite = false) {
  const fibres = [];
  const many = (n) => (lite ? Math.max(3, Math.round(n * 0.45)) : n);
  let salt = 1;
  const add = (pts, stage) => fibres.push({ pts, stage, seed: unit(salt, 31) });

  for (const [a, b, n, stage] of TRACTS) {
    const A = landmarks[a]; const B = landmarks[b];
    if (!A || !B) continue;
    const shared = (unit(salt, 2) - 0.3) * 0.12;
    for (let i = 0; i < many(n); i++) {
      salt += 1;
      const bow = { x: (unit(salt, 3) - 0.5) * 0.05, y: shared + (unit(salt, 4) - 0.5) * 0.05, z: (unit(salt, 5) - 0.5) * 0.06 };
      add(curve(inside(A, salt), inside(B, salt + 400), 12, bow), stage);
    }
  }
  // Columns fanning through each medulla.
  for (const side of ['R', 'L']) {
    const me = landmarks[`ME_${side}`]; const lo = landmarks[`LO_${side}`];
    if (!me || !lo) continue;
    const count = many(34);
    const dir = Math.sign(me.c[0]);
    for (let i = 0; i < count; i++) {
      salt += 1;
      const t = (i / (count - 1) - 0.5) * 2.2;
      const z = me.c[2] + (unit(salt, 6) - 0.5) * 0.14;
      const out = { x: me.c[0] + dir * (0.17 * Math.cos(t) - 0.02), y: me.c[1] + 0.25 * Math.sin(t), z };
      const inn = { x: lo.c[0] + dir * 0.02, y: lo.c[1] + 0.12 * Math.sin(t), z: lo.c[2] + (unit(salt, 7) - 0.5) * 0.08 };
      add(curve(out, inn, 8, { x: 0, y: 0.02 * Math.sin(t), z: 0 }), 0);
    }
  }
  // Down the neck and through the cord.
  const g = LANDMARK.GNG; const v = LANDMARK.VNC;
  for (let i = 0; i < many(30); i++) {
    salt += 1;
    const o = unit(salt, 8) - 0.5; const d = (unit(salt, 9) - 0.5) * 0.08;
    add(through([
      { x: o * 0.3, y: g.y + 0.08, z: g.z + d },
      { x: o * 0.05, y: -0.41, z: g.z + d * 0.3 },
      { x: o * 0.2, y: -0.58, z: v.z + d },
      { x: o * 0.22, y: v.y - 0.02, z: v.z + d },
      { x: o * 0.12, y: -0.92, z: v.z + d * 0.6 },
      { x: o * 0.03, y: FORK.y - 0.04, z: FORK.z },
    ], 24), 3);
  }
  for (const tip of tips || []) {
    for (let i = 0; i < many(6); i++) {
      salt += 1;
      add(through(nerveWay(tip, (unit(salt, 10) - 0.5) * 0.03), 18), 4);
    }
  }
  return fibres;
}

/** Small glomeruli packed on the surface of each antennal lobe. */
export function glomeruli(landmarks, lite = false) {
  const out = [];
  for (const name of ['AL_R', 'AL_L']) {
    const L = landmarks[name];
    if (!L) continue;
    const n = lite ? 12 : 26;
    const [x0, x1, y0, y1, z0, z1] = L.bb;
    for (let i = 0; i < n; i++) {
      const y = 1 - (2 * (i + 0.5)) / n;
      const r = Math.sqrt(1 - y * y);
      const th = i * 2.39996;
      const k = 0.4;
      out.push({
        x: (x0 + x1) / 2 + Math.cos(th) * r * k * (x1 - x0),
        y: (y0 + y1) / 2 + y * k * (y1 - y0),
        z: (z0 + z1) / 2 + Math.sin(th) * r * k * (z1 - z0),
        r: 0.014 + unit(i, 25) * 0.01,
      });
    }
  }
  return out;
}
