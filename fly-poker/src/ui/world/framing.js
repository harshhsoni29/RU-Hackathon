/** Camera poses that keep the table, six seats, and dealer between the HUD bands. */

import { DEALER_ANGLE, SEAT, SEAT_ANGLES, TABLE, ovalPoint } from '../stage.js';

export function isPortrait(width, height) {
  return height > width * 1.05;
}

export function hudBand(height, headerPx, dockPx) {
  const H = Math.max(1, height);
  const top = Math.max(0, headerPx) / H;
  const dock = Math.max(0, dockPx) / H;
  const bottom = 1 - dock;
  return { top, bottom, dock, usable: Math.max(0.22, bottom - top) };
}

/** Turn live HUD boxes into padding. Hidden or missing HUD uses small fallbacks. */
export function padsFromHud({
  height = 900,
  width = 1440,
  hudHidden = true,
  titleOpen = false,
  headerBottom = null,
  dockTop = null,
} = {}) {
  if (titleOpen || hudHidden || headerBottom == null) {
    return width < 720
      ? { headerPx: Math.round(height * 0.06), dockPx: Math.round(height * 0.08) }
      : { headerPx: 28, dockPx: 28 };
  }
  const headerPx = Math.max(16, headerBottom);
  const dockPx = Math.max(16, height - (dockTop ?? height - 24));
  return { headerPx, dockPx };
}

/** Where a HUD bar rests in the layout. Slide-in transforms are ignored, so they never refit the camera. */
export function restingBox(el) {
  if (!el || !el.offsetParent) return null;
  const height = el.offsetHeight;
  if (height <= 2) return null;
  const top = el.offsetParent.getBoundingClientRect().top + el.offsetTop;
  return { top, bottom: top + height, height };
}

