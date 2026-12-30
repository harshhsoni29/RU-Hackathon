/**
 * Every card on the table in one instanced draw call, plus one for their
 * contact shadows. Faces live in a small atlas refilled each hand.
 */

import * as THREE from 'three';
import { TABLE } from '../../stage.js';
import { ART_H, ART_W, drawBack, drawFace } from './cardart.js';
import { FINISH, OUT } from './glsl.js';

const COLS = 6;
const ROWS = 4;
const PAD = 6;
const MAX = 24;
const THICK = 0.018;

function cardGeometry() {
  // Unit card in XY, face toward +Z. aSide: 0 face, 1 back, 2 edge.
  const r = 0.08, hw = 0.5, hh = 0.7, ring = [];
  const corners = [[hw - r, hh - r, 0], [-hw + r, hh - r, 1], [-hw + r, -hh + r, 2], [hw - r, -hh + r, 3]];
  for (const [cx, cy, q] of corners) {
    for (let i = 0; i <= 4; i++) {
      const a = (q + i / 4) * Math.PI / 2;
      ring.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
    }
  }
  const pos = [], uv = [], side = [], idx = [];
  const vert = (x, y, z, u, v, s) => { pos.push(x, y, z); uv.push(u, v); side.push(s); return pos.length / 3 - 1; };
  const n = ring.length;
  for (const s of [0, 1]) {
    const z = s ? -THICK / 2 : THICK / 2;
    const c = vert(0, 0, z, 0.5, 0.5, s);
    for (const [x, y] of ring) vert(x, y, z, s ? 0.5 - x : x + 0.5, y / 1.4 + 0.5, s);
    for (let i = 0; i < n; i++) {
      const a = c + 1 + i, b = c + 1 + ((i + 1) % n);
      if (s) idx.push(c, b, a); else idx.push(c, a, b);
    }
  }
  for (let i = 0; i < n; i++) {
    const [x0, y0] = ring[i], [x1, y1] = ring[(i + 1) % n];
    const a = vert(x0, y0, THICK / 2, 0, 0, 2), b = vert(x0, y0, -THICK / 2, 0, 1, 2);
    const c = vert(x1, y1, THICK / 2, 1, 0, 2), d = vert(x1, y1, -THICK / 2, 1, 1, 2);
    idx.push(a, b, c, c, b, d);
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aSide', new THREE.Float32BufferAttribute(side, 1));
  g.setIndex(idx);
  return g;
}

const cellW = ART_W + PAD * 2, cellH = ART_H + PAD * 2;

function createAtlas() {
  const c = document.createElement('canvas');
  c.width = cellW * COLS;
  c.height = cellH * ROWS;
  const g = c.getContext('2d');
  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 8;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  const slots = new Map();
  const paint = (i, draw) => {
    const x = (i % COLS) * cellW, y = Math.floor(i / COLS) * cellH;
    g.fillStyle = '#f4ecea';
    g.fillRect(x, y, cellW, cellH);
    g.save();
    g.beginPath(); g.rect(x + PAD, y + PAD, ART_W, ART_H); g.clip();
    g.translate(x + PAD, y + PAD);
    draw(g);
    g.restore();
    tex.needsUpdate = true;
  };
  paint(0, drawBack);
  return {
    tex,
    slot(rank, suit) {
      const key = rank + suit;
      if (slots.has(key)) return slots.get(key);
      const i = slots.size + 1;
      if (i >= COLS * ROWS) return 0;
      slots.set(key, i);
      paint(i, (g2) => drawFace(g2, rank, suit));
      return i;
    },
    clear() { slots.clear(); },
  };
}

const CARD_VERT = /* glsl */`
attribute float aSide;
attribute mat4 aMatrix;
attribute vec2 aInfo; // slot, shade
varying vec2 vUv;
varying float vSide;
varying vec2 vInfo;
void main() {
  vUv = uv; vSide = aSide; vInfo = aInfo;
  gl_Position = projectionMatrix * viewMatrix * aMatrix * vec4(position, 1.0);
}`;

const CARD_FRAG = /* glsl */`
uniform sampler2D uAtlas;
varying vec2 vUv;
varying float vSide;
varying vec2 vInfo;
${OUT}
void main() {
  vec3 c;
  if (vSide > 1.5) {
    c = vec3(0.78, 0.72, 0.72) * (0.9 + 0.1 * step(0.5, fract(vUv.y * 6.0)));
  } else {
    float slot = vSide > 0.5 ? 0.0 : floor(vInfo.x + 0.5);
    vec2 cell = vec2(mod(slot, ${COLS}.0), floor(slot / ${COLS}.0));
    vec2 size = vec2(${cellW}.0, ${cellH}.0);
    vec2 px = cell * size + ${PAD}.0 + vec2(vUv.x, 1.0 - vUv.y) * vec2(${ART_W}.0, ${ART_H}.0);
    vec2 st = px / (size * vec2(${COLS}.0, ${ROWS}.0));
    c = texture2D(uAtlas, vec2(st.x, 1.0 - st.y), -0.4).rgb;
  }
  c *= vInfo.y;
  gl_FragColor = vec4(toScene(c), 1.0);
  ${FINISH}
}`;

const SHADOW_VERT = /* glsl */`
attribute mat4 aMatrix;
attribute float aAlpha;
varying vec2 vUv;
varying float vA;
void main() {
  vUv = uv * 2.0 - 1.0; vA = aAlpha;
  gl_Position = projectionMatrix * viewMatrix * aMatrix * vec4(position, 1.0);
}`;
const SHADOW_FRAG = /* glsl */`
varying vec2 vUv;
varying float vA;
void main() {
  vec2 q = abs(vUv) - vec2(0.55);
  float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
  gl_FragColor = vec4(0.0, 0.0, 0.0, (1.0 - smoothstep(0.0, 0.45, d)) * vA);
}`;

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);

