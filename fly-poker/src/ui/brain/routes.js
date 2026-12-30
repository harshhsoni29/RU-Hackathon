/**
 * Chooses which of the model's real connections to draw and lays them out inside the brain.
 * The shape is illustrative, so each decision places its own routes where they read clearly.
 * Pure data: no DOM, no three.js.
 */

export const LAYER_KEYS = ['sensory', 'kenyon', 'central', 'descending', 'motor'];
export const MAX_ROUTES = 7;
const MIN_ROUTES = 4;

/** The five move outputs, fanned out below the ventral nerve cord. */
export const MOTOR_TIPS = [-2, -1, 0, 1, 2].map((k) => ({ x: k * 0.27, y: -1.24 + Math.abs(k) * 0.025, z: 0 }));
/** Where the cord splits toward the outputs. */
export const FORK = { x: 0, y: -1.02, z: -0.02 };

/** Landmark centres from the packed JFRC2 / BANC meshes, dorsal up. */
export const LANDMARK = {
  ME_R: { x: -0.6495, y: -0.133, z: -0.0415 },
  ME_L: { x: 0.6599, y: -0.1011, z: -0.0362 },
  LO_R: { x: -0.4737, y: -0.0512, z: -0.0844 },
  LO_L: { x: 0.4737, y: -0.0512, z: -0.0844 },
  MB_R: { x: -0.226, y: 0.24, z: -0.04 },
  MB_L: { x: 0.222, y: 0.25, z: -0.03 },
  CX: { x: 0, y: 0.16, z: 0.0 },
  GNG: { x: 0.004, y: -0.228, z: -0.018 },
  VNC: { x: 0, y: -0.74, z: -0.02 },
};

export function unit(i, salt) {
  const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453;
  return x - Math.floor(x);
}

export const layerOf = (node) => (node ? node.x : -1);
const tipOf = (g, i) => ({ ...MOTOR_TIPS[g.nodes[i]?.y ?? 2] });

/** Every forward path from an input to `motor`, strongest first. */
function allPaths(g, motor) {
  const out = new Map();
  for (const e of g.edges) {
    const a = layerOf(g.nodes[e.from]);
    const b = layerOf(g.nodes[e.to]);
    if (b <= a || (b === 4 && e.to !== motor)) continue;
    if (!out.has(e.from)) out.set(e.from, []);
    out.get(e.from).push(e);
  }
  const flow = (e) => {
    const skip = layerOf(g.nodes[e.to]) - layerOf(g.nodes[e.from]) > 1;
    return (0.03 + (g.act[e.from] || 0)) * (e.gain ?? 1) * (e.sign < 0 ? 0.2 : 1) * (skip ? 0.55 : 1);
  };
  const paths = [];
  const walk = (at, edges, score) => {
    if (at === motor) {
      paths.push({ edges: [...edges], strength: score ** (1 / edges.length) });
      return;
    }
    for (const e of out.get(at) || []) {
      edges.push(e);
      walk(e.to, edges, score * flow(e));
      edges.pop();
    }
  };
  g.nodes.forEach((n, i) => { if (layerOf(n) === 0) walk(i, [], 1); });
  return paths.sort((a, b) => b.strength - a.strength);
}

/**
 * The strongest connected routes into the chosen move. Active inputs get a route each;
 * when few inputs are active, the strongest ones branch.
 */