export function railPoints() {
  const pts = [];
  for (const angle of SEAT_ANGLES) {
    const p = ovalPoint(angle, SEAT.rx, SEAT.rz);
    const outward = ovalPoint(angle, SEAT.rx + 0.7, SEAT.rz + 0.7);
    pts.push({ x: p.x, y: 0.02, z: p.z });
    pts.push({ x: p.x, y: 2.05, z: p.z });
    pts.push({ x: outward.x, y: 0.7, z: outward.z });
    pts.push({ x: outward.x, y: 1.7, z: outward.z });
    pts.push({ x: p.x + 0.55, y: 1.2, z: p.z });
    pts.push({ x: p.x - 0.55, y: 1.2, z: p.z });
    pts.push({ x: p.x, y: 1.2, z: p.z + 0.55 });
    pts.push({ x: p.x, y: 1.2, z: p.z - 0.55 });
  }
  const dealer = ovalPoint(DEALER_ANGLE, SEAT.rx + 0.16, SEAT.rz);
  pts.push({ x: dealer.x, y: 0.02, z: dealer.z });
  pts.push({ x: dealer.x, y: 2.15, z: dealer.z });
  pts.push({ x: dealer.x - 0.55, y: 0.9, z: dealer.z });
  pts.push({ x: dealer.x + 0.35, y: 0.9, z: dealer.z });
  pts.push({ x: dealer.x, y: 0.9, z: dealer.z + 0.5 });
  pts.push({ x: dealer.x, y: 0.9, z: dealer.z - 0.5 });
  for (const [sx, sz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    pts.push({ x: TABLE.x + sx * TABLE.apronRx, y: TABLE.top, z: TABLE.z + sz * TABLE.apronRz });
  }
  pts.push({ x: TABLE.x, y: TABLE.top, z: TABLE.z });
  return pts;
}

function lookBasis(eye, target, up) {
  let zx = eye.x - target.x;
  let zy = eye.y - target.y;
  let zz = eye.z - target.z;
  const zLen = Math.hypot(zx, zy, zz) || 1;
  zx /= zLen; zy /= zLen; zz /= zLen;
  let xx = up.y * zz - up.z * zy;
  let xy = up.z * zx - up.x * zz;
  let xz = up.x * zy - up.y * zx;
  const xLen = Math.hypot(xx, xy, xz) || 1;
  xx /= xLen; xy /= xLen; xz /= xLen;
  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;
  return { x: [xx, xy, xz], y: [yx, yy, yz], z: [zx, zy, zz] };
}

function project(point, eye, basis, fov, aspect) {
  const dx = point.x - eye.x;
  const dy = point.y - eye.y;
  const dz = point.z - eye.z;
  const cx = basis.x[0] * dx + basis.x[1] * dy + basis.x[2] * dz;
  const cy = basis.y[0] * dx + basis.y[1] * dy + basis.y[2] * dz;
  const cz = basis.z[0] * dx + basis.z[1] * dy + basis.z[2] * dz;
  if (cz >= -0.05) return null;
  const tan = Math.tan((fov * Math.PI) / 360);
  return {
    x: cx / (-cz * tan * aspect),
    y: cy / (-cz * tan),
  };
}

function fits(points, eye, target, up, fov, aspect, band, margin) {
  const basis = lookBasis(eye, target, up);
  const yMax = 1 - band.top * 2 - margin;
  const yMin = -1 + (band.dock ?? (1 - band.bottom)) * 2 + margin;
  const xMax = 1 - margin;
  for (const p of points) {
    const ndc = project(p, eye, basis, fov, aspect);
    if (!ndc) return false;
    if (ndc.x < -xMax || ndc.x > xMax || ndc.y < yMin || ndc.y > yMax) return false;
  }
  return true;
}

function searchDistance(makeEye, target, up, fov, aspect, band, points, margin = 0.16) {
  let lo = 5;
  let hi = 48;
  for (let i = 0; i < 20; i++) {
    const mid = (lo + hi) / 2;
    if (fits(points, makeEye(mid), target, up, fov, aspect, band, margin)) hi = mid;
    else lo = mid;
  }
  return hi;
}

/** Tighter bounds for phones, where every pixel of width counts. */
function portraitPoints() {
  const pts = [];
  const add = (p, top) => {
    for (const dz of [-0.45, 0.45]) {
      pts.push({ x: p.x, y: 0.1, z: p.z + dz }, { x: p.x, y: top, z: p.z + dz });
    }
  };
  for (const angle of SEAT_ANGLES) add(ovalPoint(angle, SEAT.rx, SEAT.rz), 2.0);
  add(ovalPoint(DEALER_ANGLE, SEAT.rx + 0.16, SEAT.rz), 2.1);
  return pts;
}

/** Look down the long axis and centre the cast in the gap between the HUD bands. */
function fitPortraitPose({ width, height, headerPx, dockPx }) {
  const aspect = width / Math.max(1, height);
  const fov = 56;
  const tan = Math.tan((fov * Math.PI) / 360);
  const elev = 0.62;
  const up = { x: 0, y: 1, z: 0 };
  const points = portraitPoints();
  const yMax = 1 - (headerPx / height) * 2 - 0.03;
  const yMin = -1 + (dockPx / height) * 2 + 0.03;
  const mid = (yMax + yMin) / 2;
  const half = Math.max(0.2, (yMax - yMin) / 2);
  const pose = (dist, lift) => {
    // Slide eye and target together along the camera's up axis, so the view angle holds.
    const target = { x: TABLE.x + Math.sin(elev) * lift, y: 0.8 - Math.cos(elev) * lift, z: TABLE.z };
    const position = { x: target.x + Math.cos(elev) * dist, y: target.y + Math.sin(elev) * dist, z: target.z };
    return { position, target };
  };
  const solve = (dist) => {
    let lift = 0;
    let box;
    for (let i = 0; i < 6; i++) {
      const { position, target } = pose(dist, lift);
      const basis = lookBasis(position, target, up);
      box = { x: 0, lo: Infinity, hi: -Infinity };
      for (const p of points) {
        const n = project(p, position, basis, fov, aspect);
        if (!n) return null;
        box.x = Math.max(box.x, Math.abs(n.x));
        box.lo = Math.min(box.lo, n.y);
        box.hi = Math.max(box.hi, n.y);
      }
      if (i < 5) lift += (mid - (box.lo + box.hi) / 2) * tan * dist;
    }
    return { ...pose(dist, lift), ok: box.x <= 0.96 && (box.hi - box.lo) / 2 <= half };
  };
  let lo = 8;
  let hi = 46;
  for (let i = 0; i < 18; i++) {
    const d = (lo + hi) / 2;
    if (solve(d)?.ok) hi = d;
    else lo = d;
  }
  const { position, target } = solve(hi);
  return { position, target, fov, up, portrait: true, dist: hi, far: Math.max(48, hi + 28) };
}

export function fitRailPose({
  width = 1440,
  height = 900,
  headerPx = 88,
  dockPx = 120,
} = {}) {
  if (isPortrait(width, height)) return fitPortraitPose({ width, height, headerPx, dockPx });
  const portrait = false;
  const aspect = width / Math.max(1, height);
  const fov = 44;
  const band = hudBand(height, headerPx, dockPx);
  const target = { x: TABLE.x, y: 0.92, z: TABLE.z };
  const up = { x: 0, y: 1, z: 0 };
  const elev = portrait ? 0.22 : 0.28;
  const makeEye = (dist) => {
    const horiz = Math.cos(elev) * dist;
    const y = target.y + Math.sin(elev) * dist;
    if (portrait) return { x: TABLE.x + horiz, y, z: TABLE.z + 0.1 };
    return { x: TABLE.x, y, z: TABLE.z + horiz };
  };
  // A tall betting dock gets a little less margin, which keeps the table from shrinking.
  const slack = Math.min(0.04, Math.max(0, dockPx - 170) / 40 * 0.04);
  const dist = searchDistance(makeEye, target, up, fov, aspect, band, railPoints(), 0.16 - slack) * (portrait ? 1.04 : 1.02);
  const position = makeEye(dist);
  const shift = ((dockPx - headerPx) / Math.max(1, height)) * Math.tan((fov * Math.PI) / 360) * dist;
  if (portrait) target.x -= shift * 0.2;
  else target.z -= shift * 0.42;
  return { position, target, fov, up, portrait, dist, far: Math.max(48, dist + 28) };
}

export function fitTopPose({
  width = 1440,
  height = 900,
  headerPx = 88,
  dockPx = 120,
} = {}) {
  const portrait = isPortrait(width, height);
  const aspect = width / Math.max(1, height);
  const fov = 50;
  const band = hudBand(height, headerPx, dockPx);
  const up = portrait ? { x: -1, y: 0, z: 0 } : { x: 0, y: 0, z: -1 };
  const target = { x: TABLE.x, y: TABLE.top, z: TABLE.z };
  const points = railPoints().map((p) => ({ ...p, y: TABLE.top }));
  const makeEye = (dist) => ({ x: TABLE.x, y: TABLE.top + dist, z: TABLE.z });
  const dist = searchDistance(makeEye, target, up, fov, aspect, band, points);
  const shift = ((dockPx - headerPx) / Math.max(1, height)) * Math.tan((fov * Math.PI) / 360) * dist;
  if (portrait) target.x += shift;
  else target.z += shift;
  const position = { x: target.x, y: TABLE.top + dist, z: target.z };
  return { position, target, fov, up, portrait, dist, far: Math.max(48, dist + 28) };
}
