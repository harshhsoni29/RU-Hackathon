/** Canvas textures for the table: felt, lacquered wood, and the padded rail. No external images. */

import * as THREE from 'three';
import { suitPath } from './props/cardart.js';

const TAU = Math.PI * 2;

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function tex(c, { repeat = false, rx = 1, ry = 1 } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.repeat.set(rx, ry);
  t.needsUpdate = true;
  return t;
}

function seeded(seed) {
  let s = seed;
  return () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
}

/** Green cloth, lighter in the middle, with a darker border band and a ring of faint suits. */
export function feltTexture() {
  const S = 1024;
  const c = canvas(S, S);
  const g = c.getContext('2d');
  const rnd = seeded(5);
  const grd = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    const e = t * t * (3 - 2 * t);
    const mix = (a, b) => Math.round(a + (b - a) * e);
    grd.addColorStop(t, `rgb(${mix(30, 14)},${mix(128, 88)},${mix(74, 52)})`);
  }
  g.fillStyle = grd;
  g.fillRect(0, 0, S, S);
  for (let i = 0; i < 14000; i++) {
    g.fillStyle = rnd() > 0.5 ? 'rgba(255,255,240,0.035)' : 'rgba(0,20,10,0.07)';
    g.fillRect(rnd() * S, rnd() * S, 2, 2);
  }
  g.translate(S / 2, S / 2);
  g.beginPath();
  g.arc(0, 0, S * 0.475, 0, TAU);
  g.lineWidth = S * 0.06;
  g.strokeStyle = 'rgba(4,40,24,0.35)';
  g.stroke();
  g.beginPath();
  g.arc(0, 0, S * 0.445, 0, TAU);
  g.lineWidth = 3;
  g.strokeStyle = 'rgba(240,236,220,0.16)';
  g.stroke();
  g.fillStyle = 'rgba(240,236,220,0.1)';
  const suits = ['s', 'h', 'c', 'd'];
  for (let i = 0; i < 40; i++) {
    g.save();
    g.rotate((i / 40) * TAU);
    g.translate(0, -S * 0.462);
    g.scale(0.2, 0.2);
    suitPath(g, suits[i % 4]);
    g.fill();
    g.restore();
  }
  return tex(c);
}

/** Dark red-brown lacquer with long grain. */
export function woodTexture() {
  const w = 512;
  const h = 256;
  const c = canvas(w, h);
  const g = c.getContext('2d');
  const rnd = seeded(3);
  g.fillStyle = '#5a2420';
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 50; i++) {
    const y = rnd() * h;
    const a = 2 + rnd() * 5;
    g.strokeStyle = rnd() > 0.3 ? `rgba(24,8,8,${0.12 + rnd() * 0.2})` : `rgba(210,120,100,${0.06 + rnd() * 0.08})`;
    g.lineWidth = 1 + rnd() * 3;
    for (const o of [-h, 0, h]) {
      g.beginPath();
      for (let x = 0; x <= w; x += 32) g.lineTo(x, y + o + Math.sin((x / w) * TAU * 2 + i) * a);
      g.stroke();
    }
  }
  return tex(c, { repeat: true, rx: 4, ry: 1 });
}

/** Black leather for the rail, with stitched seams. */
export function leatherTexture() {
  const c = canvas(128, 128);
  const g = c.getContext('2d');
  const rnd = seeded(9);
  g.fillStyle = '#2a1c1e';
  g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 900; i++) {
    g.fillStyle = rnd() > 0.5 ? 'rgba(255,230,230,0.05)' : 'rgba(0,0,0,0.18)';
    g.fillRect(rnd() * 128, rnd() * 128, 2, 2);
  }
  g.fillStyle = '#120b0c';
  g.fillRect(0, 0, 4, 128);
  g.fillStyle = 'rgba(208,20,42,0.7)';
  for (let y = 2; y < 128; y += 12) { g.fillRect(8, y, 3, 7); g.fillRect(118, y, 3, 7); }
  return tex(c, { repeat: true, rx: 24, ry: 1 });
}