export function pickRoutes(g, chosen) {
  const empty = { motor: -1, routes: [], lines: [], inputs: [] };
  if (!g?.nodes?.length || !g.edges?.length || layerOf(g.nodes[chosen]) !== 4) return empty;
  const paths = allPaths(g, chosen);
  if (!paths.length) return empty;
  const best = paths[0].strength;
  const picked = [];
  const used = new Set();
  const starts = new Map();
  const owner = new Map(); // node -> group of routes it ties together
  const load = [0, 0];
  const groupsOf = (p) => new Set(p.edges.map((e) => owner.get(e.from)).filter((x) => x != null));
  const take = (p) => {
    picked.push(p);
    const [joined] = groupsOf(p);
    const side = joined ?? (load[0] <= load[1] ? 0 : 1);
    load[side]++;
    for (const e of p.edges) { used.add(e.i); if (!owner.has(e.from)) owner.set(e.from, side); }
    starts.set(p.edges[0].from, (starts.get(p.edges[0].from) || 0) + 1);
  };
  const fresh = (p) => p.edges.filter((e) => !used.has(e.i)).length;
  const live = (p) => (g.act[p.edges[0].from] || 0) > 0.04 && p.strength > best * 0.3;

  for (const p of paths) {
    if (picked.length >= MAX_ROUTES) break;
    const id = p.edges[0].from;
    if (!live(p) || starts.has(id)) continue;
    // Among near-equal routes from this input, prefer one that keeps both halves of the brain in use.
    const near = paths.filter((q) => q.edges[0].from === id && q.strength > p.strength * 0.6);
    const light = load[0] <= load[1] ? 0 : 1;
    take(near.find((q) => !groupsOf(q).size) || near.find((q) => groupsOf(q).size === 1 && groupsOf(q).has(light)) || p);
  }
  for (const p of paths) {
    if (picked.length >= MAX_ROUTES) break;
    if (live(p) && starts.get(p.edges[0].from) < 2 && fresh(p) >= 2 && groupsOf(p).size === 1) take(p);
  }
  for (const p of paths) {
    if (picked.length >= MIN_ROUTES) break;
    if (!starts.has(p.edges[0].from)) take(p);
  }
  for (const p of paths) {
    if (picked.length >= MIN_ROUTES) break;
    if (fresh(p) >= 2) take(p);
  }
  picked.sort((a, b) => b.strength - a.strength);

  const routes = picked.map((p) => ({
    edges: p.edges, nodes: [p.edges[0].from, ...p.edges.map((e) => e.to)],
    sensory: p.edges[0].from, strength: p.strength / best,
  }));
  const lines = [];
  const seen = new Set();
  routes.forEach((r, route) => {
    for (const e of r.edges) {
      if (seen.has(e.i)) continue;
      seen.add(e.i);
      lines.push({ edge: e.i, from: e.from, to: e.to, sign: e.sign, route, stage: layerOf(g.nodes[e.to]), strength: r.strength });
    }
  });
  return { motor: chosen, routes, lines, inputs: [...new Set(routes.map((r) => r.sensory))] };
}

/* ---------- Layout ---------- */

const mix = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });

/** One lane through a hemisphere, placed on the real neuropils. u = 0 is the upper lane. */
function lane(side, u, layer, z) {
  const key = side < 0 ? 'R' : 'L';
  if (layer === 0) {
    const a = LANDMARK[`ME_${key}`];
    const b = LANDMARK[`LO_${key}`];
    return { x: a.x + (b.x - a.x) * (0.05 + Math.abs(u - 0.5) * 0.5), y: a.y + (0.5 - u) * 0.36, z: a.z + z };
  }
  if (layer === 1) {
    const m = LANDMARK[`MB_${key}`];
    return { x: m.x + side * (u - 0.3) * 0.16, y: m.y + 0.06 + (0.5 - u) * 0.16, z: m.z + z * 0.6 };
  }
  if (layer === 2) {
    const c = LANDMARK.CX;
    return { x: c.x + side * (0.03 + u * 0.09), y: c.y + 0.02 + (0.5 - u) * 0.12, z: c.z + z * 0.5 };
  }
  const g = LANDMARK.GNG;
  return { x: g.x + side * (0.03 + u * 0.1), y: g.y + 0.04 - u * 0.1, z: g.z + z * 0.4 };
}

/** Direction the signal travels as it passes each layer, so hops join without kinks. */
function heading(layer, side) {
  return [
    { x: -side, y: 0.15, z: 0.05 },
    { x: -side * 0.55, y: -0.35, z: 0.1 },
    { x: -side * 0.25, y: -0.85, z: 0 },
    { x: -side * 0.08, y: -1, z: 0 },
    { x: 0, y: -1, z: 0 },
  ][layer];
}

function bezier(a, c1, c2, b, n) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const p = mix(a, c1, t); const q = mix(c1, c2, t); const r = mix(c2, b, t);
    pts.push(mix(mix(p, q, t), mix(q, r, t), t));
  }
  return pts;
}
const along = (p, d, k) => ({ x: p.x + d.x * k, y: p.y + d.y * k, z: p.z + d.z * k });

