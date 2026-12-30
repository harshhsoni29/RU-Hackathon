/** All chips in one instanced draw call: a bevelled disc with painted edge spots. */

import * as THREE from 'three';
import { CHIP_H, CHIP_R } from './chip-plan.js';
import { FINISH, OUT } from './glsl.js';

const CAP = 640;
// body, spots — 5, 25, 100, 500
const COLORS = [
  [0xf2efe6, 0xc8282e],
  [0xc8282e, 0xf2efe6],
  [0x2a5caa, 0xf2efe6],
  [0x222226, 0xf2efe6],
];
const vec = (h) => `vec3(${[(h >> 16) & 255, (h >> 8) & 255, h & 255].map((v) => (v / 255).toFixed(3)).join(',')})`;

function geometry() {
  const r = CHIP_R, h = CHIP_H / 2, b = CHIP_H * 0.22;
  const prof = [[r - b, -h], [r, -h + b], [r, h - b], [r - b, h], [0, h]];
  const seg = 24, pos = [], nor = [], idx = [];
  for (let k = 0; k < prof.length - 1; k++) {
    const [r0, y0] = prof[k], [r1, y1] = prof[k + 1];
    const l = Math.hypot(r1 - r0, y1 - y0);
    const nr = (y1 - y0) / l, ny = -(r1 - r0) / l;
    const base = pos.length / 3;
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      pos.push(c * r0, y0, s * r0, c * r1, y1, s * r1);
      nor.push(c * nr, ny, s * nr, c * nr, ny, s * nr);
      if (i < seg) { const q = base + i * 2; idx.push(q, q + 1, q + 2, q + 2, q + 1, q + 3); }
    }
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

const VERT = /* glsl */`
attribute vec4 aPos;  // xyz, spin
attribute vec2 aInfo; // denom, tilt
varying vec3 vP;
varying vec3 vN;
varying vec3 vW;
varying float vD;
void main() {
  float c = cos(aPos.w), s = sin(aPos.w);
  mat3 R = mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c);
  float ct = cos(aInfo.y), st = sin(aInfo.y);
  R = R * mat3(1.0, 0.0, 0.0, 0.0, ct, st, 0.0, -st, ct);
  vP = position; vD = aInfo.x;
  vN = R * normal;
  vW = aPos.xyz + R * position;
  gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}`;

const FRAG = /* glsl */`
varying vec3 vP;
varying vec3 vN;
varying vec3 vW;
varying float vD;
${OUT}
void main() {
  int d = int(vD + 0.5);
  vec3 body = ${vec(COLORS[0][0])}, spot = ${vec(COLORS[0][1])};
  ${COLORS.slice(1).map(([a, b], i) => `if (d == ${i + 1}) { body = ${vec(a)}; spot = ${vec(b)}; }`).join('\n  ')}
  float r = length(vP.xz) / ${CHIP_R.toFixed(4)};
  float a = atan(vP.z, vP.x) / 6.2831853;
  float seg = abs(fract(a * 6.0) - 0.5);
  float spots = (1.0 - smoothstep(0.16, 0.2, seg)) * step(0.74, r);
  vec3 c = mix(body, spot, spots);
  float ring = 1.0 - smoothstep(0.03, 0.07, abs(r - 0.58));
  c = mix(c, spot, ring * 0.9);
  c = mix(c, spot, (1.0 - smoothstep(0.2, 0.26, (abs(vP.x) + abs(vP.z)) / ${CHIP_R.toFixed(4)})) * 0.8);
  vec3 n = normalize(vN);
  vec3 L = normalize(vec3(-0.4, 1.0, 0.5));
  float l = 0.5 + 0.55 * max(dot(n, L), 0.0);
  // Darken the lower lip so each chip in a stack separates.
  float lip = smoothstep(${(-CHIP_H / 2).toFixed(4)}, ${(-CHIP_H * 0.2).toFixed(4)}, vP.y);
  c *= l * mix(0.45, 1.0, lip);
  vec3 V = normalize(cameraPosition - vW);
  c += vec3(0.25, 0.2, 0.2) * pow(max(dot(reflect(-L, n), V), 0.0), 24.0);
  gl_FragColor = vec4(toScene(c), 1.0);
  ${FINISH}
}`;

export function createChipMesh() {
  const g = geometry();
  const P = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 4), 4).setUsage(THREE.DynamicDrawUsage);
  const I = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 2), 2).setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('aPos', P);
  g.setAttribute('aInfo', I);
  g.instanceCount = 0;
  const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG });
  const mesh = new THREE.Mesh(g, mat);
  mesh.frustumCulled = false;
  mesh.name = 'chips';
  let n = 0;
  return {
    mesh,
    begin() { n = 0; },
    put(x, y, z, spin, denom, tilt = 0) {
      if (n >= CAP) return;
      const p = P.array, i = n * 4;
      p[i] = x; p[i + 1] = y; p[i + 2] = z; p[i + 3] = spin;
      I.array[n * 2] = denom; I.array[n * 2 + 1] = tilt;
      n++;
    },
    end() {
      g.instanceCount = n;
      P.clearUpdateRanges(); I.clearUpdateRanges();
      P.addUpdateRange(0, n * 4); I.addUpdateRange(0, n * 2);
      P.needsUpdate = I.needsUpdate = true;
    },
    dispose() { g.dispose(); mat.dispose(); mesh.removeFromParent(); },
  };
}
