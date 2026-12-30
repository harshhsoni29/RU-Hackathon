/** Canvas motifs for felt, carpet, panelling, and walls. No external images. */

import * as THREE from 'three';
import { WORLD } from './palette.js';

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function hex(n) {
  return `#${n.toString(16).padStart(6, '0')}`;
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

function noise(g, w, h, amount = 10) {
  const img = g.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (Math.random() - 0.5) * amount;
    d[i] = Math.max(0, Math.min(255, d[i] + n));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n));
  }
  g.putImageData(img, 0, 0);
}

export function feltTexture() {
  const w = 512;
  const h = 512;
  const c = canvas(w, h);
  const g = c.getContext('2d');
  g.fillStyle = '#1a7a42';
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 700; i++) {
    const x = (i * 47) % w;
    const y = (i * 91) % h;
    g.fillStyle = `rgba(0, 0, 0, ${0.018 + (i % 4) * 0.006})`;
    g.fillRect(x, y, 2, 2);
  }
  return tex(c);
}

export function carpetTexture() {
  const s = 512;
  const c = canvas(s, s);
  const g = c.getContext('2d');
  g.fillStyle = hex(WORLD.carpet);
  g.fillRect(0, 0, s, s);
  g.strokeStyle = 'rgba(201, 160, 78, 0.22)';
  g.lineWidth = 2;
  for (let y = 0; y < s; y += 64) {
    for (let x = 0; x < s; x += 64) {
      g.strokeRect(x + 8, y + 8, 48, 48);
      g.beginPath();
      g.moveTo(x + 32, y + 12);
      g.lineTo(x + 52, y + 32);
      g.lineTo(x + 32, y + 52);
      g.lineTo(x + 12, y + 32);
      g.closePath();
      g.stroke();
    }
  }
  g.fillStyle = hex(WORLD.carpetDeep);
  g.globalAlpha = 0.18;
  g.fillRect(0, 0, s, s);
  g.globalAlpha = 1;
  noise(g, s, s, 14);
  return tex(c, { repeat: true, rx: 10, ry: 8 });
}

export function panelTexture() {
  const w = 512;
  const h = 512;
  const c = canvas(w, h);
  const g = c.getContext('2d');
  g.fillStyle = '#3a2418';
  g.fillRect(0, 0, w, h);
  for (let x = 0; x < w; x += 128) {
    const grd = g.createLinearGradient(x, 0, x + 128, 0);
    grd.addColorStop(0, '#4a2e1c');
    grd.addColorStop(0.5, '#6b4328');
    grd.addColorStop(1, '#4a2e1c');
    g.fillStyle = grd;
    g.fillRect(x + 6, 10, 116, h - 20);
    g.strokeStyle = 'rgba(201, 160, 78, 0.55)';
    g.lineWidth = 4;
    g.strokeRect(x + 16, 24, 96, h - 48);
    g.strokeStyle = 'rgba(20, 12, 8, 0.45)';
    g.lineWidth = 2;
    g.strokeRect(x + 22, 30, 84, h - 60);
  }
  noise(g, w, h, 10);
  return tex(c, { repeat: true, rx: 4, ry: 1 });
}

export function wallTexture() {
  const w = 256;
  const h = 256;
  const c = canvas(w, h);
  const g = c.getContext('2d');
  g.fillStyle = hex(WORLD.wall);
  g.fillRect(0, 0, w, h);
  g.fillStyle = 'rgba(255, 217, 168, 0.04)';
  g.fillRect(0, 0, w, h);
  noise(g, w, h, 8);
  return tex(c, { repeat: true, rx: 3, ry: 2 });
}

export function woodTexture() {
  const w = 512;
  const h = 256;
  const c = canvas(w, h);
  const g = c.getContext('2d');
  g.fillStyle = hex(WORLD.wood);
  g.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += 3) {
    g.strokeStyle = `rgba(46, 26, 16, ${0.08 + (y % 9) * 0.01})`;
    g.beginPath();
    g.moveTo(0, y);
    g.bezierCurveTo(w * 0.3, y + 2, w * 0.7, y - 2, w, y);
    g.stroke();
  }
  noise(g, w, h, 8);
  return tex(c, { repeat: true, rx: 2, ry: 1 });
}