/** A smooth path through every point (Catmull-Rom). */
export function through(way, n) {
  const pts = [];
  const per = Math.max(4, Math.round(n / (way.length - 1)));
  for (let i = 0; i < way.length - 1; i++) {
    const p0 = way[Math.max(0, i - 1)]; const p1 = way[i]; const p2 = way[i + 1]; const p3 = way[Math.min(way.length - 1, i + 2)];
    const c1 = { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6, z: p1.z + (p2.z - p0.z) / 6 };
    const c2 = { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6, z: p2.z - (p3.z - p1.z) / 6 };
    const seg = bezier(p1, c1, c2, p2, per);
    pts.push(...(i ? seg.slice(1) : seg));
  }
  pts[0] = { ...way[0] };
  pts[pts.length - 1] = { ...way[way.length - 1] };
  return pts;
}

/** The nerve that leaves the cord for one output. */
export function nerveWay(tip, off = 0) {
  const k = tip.x / 0.54;
  return [
    { x: FORK.x + k * 0.02 + off, y: FORK.y, z: FORK.z },
    { x: tip.x * 0.35 + off, y: FORK.y - 0.12 + Math.abs(k) * 0.03, z: tip.z },
    { x: tip.x * 0.88 + off * 0.5, y: tip.y + 0.07, z: tip.z },
    tip,
  ];
}
export const nerveCurve = (tip) => through(nerveWay(tip), 30);

/** Smooth curve for one hop between two placed nodes, following the anatomical tract. */
export function hopCurve(a, b, n = 28) {
  const g = LANDMARK.GNG;
  if (b.layer === 4) {
    const off = Math.max(-0.07, Math.min(0.07, a.p.x * 0.5 + (a.p.y - g.y) * 0.3));
    const way = [a.p];
    if (a.layer < 3) way.push({ x: a.p.x * 0.4, y: (a.p.y + g.y) / 2, z: a.p.z * 0.5 });
    way.push({ x: off * 0.45, y: -0.4, z: g.z }, { x: off * 0.8, y: -0.56, z: LANDMARK.VNC.z + a.p.z * 0.3 },
      { x: off, y: LANDMARK.VNC.y, z: LANDMARK.VNC.z + a.p.z * 0.3 }, { x: off * 0.6, y: -0.9, z: FORK.z }, ...nerveWay(b.p, off * 0.15));
    return through(way, n * 2);
  }
  if (a.layer === 0 && b.layer === 1) {
    const u = (a.p.y - LANDMARK.ME_R.y) * 0.4;
    return through([a.p, { x: a.side * 0.47, y: 0.02 + u, z: a.p.z }, { x: a.side * 0.37, y: 0.17 + u * 0.6, z: (a.p.z + b.p.z) / 2 }, b.p], n);
  }
  if (a.layer === 2 && b.layer === 3) {
    return through([a.p, { x: a.side * (0.06 + Math.abs(b.p.x) * 0.8), y: (a.p.y + b.p.y) / 2, z: (a.p.z + b.p.z) / 2 }, b.p], n);
  }
  const len = Math.hypot(b.p.x - a.p.x, b.p.y - a.p.y, b.p.z - a.p.z);
  const k = a.layer === 0 ? 0.45 : 0.32;
  return bezier(a.p, along(a.p, a.dir, len * k), along(b.p, b.dir, -len * k), b.p, n);
}

/**
 * Places each node used by the picked routes. Connected nodes share a hemisphere,
 * and each route keeps its own lane from the eye down to the cord.
 */