/** Orientation for a pose. flip 0 = face up, PI = face down. */
export function poseQuat(out, yaw, tilt, fan, flip) {
  out.setFromAxisAngle(Y, yaw);
  out.multiply(_q2.setFromAxisAngle(X, -Math.PI / 2 + tilt));
  out.multiply(_q2.setFromAxisAngle(Z, fan));
  return out.multiply(_q2.setFromAxisAngle(Y, flip));
}

function instanced(base, attrs) {
  const g = base;
  for (const [name, size] of attrs) {
    const a = new THREE.InstancedBufferAttribute(new Float32Array(MAX * size), size);
    a.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute(name, a);
  }
  g.instanceCount = 0;
  return g;
}

export function createCardBatch() {
  const atlas = createAtlas();
  const geo = instanced(cardGeometry(), [['aMatrix', 16], ['aInfo', 2]]);
  const mat = new THREE.ShaderMaterial({ vertexShader: CARD_VERT, fragmentShader: CARD_FRAG, uniforms: { uAtlas: { value: atlas.tex } } });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.name = 'cards';

  const plane = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const sgeo = new THREE.InstancedBufferGeometry();
  sgeo.index = plane.index;
  sgeo.setAttribute('position', plane.attributes.position);
  sgeo.setAttribute('uv', plane.attributes.uv);
  instanced(sgeo, [['aMatrix', 16], ['aAlpha', 1]]);
  const smat = new THREE.ShaderMaterial({ vertexShader: SHADOW_VERT, fragmentShader: SHADOW_FRAG, transparent: true, depthWrite: false });
  const shadows = new THREE.Mesh(sgeo, smat);
  shadows.frustumCulled = false;
  shadows.renderOrder = 1;

  const group = new THREE.Group();
  group.add(shadows, mesh);

  /** cards: [{ x, y, z, w, thick, quat, slot, shade, yaw, tilt, visible }] */
  function write(cards) {
    const M = geo.attributes.aMatrix, I = geo.attributes.aInfo;
    const SM = sgeo.attributes.aMatrix, SA = sgeo.attributes.aAlpha;
    let n = 0;
    for (const c of cards) {
      if (!c.visible || n >= MAX) continue;
      _m.compose(_p.set(c.x, c.y, c.z), c.quat, _s.set(c.w, c.w, c.thick ? c.thick / THICK : c.w));
      _m.toArray(M.array, n * 16);
      I.array[n * 2] = c.slot;
      I.array[n * 2 + 1] = c.shade;
      const lift = Math.max(0, c.y - TABLE.top - c.w * 0.7 * Math.sin(c.tilt));
      const spread = 1.35 + lift * 0.5;
      _q.setFromAxisAngle(Y, c.yaw);
      _m.compose(_p.set(c.x + 0.03, TABLE.top + 0.004, c.z + 0.03), _q, _s.set(c.w * spread, 1, c.w * 1.4 * Math.max(0.5, Math.cos(c.tilt)) * spread));
      _m.toArray(SM.array, n * 16);
      SA.array[n] = 0.55 * Math.max(0, 1 - lift * 1.2);
      n++;
    }
    geo.instanceCount = sgeo.instanceCount = n;
    M.needsUpdate = I.needsUpdate = SM.needsUpdate = SA.needsUpdate = true;
  }

  return {
    group, write,
    slot: atlas.slot,
    clearAtlas: atlas.clear,
    dispose() { geo.dispose(); sgeo.dispose(); mat.dispose(); smat.dispose(); atlas.tex.dispose(); group.removeFromParent(); },
  };
}
