/**
 * The 3D fly brain. Neuropil shells come from real Drosophila meshes.
 * Travelling lines follow the model's real connections and are driven by anime.js.
 * The view draws only while something moves.
 */
import * as THREE from 'three';
import { animate, createTimeline, stagger } from 'https://cdn.jsdelivr.net/npm/animejs@4.5.0/dist/bundles/anime.esm.min.js';
import { reducedMotion } from '../ux.js';
import { MOVE, MOVES, MOVE_GLYPH, SENSES, nodeName } from './words.js';
import { loadAnatomy, NEUROPIL_NAMES } from './anatomy.js';
import { CORD } from './mesh.js';
import { changeCurve, hopCurve, layoutChanges, layoutRoutes, nerveCurve, pickChanges, pickRoutes } from './routes.js';

const HOME = { azimuth: 0.2, polar: 1.42, zoom: 1, panX: 0, panY: 0 };
const CENTER_Y = -0.4;
const STAGE_MS = 820;
const HOP_MS = 760;
const SPREAD_MS = 300;
const LEAD_MS = 300;
const GLOW = 8;

/* ---------- Shaders ---------- */

const SHELL_VERT = `
varying vec3 vN;
varying vec3 vV;
varying vec3 vW;
void main() {
  vW = (modelMatrix * vec4(position, 1.0)).xyz;
  vN = normalize(normalMatrix * normal);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vV = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;

// Flat bands of light, an engraved hatch on the lit side, and a hard rim.
const SHELL_FRAG = `
uniform vec3 uDark;
uniform vec3 uMid;
uniform vec3 uRim;
uniform vec3 uHot;
uniform float uBody;
uniform float uEdge;
uniform float uHatch;
uniform float uLit;
uniform float uDim;
varying vec3 vN;
varying vec3 vV;
varying vec3 vW;
void main() {
  vec3 n = normalize(vN);
  if (!gl_FrontFacing) n = -n;
  vec3 v = normalize(vV);
  float facing = clamp(abs(dot(n, v)), 0.0, 1.0);
  float rim = 1.0 - facing;
  float key = dot(n, normalize(vec3(-0.55, 0.7, 0.45)));
  float band = smoothstep(0.05, 0.12, key) * 0.55 + smoothstep(0.55, 0.6, key) * 0.45;
  float c = (vW.y + vW.x * 0.35 + vW.z * 0.6) * uHatch;
  float fw = fwidth(c);
  float hatch = 1.0 - smoothstep(0.08, 0.08 + fw * 1.2 + 0.04, abs(fract(c) - 0.5) - 0.02);
  hatch *= smoothstep(-0.2, 0.5, key) * (1.0 - smoothstep(0.35, 0.7, fw));
  float edge = smoothstep(0.5, 0.78, rim);
  vec3 col = mix(uDark, uMid, band);
  col = mix(col, uHot, uLit * (0.25 + band * 0.45));
  col = mix(col, uRim, hatch * 0.55);
  col = mix(col, mix(uRim, uHot, uLit), edge);
  float a = uBody * (0.55 + band * 0.45) + hatch * uBody * 0.5 + edge * uEdge + uLit * 0.22;
  a = clamp(a * uDim, 0.0, 1.0);
  gl_FragColor = vec4(col * a, a);
}`;

const LINE_VERT = `
attribute vec3 tangent;
attribute float side;
attribute float along;
uniform vec2 uSize;
uniform float uWidth;
varying float vAlong;
varying float vSide;
void main() {
  vAlong = along;
  vSide = side;
  mat4 m = projectionMatrix * modelViewMatrix;
  vec4 clip = m * vec4(position, 1.0);
  vec4 next = m * vec4(position + tangent * 0.02, 1.0);
  vec2 dir = (next.xy / next.w - clip.xy / clip.w) * uSize;
  dir = length(dir) > 1e-5 ? normalize(dir) : vec2(1.0, 0.0);
  clip.xy += vec2(-dir.y, dir.x) * side * uWidth * 2.0 / uSize * clip.w;
  gl_Position = clip;
}`;

// A bright core inside a dark keyline, so lines stay readable over the tissue.
const LINE_FRAG = `
uniform vec3 uTrail;
uniform vec3 uHead;
uniform vec3 uDone;
uniform float uProgress;
uniform float uAlpha;
uniform float uLive;
uniform float uChosen;
uniform float uCore;
uniform float uTail;
uniform float uDash;
uniform float uFrom;
varying float vAlong;
varying float vSide;
void main() {
  float behind = uProgress - vAlong;
  if (behind < 0.0 || uProgress <= 0.0 || vAlong < uFrom) discard;
  if (uDash > 0.5 && fract(vAlong * uDash) > 0.5) discard;
  float d = abs(vSide);
  float head = uLive * exp(-behind / uTail);
  float w = uCore * (1.0 + head * 0.9);
  float core = 1.0 - smoothstep(w * 0.75, w * 1.2, d);
  float keyline = 1.0 - smoothstep(w * 1.3, w * 2.1, d);
  float glow = exp(-d * 4.0) * (1.0 - d);
  vec3 col = mix(uTrail, uDone, uChosen * smoothstep(0.3, 0.95, vAlong));
  col = mix(col, uHead, head * 0.9);
  float a = min(1.0, core * (uAlpha + head * 0.6) + glow * (0.14 * uAlpha + 0.6 * head));
  float shade = max(a, keyline * 0.7 * min(1.0, uAlpha * 1.4));
  gl_FragColor = vec4(col * a, shade);
}`;

const FIBRE_VERT = `
attribute float along;
attribute float stage;
attribute float seed;
uniform float uWave[5];
varying float vAlong;
varying float vSpark;
void main() {
  vAlong = along;
  float w = uWave[int(stage + 0.5)] * 1.8 - seed * 0.8;
  float d = w - along;
  vSpark = d > 0.0 && w < 1.3 ? exp(-d * 5.0) : 0.0;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const FIBRE_FRAG = `
uniform vec3 uColor;
uniform vec3 uSpark;
uniform float uAlpha;
varying float vAlong;
varying float vSpark;
void main() {
  float a = min(1.0, uAlpha * (0.3 + 0.7 * sin(vAlong * 3.14159)) + vSpark * 0.8);
  gl_FragColor = vec4(mix(uColor, uSpark, vSpark) * a, a);
}`;

const SPARK_VERT = `
attribute float size;
attribute float shape;
attribute vec4 tint;
uniform float uDpr;
varying vec4 vTint;
varying float vShape;
void main() {
  vTint = tint;
  vShape = shape;
  gl_PointSize = size * uDpr;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
// shape 0 glow, 1 diamond, 2 filled up-triangle, 3 hollow down-triangle, 4 burst
const SPARK_FRAG = `
varying vec4 vTint;
varying float vShape;
float tri(vec2 p) { return max(abs(p.x) * 0.866 + p.y * 0.5, -p.y) - 0.42; }
void main() {
  vec2 p = vec2(gl_PointCoord.x - 0.5, 0.5 - gl_PointCoord.y) * 2.0;
  float r = length(p);
  float a; float shade;
  if (vShape < 0.5) {
    if (r > 1.0) discard;
    a = (1.0 - smoothstep(0.16, 0.3, r)) + exp(-r * 4.0) * 0.8 * (1.0 - r);
    shade = a;
  } else if (vShape < 1.5) {
    float d = abs(p.x) + abs(p.y);
    a = 1.0 - smoothstep(0.5, 0.6, d);
    shade = max(a, (1.0 - smoothstep(0.75, 0.9, d)) * 0.8);
  } else if (vShape < 2.5) {
    float d = tri(p + vec2(0.0, 0.12));
    a = 1.0 - smoothstep(0.0, 0.06, d);
    shade = max(a, (1.0 - smoothstep(0.1, 0.16, d)) * 0.9);
  } else if (vShape < 3.5) {
    float d = tri(vec2(p.x, -p.y) + vec2(0.0, 0.12));
    a = 1.0 - smoothstep(0.07, 0.12, abs(d + 0.08));
    shade = max(a, (1.0 - smoothstep(0.08, 0.14, d)) * 0.9);
  } else {
    if (r > 1.0) discard;
    float ang = atan(p.y, p.x);
    float spike = abs(fract(ang * 1.4324) - 0.5) * 2.0;
    float edge = mix(0.45, 1.0, spike * spike);
    a = (1.0 - smoothstep(edge - 0.04, edge, r)) * smoothstep(edge - 0.3, edge - 0.26, r);
    shade = a;
  }
  a = min(a, 1.0) * vTint.a;
  shade = min(shade, 1.0) * vTint.a;
  gl_FragColor = vec4(vTint.rgb * a, shade);
}`;

const OVER = { transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor };

function hex(name, fallback) {
  const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const n = parseInt((/^#[0-9a-f]{6}$/i.test(raw) ? raw : fallback).slice(1), 16);
  return new THREE.Vector3(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

/* ---------- Geometry ---------- */

function ribbon(points) {
  const n = points.length;
  const pos = new Float32Array(n * 6);
  const tan = new Float32Array(n * 6);
  const side = new Float32Array(n * 2);
  const at = new Float32Array(n * 2);
  const dist = [0];
  for (let i = 1; i < n; i++) dist.push(dist[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y, points[i].z - points[i - 1].z));
  const len = dist[n - 1] || 1;
  const idx = [];
  points.forEach((p, i) => {
    const a = points[Math.max(0, i - 1)];
    const b = points[Math.min(n - 1, i + 1)];
    for (let s = 0; s < 2; s++) {
      const v = i * 2 + s;
      pos.set([p.x, p.y, p.z], v * 3);
      tan.set([b.x - a.x, b.y - a.y, b.z - a.z], v * 3);
      side[v] = s ? 1 : -1;
      at[v] = dist[i] / len;
    }
    if (i < n - 1) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('tangent', new THREE.BufferAttribute(tan, 3));
  geo.setAttribute('side', new THREE.BufferAttribute(side, 1));
  geo.setAttribute('along', new THREE.BufferAttribute(at, 1));
  geo.setIndex(idx);
  return { geo, dist, len };
}

function pointAt(line, t) {
  const want = t * line.len;
  let i = 1;
  while (i < line.dist.length - 1 && line.dist[i] < want) i++;
  const k = (want - line.dist[i - 1]) / ((line.dist[i] - line.dist[i - 1]) || 1);
  const a = line.points[i - 1];
  const b = line.points[i];
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k };
}

/** Joins several indexed parts into one geometry and remembers which triangles came from where. */
function merge(parts) {
  let nv = 0; let ni = 0;
  for (const p of parts) { nv += p.positions.length; ni += p.indices.length; }
  const pos = new Float32Array(nv);
  const idx = new Uint32Array(ni);
  const ranges = [];
  let ov = 0; let oi = 0;
  for (const p of parts) {
    pos.set(p.positions, ov);
    for (let i = 0; i < p.indices.length; i++) idx[oi + i] = p.indices[i] + ov / 3;
    oi += p.indices.length;
    ov += p.positions.length;
    ranges.push({ end: oi / 3, name: p.name });
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeVertexNormals();
  return { geo, ranges };
}

const partOf = (name, geo) => {
  const part = { name, positions: geo.attributes.position.array.slice(), indices: Array.from(geo.index.array) };
  geo.dispose();
  return part;
};

/** A tube that thins toward its end. */
function tube(name, points, r0, r1, sides) {
  const path = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(p.x, p.y, p.z)));
  const segs = 20;
  const geo = new THREE.TubeGeometry(path, segs, 1, sides, false);
  const pos = geo.attributes.position;
  const c = new THREE.Vector3(); const v = new THREE.Vector3();
  for (let i = 0; i <= segs; i++) {
    path.getPointAt(i / segs, c);
    const r = r0 + (r1 - r0) * (i / segs);
    for (let j = 0; j <= sides; j++) {
      const k = i * (sides + 1) + j;
      v.fromBufferAttribute(pos, k).sub(c).multiplyScalar(r).add(c);
      pos.setXYZ(k, v.x, v.y, v.z);
    }
  }
  return partOf(name, geo);
}

function fibreGeometry(fibres) {
  const pos = []; const along = []; const stage = []; const seed = [];
  for (const f of fibres) {
    const last = f.pts.length - 1;
    for (let i = 0; i < last; i++) {
      for (const k of [i, i + 1]) {
        const p = f.pts[k];
        pos.push(p.x, p.y, p.z); along.push(k / last); stage.push(f.stage); seed.push(f.seed);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('along', new THREE.Float32BufferAttribute(along, 1));
  geo.setAttribute('stage', new THREE.Float32BufferAttribute(stage, 1));
  geo.setAttribute('seed', new THREE.Float32BufferAttribute(seed, 1));
  return geo;
}

function keyOf(g, chosen, view, changes, legal) {
  if (view === 'change') return `c|${[...(changes || [])].map(([k, v]) => `${k}:${v.toFixed(4)}`).join()}`;
  return `s|${chosen}|${(legal || []).join()}|${g.act.map((v) => v.toFixed(3)).join()}|${g.edges.reduce((s, e) => s + e.gain, 0).toFixed(3)}`;
}

function liteMode(host) {
  return (host.clientWidth || window.innerWidth) < 520 || (navigator.hardwareConcurrency || 8) <= 4 || document.documentElement.classList.contains('is-slow');
}

const glyph = (move) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${MOVE_GLYPH[move]}"/></svg>`;

/** Rejects when WebGL or the anatomy is unavailable. onStep(index, playing) reports progress; -1 means finished. */
export async function createBrainView(host, { onStep }) {
  const lite = liteMode(host);
  const anatomy = await loadAnatomy(lite);
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setClearColor(0x000000, 0);
  const canvas = renderer.domElement;
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', '3D fly brain. Drag or use the arrow keys to turn it.');
  canvas.tabIndex = 0;
  const labels = document.createElement('div');
  labels.className = 'fb-tags';
  labels.setAttribute('aria-hidden', 'true');
  const hover = document.createElement('p');
  hover.className = 'fb-hover';
  hover.hidden = true;
  // All five moves sit in one fixed row. Each has a leader line from its own nerve.
  const svgNs = 'http://www.w3.org/2000/svg';
  const leads = document.createElementNS(svgNs, 'svg');
  leads.setAttribute('class', 'fb-leads');
  const rack = document.createElement('div');
  rack.className = 'fb-rack';
  const slots = MOVES.map((mv) => {
    const el = document.createElement('span');
    el.className = 'fb-slot';
    el.innerHTML = `<i>${glyph(mv)}</i><span>${MOVE[mv]}</span>`;
    rack.append(el);
    const lead = document.createElementNS(svgNs, 'path');
    leads.append(lead);
    return { mv, el, mark: el.firstChild, lead, state: '', x: 0, y: 0 };
  });
  host.append(canvas, labels, hover);
  labels.append(leads, rack);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 40);
  const C = {
    s1: hex('--scale-1', '#2a0d11'), s2: hex('--scale-2', '#470f17'), s3: hex('--scale-3', '#6e121d'),
    s4: hex('--scale-4', '#9c1424'), s5: hex('--scale-5', '#d0142a'), s6: hex('--scale-6', '#ff3b4a'), s7: hex('--scale-7', '#ffb3b8'),
    bone: hex('--cream', '#f7f1f1'), ash: hex('--ink-2', '#c4b6b8'), white: hex('--accent', '#ffffff'),
  };
  const size = new THREE.Vector2(1, 1);

  /* Anatomy, merged into a handful of draw calls. */
  const LOOK = {
    hull: { dark: C.s1, mid: C.s3, rim: C.s5, body: 0.5, edge: 0.75, hatch: 46, order: 0 },
    back: { dark: C.s1, mid: C.s2, rim: C.s4, body: 0.22, edge: 0.3, hatch: 40, order: 1 },
    eye: { dark: C.s2, mid: C.s4, rim: C.s6, body: 0.42, edge: 0.6, hatch: 60, order: 2 },
    inner: { dark: C.s3, mid: C.s5, rim: C.s7, body: 0.5, edge: 0.55, hatch: 70, order: 3 },
    low: { dark: C.s2, mid: C.s4, rim: C.s6, body: 0.42, edge: 0.6, hatch: 50, order: 2 },
  };
  const groups = new Map();
  const into = (key, look, stage, part) => {
    if (!groups.has(key)) groups.set(key, { look, stage, parts: [] });
    groups.get(key).parts.push(part);
  };
  for (const p of anatomy.meshes) {
    if (p.name === 'core' || p.name.startsWith('LA_')) continue;
    if (p.name === 'hull') into('hull', 'hull', -1, p);
    else if (p.stage === 0) into('eye', 'eye', 0, p);
    else if (p.stage === 1) into('mb', 'inner', 1, p);
    else if (p.stage === 2) into('cx', 'inner', 2, p);
    else if (p.stage === 3) into('low', 'low', 3, p);
    else if (!p.name.startsWith('AL_')) into('back', 'back', -1, p);
  }
  for (const g of anatomy.glomeruli) into('back', 'back', -1, partOf('AL_R', new THREE.SphereGeometry(g.r, 8, 6).translate(g.x, g.y, g.z)));
  const sides = lite ? 6 : 10;
  into('low', 'low', 3, tube('neck', [{ x: 0, y: -0.3, z: CORD.z }, { x: 0, y: -0.4, z: CORD.z }, { x: 0, y: CORD.top - 0.06, z: CORD.z }], 0.05, 0.045, sides));
  anatomy.motorTips.forEach((tip, i) => into('low', 'low', 3, tube(`tip${i}`, nerveCurve(tip), 0.022, 0.007, sides)));

  const shells = [];
  for (const { look, stage, parts } of groups.values()) {
    const L = LOOK[look];
    const { geo, ranges } = merge(parts);
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uDark: { value: L.dark }, uMid: { value: L.mid }, uRim: { value: L.rim }, uHot: { value: C.s6 },
        uBody: { value: L.body }, uEdge: { value: L.edge }, uHatch: { value: L.hatch }, uLit: { value: 0 }, uDim: { value: 1 },
      },
      vertexShader: SHELL_VERT, fragmentShader: SHELL_FRAG, side: THREE.DoubleSide, ...OVER,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = L.order;
    mesh.userData = { ranges, stage };
    scene.add(mesh);
    shells.push(mesh);
  }

  const glow = { l0: 0, l1: 0, l2: 0, l3: 0, w0: -1, w1: -1, w2: -1, w3: -1, w4: -1, burst: 0 };
  const fibreMat = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: C.s5 }, uSpark: { value: C.s7 }, uAlpha: { value: 0.3 }, uWave: { value: [-1, -1, -1, -1, -1] } },
    vertexShader: FIBRE_VERT, fragmentShader: FIBRE_FRAG, ...OVER,
  });
  const fibreLines = new THREE.LineSegments(fibreGeometry(anatomy.fibres), fibreMat);
  fibreLines.renderOrder = 4;
  scene.add(fibreLines);

  const MAX_SPARKS = 128;
  const spark = { pos: new Float32Array(MAX_SPARKS * 3), size: new Float32Array(MAX_SPARKS), shape: new Float32Array(MAX_SPARKS), tint: new Float32Array(MAX_SPARKS * 4) };
  const sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(spark.pos, 3));
  sparkGeo.setAttribute('size', new THREE.BufferAttribute(spark.size, 1));
  sparkGeo.setAttribute('shape', new THREE.BufferAttribute(spark.shape, 1));
  sparkGeo.setAttribute('tint', new THREE.BufferAttribute(spark.tint, 4));
  const sparkMat = new THREE.ShaderMaterial({ uniforms: { uDpr: { value: 1 } }, vertexShader: SPARK_VERT, fragmentShader: SPARK_FRAG, ...OVER });
  const sparks = new THREE.Points(sparkGeo, sparkMat);
  sparks.frustumCulled = false;
  sparks.renderOrder = 7;
  scene.add(sparks);

  let orbit = { ...HOME };
  let mode = 'signal';
  let key = '';
  let held = -1;
  let timeline = null;
  let swing = null;
  let idle = [];
  let idleTimer = 0;
  let active = false;
  let raf = 0;
  let w = 0;
  let h = 0;
  let lines = [];
  let rivals = [];
  let nodes = new Map();
  let tags = [];
  let graph = null;
  let winner = null;
  let userHeld = false;
  const v3 = new THREE.Vector3();

  function clear() {
    for (const l of [...lines, ...rivals]) { scene.remove(l.mesh); l.mesh.geometry.dispose(); l.mesh.material.dispose(); }
    lines = [];
    rivals = [];
    nodes = new Map();
    for (const t of tags) t.el.remove();
    tags = [];
    winner = null;
    hover.hidden = true;
  }

  function addLine(points, { color, rest, core = 1.2, chosen = 0, dash = false, from0 = 0, ...more }) {
    const { geo, dist, len } = ribbon(points);
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uSize: { value: size }, uWidth: { value: GLOW }, uCore: { value: core / GLOW },
        uTrail: { value: color }, uHead: { value: C.white }, uDone: { value: C.white },
        uProgress: { value: 0 }, uAlpha: { value: rest }, uLive: { value: 0 }, uChosen: { value: chosen },
        uTail: { value: Math.min(0.7, 0.22 / len) }, uDash: { value: dash ? Math.max(4, Math.round(len / 0.07)) : 0 }, uFrom: { value: from0 },
      },
      vertexShader: LINE_VERT, fragmentShader: LINE_FRAG, side: THREE.DoubleSide, ...OVER,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = dash ? 5 : 6;
    scene.add(mesh);
    return { points, dist, len, mesh, rest, progress: 0, live: 0, alpha: rest, ...more };
  }

  function addNode(id, spot, color, shape = 1) {
    if (!nodes.has(id)) nodes.set(id, { id, ...spot, color, shape, on: 0, pop: 0, move: spot.layer === 4 });
    return nodes.get(id);
  }

  function setSlot(slot, state) {
    slot.state = state;
    slot.el.className = `fb-slot${state ? ` is-${state}` : ''}`;
    slot.lead.setAttribute('class', state ? `is-${state}` : '');
    slot.mark.innerHTML = state === 'up' ? '<b>▲</b>' : state === 'down' ? '<b>▽</b>' : glyph(slot.mv);
  }

  function addTag(html, node, cls = '') {
    const el = document.createElement('span');
    el.className = `fb-tag ${cls}`.trim();
    el.innerHTML = html;
    labels.append(el);
    const tag = { el, node, w: 0, h: 0 };
    tags.push(tag);
    return tag;
  }

  function build(g, chosen, changes, legal) {
    clear();
    graph = g;
    if (mode === 'change') {
      const rows = pickChanges(g, changes, lite ? 8 : 10);
      const spots = layoutChanges(g, rows);
      const net = new Map();
      rows.forEach((r, i) => {
        const up = r.delta > 0;
        const color = up ? C.white : C.ash;
        const a = addNode(r.from, spots.get(r.from), color, up ? 2 : 3);
        const b = addNode(r.to, spots.get(r.to), color, up ? 2 : 3);
        lines.push(addLine(changeCurve(a, b), {
          color, rest: up ? 0.8 + r.rel * 0.2 : 0.75, core: up ? 1.3 + r.rel * 1.1 : 1.1,
          dash: !up, from: a, to: b, order: i, stage: 1,
          label: `${up ? '▲ Stronger' : '▽ Weaker'}: ${nodeName(g.nodes[r.from])} → ${nodeName(g.nodes[r.to])}`,
        }));
        if (b.move) net.set(r.to, (net.get(r.to) || 0) + r.delta);
      });
      const ranked = [...net.entries()].sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
      slots.forEach((slot, i) => setSlot(slot, net.has(40 + i) ? '' : 'idle'));
      for (const [id, d] of ranked.slice(0, lite ? 2 : 3)) {
        const node = nodes.get(id);
        if (!node) continue;
        const up = d > 0;
        node.shape = up ? 2 : 3;
        node.color = up ? C.white : C.ash;
        setSlot(slots[id - 40], up ? 'up' : 'down');
      }
      if (!net.size) {
        for (const up of [true, false]) {
          const l = lines.find((x, i) => (rows[i].delta > 0) === up);
          if (l) addTag(`<b>${up ? '▲' : '▽'}</b><span>${up ? 'Stronger' : 'Weaker'}</span>`, l.to, up ? 'is-up' : 'is-down');
        }
      }
      return;
    }
    const picked = pickRoutes(g, chosen);
    const spots = layoutRoutes(g, picked);
    for (const l of picked.lines) {
      const a = addNode(l.from, spots.get(l.from), C.s7);
      const b = addNode(l.to, spots.get(l.to), C.s7);
      lines.push(addLine(hopCurve(a, b), {
        color: C.s7, rest: 0.6 + l.strength * 0.35, core: 1 + l.strength * 0.6,
        chosen: b.move ? 1 : 0, from: a, to: b, order: l.route, stage: l.stage,
        label: `${nodeName(g.nodes[l.from])} → ${nodeName(g.nodes[l.to])}`,
      }));
    }
    const perSide = { '-1': 0, 1: 0 };
    for (const id of picked.inputs) {
      const node = nodes.get(id);
      if (!node || perSide[node.side] >= 1) continue;
      perSide[node.side]++;
      addTag(`<span>${SENSES[g.nodes[id].y] || g.nodes[id].label}</span>`, node, 'is-input');
    }
    MOVES.forEach((mv, i) => {
      const id = 40 + i;
      const open = !legal?.length || legal.includes(mv);
      if (id === picked.motor) {
        winner = nodes.get(id);
        setSlot(slots[i], 'chosen');
        return;
      }
      setSlot(slots[i], picked.motor < 0 ? 'idle' : open ? '' : 'off');
      const fake = { p: anatomy.motorTips[i], on: 1, pop: 0, move: true, layer: 4 };
      if (!open || picked.motor < 0) return;
      const alt = pickRoutes(g, id);
      const last = alt.lines.find((l) => l.to === id);
      if (!last) return;
      const altSpots = layoutRoutes(g, alt);
      rivals.push(addLine(hopCurve(altSpots.get(last.from), altSpots.get(id)), { color: C.ash, rest: 0.55, core: 1, dash: true, from0: 0.35, tag: { node: fake, el: slots[i].el } }));
    });
  }

  const screen = (p) => {
    v3.set(p.x, p.y, p.z).project(camera);
    return { x: (v3.x * 0.5 + 0.5) * w, y: (0.5 - v3.y * 0.5) * h };
  };

  /** The winner lights up when its signal arrives. Before that it waits like the others. */
  function showWinner(on) {
    for (const slot of slots) {
      if (slot.state !== 'chosen') continue;
      slot.el.classList.toggle('is-chosen', on);
      slot.lead.setAttribute('class', on ? 'is-chosen' : '');
    }
  }

  function measureSlots() {
    const box = labels.getBoundingClientRect();
    for (const slot of slots) {
      const r = slot.el.getBoundingClientRect();
      slot.x = r.left - box.left + r.width / 2;
      slot.y = r.top - box.top;
    }
  }

  function measure() {
    for (const t of tags) t.w = 0;
    leads.setAttribute('viewBox', `0 0 ${w} ${h}`);
    measureSlots();
  }

  function placeTags() {
    const mid = screen({ x: 0, y: 0, z: 0 }).x;
    const edge = 6;
    const placed = [];
    for (const t of tags) {
      if (!t.w) { t.w = t.el.offsetWidth; t.h = t.el.offsetHeight; }
      t.s = screen(t.node.p);
      const out = t.s.x < mid ? -1 : 1;
      let x = out < 0 ? t.s.x - t.w - 12 : t.s.x + 12;
      let y = t.s.y - t.h / 2;
      if (x < edge || x + t.w > w - edge) {
        x = out < 0 ? edge : w - edge - t.w;
        y = screen({ x: t.node.p.x, y: 0.3, z: 0 }).y - t.h - 6;
      }
      y = Math.max(edge, y);
      for (const o of placed) {
        if (x < o.x + o.w + 8 && o.x < x + t.w + 8 && Math.abs(y - o.y) < t.h + 8) y = y >= o.y ? o.y + t.h + 8 : o.y - t.h - 8;
      }
      placed.push({ x, y, w: t.w });
      t.el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    }
    measureSlots();
    slots.forEach((slot, i) => {
      const s = screen(anatomy.motorTips[i]);
      if (!(slot.y > 8) || !Number.isFinite(s.y)) {
        slot.lead.setAttribute('d', '');
        return;
      }
      const y0 = Math.min(s.y + 8, slot.y - 6);
      const bend = Math.max(y0 + 4, slot.y - 10);
      slot.lead.setAttribute('d', `M${s.x.toFixed(1)},${y0.toFixed(1)}L${slot.x.toFixed(1)},${bend.toFixed(1)}V${(slot.y + 2).toFixed(1)}`);
    });
  }

  function render() {
    raf = 0;
    if (!active || !w) return;
    let n = 0;
    const put = (p, px, c, a, shape = 0) => {
      if (n >= MAX_SPARKS || a <= 0.01) return;
      spark.pos.set([p.x, p.y, p.z], n * 3);
      spark.size[n] = px;
      spark.shape[n] = shape;
      spark.tint.set([c.x, c.y, c.z, Math.min(1, a)], n * 4);
      n++;
    };
    for (const s of shells) if (s.userData.stage >= 0) s.material.uniforms.uLit.value = glow[`l${s.userData.stage}`];
    for (let i = 0; i < 5; i++) fibreMat.uniforms.uWave.value[i] = glow[`w${i}`];
    const k = w < 500 ? 0.8 : 1;
    for (const l of [...rivals, ...lines]) {
      const u = l.mesh.material.uniforms;
      u.uProgress.value = l.progress;
      u.uAlpha.value = l.alpha;
      u.uLive.value = l.live;
      l.mesh.visible = l.progress > 0 && l.alpha > 0.01;
      if (l.live > 0.01 && l.progress > 0) put(pointAt(l, l.progress), 34 * k, C.white, l.live);
    }
    for (const node of nodes.values()) {
      if (mode === 'change') { put(node.p, (node.move ? 24 : 17) * k + node.pop * 10, node.color, node.on, node.shape); continue; }
      if (node.move) {
        if (glow.burst > 0.01) put(node.p, (50 + (1 - glow.burst) * 110) * k, C.s6, glow.burst, 4);
        put(node.p, (34 + node.pop * 50) * k, C.white, node.on);
        put(node.p, 20 * k, C.white, node.on, 1);
        continue;
      }
      if (node.pop > 0.01) put(node.p, (20 + node.pop * 26) * k, C.s6, node.pop);
      put(node.p, (node.layer === 0 ? 16 : 12) * k, node.color, node.on, 1);
    }
    slots.forEach((slot, i) => {
      const node = nodes.get(40 + i);
      if (node && node.on > 0.5) return;
      const trying = slot.el.classList.contains('is-trying');
      put(anatomy.motorTips[i], (trying ? 14 : 10) * k, C.ash, trying ? 1 : slot.state === 'off' ? 0.3 : 0.6, 1);
    });
    for (const name of ['position', 'size', 'shape', 'tint']) sparkGeo.attributes[name].needsUpdate = true;
    sparkGeo.setDrawRange(0, n);
    renderer.render(scene, camera);
    placeTags();
  }
  const draw = () => { if (active && !raf && !document.hidden) raf = requestAnimationFrame(render); };

  function stop() {
    if (timeline) { timeline.cancel(); timeline = null; }
    idle.forEach((a) => a.cancel());
    idle = [];
    clearTimeout(idleTimer);
    idleTimer = 0;
  }

  function settle(stage) {
    stop();
    held = stage;
    for (let i = 0; i < 4; i++) glow[`l${i}`] = stage === i ? 0.9 : 0;
    for (let i = 0; i < 5; i++) glow[`w${i}`] = -1;
    glow.burst = 0;
    for (const node of nodes.values()) { node.on = 0; node.pop = 0; }
    for (const l of rivals) { l.progress = 0; l.live = 0; l.alpha = 0; if (l.tag?.node) l.tag.node.pop = 0; l.tag?.el?.classList.remove('is-trying'); }
    for (const l of lines) {
      const shown = stage < 0 || mode === 'change' || l.stage <= stage;
      l.progress = shown ? 1 : 0;
      l.live = 0;
      l.alpha = stage > 0 && shown ? (l.stage === stage ? 1 : 0.25) : l.rest;
      if (shown) { l.from.on = 1; l.to.on = 1; }
      if (l.from.layer === 0) l.from.on = 1;
    }
    showWinner(stage < 0 || stage >= 4);
    draw();
  }

  /** A few last pulses, then nothing moves and nothing is drawn. */
  function afterglow(left = 3) {
    if (left <= 0 || !lines.length || mode !== 'signal') return;
    idleTimer = setTimeout(() => {
      if (!active) return;
      const l = lines[Math.floor(Math.random() * lines.length)];
      const pulse = { t: 0 };
      idle = [animate(pulse, {
        t: 1, duration: 900, ease: 'inOutSine',
        onUpdate: () => { l.progress = Math.max(0.001, pulse.t); l.live = Math.sin(pulse.t * Math.PI) * 0.8; draw(); },
        onComplete: () => { l.progress = 1; l.live = 0; idle = []; draw(); afterglow(left - 1); },
      })];
    }, 700);
  }

  const still = () => { swing?.cancel(); swing = null; };

  function play() {
    settle(-1);
    if (!lines.length || reducedMotion()) { if (mode === 'signal') onStep(-1, false); return; }
    for (const node of nodes.values()) node.on = 0;
    for (const l of lines) { l.progress = 0; l.alpha = 1; }
    showWinner(false);
    const tl = createTimeline({
      onUpdate: draw,
      onComplete: () => {
        timeline = null;
        settle(-1);
        if (mode === 'signal') onStep(-1, false);
        afterglow();
      },
    });
    timeline = tl;
    const lit = new Set();
    const light = (node, at) => {
      if (lit.has(node)) return;
      lit.add(node);
      tl.add(node, { on: [0, 1], duration: 220, ease: 'outQuad' }, at);
      tl.add(node, { pop: [{ from: 0, to: 1, duration: 120, ease: 'outQuad' }, { to: 0, duration: node.move ? 800 : 480, ease: 'outCubic' }] }, at);
    };
    const run = (group, at, ms, spread) => {
      const gap = stagger(group.length > 1 ? spread / (group.length - 1) : 0);
      group.forEach((l, i) => {
        const start = at + gap(l, i, group);
        light(l.from, Math.max(0, start - 100));
        tl.add(l, { progress: [0, 1], duration: ms, ease: 'inOutSine' }, start);
        tl.add(l, { live: [{ from: 0, to: 1, duration: 100 }, { to: 1, duration: ms - 180 }, { to: 0, duration: 240 }], ease: 'linear' }, start);
        tl.add(l, { alpha: [1, l.rest], duration: 700, ease: 'outQuad' }, start + ms);
        light(l.to, start + ms - 80);
      });
    };
    if (mode === 'change') run(lines, 0, 800, 700);
    else {
      for (let s = 0; s < 5; s++) {
        const at = s === 0 ? 0 : LEAD_MS + (s - 1) * STAGE_MS;
        const arrive = s === 0 ? 0 : at + HOP_MS * 0.7;
        if (s < 4) tl.add(glow, { [`l${s}`]: [{ from: 0, to: 1, duration: 260 }, { to: 0, duration: 900 }], ease: 'outQuad' }, arrive);
        tl.add(glow, { [`w${s}`]: [0, 1.2], duration: 1300, ease: 'linear' }, arrive);
        if (!s) continue;
        tl.call(() => onStep(s, true), arrive);
        const group = lines.filter((l) => l.stage === s).sort((a, b) => a.order - b.order);
        if (s < 4) { run(group, at, HOP_MS, SPREAD_MS); continue; }
        // The other candidates glow together and fade before the winner fires.
        rivals.forEach((l) => {
          const t0 = at;
          tl.call(() => l.tag.el.classList.add('is-trying'), t0 + 200);
          tl.call(() => l.tag.el.classList.remove('is-trying'), t0 + 700);
          tl.add(l, { progress: [0.35, 1], duration: 380, ease: 'outQuad' }, t0);
          tl.add(l, { alpha: [{ from: 0, to: 0.8, duration: 200 }, { to: 0.8, duration: 250 }, { to: 0, duration: 350 }], ease: 'inOutSine' }, t0);
        });
        const go = at + (rivals.length ? 620 : 0);
        tl.call(() => showWinner(true), go + HOP_MS + 120);
        run(group, go, HOP_MS + 200, SPREAD_MS * 0.6);
        tl.add(glow, { burst: [{ from: 0, to: 1, duration: 40 }, { to: 0, duration: 700 }], ease: 'outCubic' }, go + HOP_MS + 120);
      }
      [...nodes.values()].filter((n) => n.layer === 0).forEach((n, i) => light(n, i * 50));
      onStep(0, true);
    }
    draw();
  }

  function place() {
    if (!w) return;
    const tanV = Math.tan((30 * Math.PI) / 360);
    // Leave a strip under the outputs for their labels.
    const room = (w < 560 ? 88 : 44) / h;
    const halfH = (w < 500 ? 0.9 : 0.92) / Math.max(0.6, 1 - room);
    const halfW = w < 500 ? 0.84 : 1.0;
    const fit = Math.max(halfH / tanV, halfW / (tanV * Math.max(0.5, camera.aspect)));
    const r = fit * orbit.zoom;
    const sp = Math.sin(orbit.polar);
    const tx = Math.cos(orbit.azimuth) * orbit.panX;
    const tz = -Math.sin(orbit.azimuth) * orbit.panX;
    const ty = CENTER_Y - fit * tanV * room + orbit.panY;
    camera.position.set(tx + r * sp * Math.sin(orbit.azimuth), ty + r * Math.cos(orbit.polar), tz + r * sp * Math.cos(orbit.azimuth));
    camera.lookAt(tx, ty, tz);
    camera.updateMatrixWorld();
    draw();
  }
  const grab = () => { userHeld = true; still(); };
  const zoom = (f) => { grab(); orbit.zoom = Math.max(0.35, Math.min(1.8, orbit.zoom * f)); place(); };
  const turn = (dx, dy) => {
    grab();
    orbit.azimuth -= dx;
    orbit.polar = Math.max(0.2, Math.min(Math.PI - 0.2, orbit.polar - dy));
    place();
  };
  const reset = () => {
    userHeld = false;
    still();
    if (reducedMotion()) { orbit = { ...HOME }; place(); return; }
    swing = animate(orbit, { ...HOME, duration: 450, ease: 'outCubic', onUpdate: place });
  };

  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  function identify(clientX, clientY) {
    if (!w) return;
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    let best = '';
    let bestD = 14;
    for (const l of lines) {
      if (l.progress <= 0) continue;
      for (let t = 0; t <= 1; t += 0.05) {
        const s = screen(pointAt(l, t));
        const d = Math.hypot(s.x - x, s.y - y);
        if (d < bestD) { bestD = d; best = l.label; }
      }
    }
    if (mode === 'signal') {
      for (const node of nodes.values()) {
        const s = screen(node.p);
        const d = Math.hypot(s.x - x, s.y - y);
        if (node.on > 0 && d < 12) best = nodeName(graph.nodes[node.id]);
      }
    }
    if (!best) {
      ndc.set((x / w) * 2 - 1, -(y / h) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      const hits = ray.intersectObjects(shells, false);
      const nameOf = (hit) => hit.object.userData.ranges.find((r) => hit.faceIndex < r.end)?.name;
      const names = hits.map(nameOf);
      const name = names.find((n) => n !== 'hull') || names[0];
      if (name) best = name.startsWith('tip') ? `${MOVE[MOVES[name.slice(3)]]} output` : NEUROPIL_NAMES[name] || '';
    }
    hover.hidden = !best;
    if (hover.textContent !== best) hover.textContent = best;
  }

  function resize() {
    const nw = host.clientWidth;
    const nh = host.clientHeight;
    if (nw < 2 || nh < 2 || (nw === w && nh === h)) return;
    w = nw; h = nh;
    const slow = document.documentElement.classList.contains('is-slow');
    const dpr = slow ? 1 : Math.min(window.devicePixelRatio || 1, lite ? 1.5 : 2);
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    size.set(w, h);
    sparkMat.uniforms.uDpr.value = dpr;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    measure();
    place();
  }
  const watch = new ResizeObserver(resize);
  watch.observe(host);
  document.fonts?.ready.then(() => { if (w) measure(); draw(); });

  const pointers = new Map();
  let pinch = 0;
  let lastLook = 0;
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('dblclick', () => zoom(0.7));
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, pan: e.button === 2 || e.shiftKey });
    pinch = 0;
    identify(e.clientX, e.clientY);
  });
  canvas.addEventListener('pointermove', (e) => {
    const p = pointers.get(e.pointerId);
    if (!p) {
      if (e.timeStamp - lastLook > 70) { lastLook = e.timeStamp; identify(e.clientX, e.clientY); }
      return;
    }
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    if (!dx && !dy) return;
    p.x = e.clientX; p.y = e.clientY;
    hover.hidden = true;
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch && d) zoom(pinch / d);
      pinch = d;
    } else if (p.pan) {
      grab();
      const k = (orbit.zoom * 1.8) / Math.max(200, h);
      orbit.panX = Math.max(-1, Math.min(1, orbit.panX - dx * k));
      orbit.panY = Math.max(-0.7, Math.min(0.7, orbit.panY + dy * k));
      place();
    } else turn(dx * 0.008, e.pointerType === 'touch' ? 0 : dy * 0.006);
  });
  const drop = (e) => { pointers.delete(e.pointerId); pinch = 0; };
  canvas.addEventListener('pointerup', drop);
  canvas.addEventListener('pointercancel', drop);
  canvas.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') hover.hidden = true; });
  canvas.addEventListener('wheel', (e) => {
    if (window.innerWidth <= 900 && !e.ctrlKey) return;
    e.preventDefault();
    zoom(Math.exp(e.deltaY * 0.0015));
  }, { passive: false });
  canvas.addEventListener('keydown', (e) => {
    const keys = {
      ArrowLeft: () => turn(-0.15, 0), ArrowRight: () => turn(0.15, 0),
      ArrowUp: () => turn(0, -0.12), ArrowDown: () => turn(0, 0.12),
      '+': () => zoom(0.8), '=': () => zoom(0.8), '-': () => zoom(1.25), 0: reset,
    };
    if (keys[e.key]) { e.preventDefault(); keys[e.key](); }
  });

  const onHide = () => {
    if (document.hidden) { cancelAnimationFrame(raf); raf = 0; if (timeline) { settle(-1); if (mode === 'signal') onStep(-1, false); } else stop(); } else draw();
  };
  document.addEventListener('visibilitychange', onHide);

  return {
    zoom,
    reset,
    compile: () => renderer.compileAsync(scene, camera).catch(() => {}),
    setActive(on) {
      active = on;
      if (on) { resize(); draw(); return; }
      if (timeline) { settle(-1); if (mode === 'signal') onStep(-1, false); }
      if (swing && !userHeld) { orbit = { ...HOME }; place(); }
      still();
      stop();
      cancelAnimationFrame(raf);
      raf = 0;
    },
    set({ g, chosen, mood, changes, view, legal }) {
      fibreMat.uniforms.uAlpha.value = (view === 'change' ? 0.2 : 0.26) + 0.1 * (mood?.[0] ?? 0.5);
      for (const s of shells) s.material.uniforms.uDim.value = view === 'change' ? 0.75 : 1;
      const next = keyOf(g, chosen, view, changes, legal);
      if (next === key) { draw(); return; }
      const wasPlaying = Boolean(timeline) && mode === 'signal' && key.split('|')[1] === String(chosen);
      const switched = view !== mode;
      key = next;
      mode = view;
      stop();
      build(g, chosen, changes, legal);
      if (mode === 'change' && active) play();
      else if (wasPlaying && !switched) play();
      else settle(switched ? -1 : held);
    },
    play,
    hold(i) {
      if (mode === 'change') { if (!timeline) settle(-1); onStep(i, false); return; }
      settle(i);
      onStep(i, false);
    },
    dispose() {
      active = false;
      stop();
      still();
      cancelAnimationFrame(raf);
      watch.disconnect();
      document.removeEventListener('visibilitychange', onHide);
      clear();
      scene.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
      labels.remove();
      hover.remove();
    },
  };
}