export function layoutRoutes(g, picked) {
  const spots = new Map();
  if (!picked.routes.length) return spots;
  // Group routes that share any node before the move.
  const groups = [];
  for (const r of picked.routes) {
    const ids = r.nodes.slice(0, -1);
    const hits = groups.filter((gr) => ids.some((id) => gr.ids.has(id)));
    const gr = hits[0] || { ids: new Set(), routes: [] };
    if (!hits.length) groups.push(gr);
    for (const other of hits.slice(1)) {
      other.ids.forEach((id) => gr.ids.add(id));
      gr.routes.push(...other.routes);
      groups.splice(groups.indexOf(other), 1);
    }
    ids.forEach((id) => gr.ids.add(id));
    gr.routes.push(r);
  }
  const sides = { '-1': [], 1: [] };
  for (const gr of [...groups].sort((a, b) => b.routes.length - a.routes.length)) {
    sides[sides[-1].length <= sides[1].length ? -1 : 1].push(...gr.routes);
  }
  for (const side of [-1, 1]) {
    const list = sides[side];
    for (const layer of [0, 1, 2, 3]) {
      const ids = [...new Set(list.flatMap((r) => r.nodes.filter((id) => layerOf(g.nodes[id]) === layer)))];
      ids.forEach((id, k) => {
        const u = ids.length === 1 ? 0.4 : 0.08 + (k / (ids.length - 1)) * 0.84;
        const z = (unit(id, 3) - 0.5) * 0.16;
        spots.set(id, { p: lane(side, u, layer, z), dir: heading(layer, side), layer, side });
      });
    }
  }
  spots.set(picked.motor, { p: tipOf(g, picked.motor), dir: heading(4, 0), layer: 4, side: 0 });
  return spots;
}

/* ---------- Changes ---------- */

/** The strongest rewired connections, with both stronger and weaker ones represented. */
export function pickChanges(g, changes, limit = 10) {
  if (!g?.edges?.length || !changes?.size) return [];
  let max = 0;
  for (const v of changes.values()) max = Math.max(max, Math.abs(v));
  if (!max) return [];
  const rows = g.edges
    .map((e) => {
      const delta = changes.get(e.i) || 0;
      return { edge: e.i, from: e.from, to: e.to, delta, rel: Math.abs(delta) / max };
    })
    .filter((r) => r.rel >= 0.18)
    .sort((a, b) => b.rel - a.rel);
  const half = Math.ceil(limit / 2);
  const up = rows.filter((r) => r.delta > 0);
  const down = rows.filter((r) => r.delta < 0);
  const nUp = Math.max(Math.min(up.length, half), limit - down.length);
  const kept = up.slice(0, nUp);
  return [...kept, ...down.slice(0, limit - kept.length)].sort((a, b) => b.rel - a.rel);
}

/** Places the nodes touched by rewired connections, alternating sides. */
export function layoutChanges(g, rows) {
  const spots = new Map();
  const ids = [...new Set(rows.flatMap((r) => [r.from, r.to]))];
  const sideOf = new Map();
  let flip = -1;
  for (const r of rows) {
    const known = sideOf.get(r.from) ?? sideOf.get(r.to);
    const side = known ?? flip;
    if (known == null) flip = -flip;
    for (const id of [r.from, r.to]) if (!sideOf.has(id) && layerOf(g.nodes[id]) < 4) sideOf.set(id, side);
  }
  for (const side of [-1, 1]) {
    for (const layer of [0, 1, 2, 3]) {
      const here = ids.filter((id) => sideOf.get(id) === side && layerOf(g.nodes[id]) === layer);
      here.forEach((id, k) => {
        const u = here.length === 1 ? 0.45 : 0.1 + (k / (here.length - 1)) * 0.8;
        spots.set(id, { p: lane(side, u, layer, (unit(id, 3) - 0.5) * 0.16), dir: heading(layer, side), layer, side });
      });
    }
  }
  for (const id of ids) if (layerOf(g.nodes[id]) === 4) spots.set(id, { p: tipOf(g, id), dir: heading(4, 0), layer: 4, side: 0 });
  return spots;
}

/** Curve for a rewired connection, which may run sideways or backward. */
export function changeCurve(a, b) {
  if (b.layer === 4) return hopCurve(a, b);
  if (b.layer > a.layer) return hopCurve(a, b);
  const len = Math.max(0.12, Math.hypot(b.p.x - a.p.x, b.p.y - a.p.y));
  const bow = { x: (a.side || 1) * 0.5, y: 0.9, z: 0.4 };
  return bezier(a.p, along(a.p, bow, len * 0.6), along(b.p, bow, len * 0.6), b.p, 24);
}
