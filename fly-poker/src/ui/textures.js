/** Canvas textures drawn at runtime. No external image files. */

import { ART_H, ART_W, drawBack, drawFace } from './world/props/cardart.js';

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

let THREE_NS = null;
const cache = new Map();

export function bindThree(THREE) {
  THREE_NS = THREE;
}

function makeTexture(c, repeatX = 1, repeatY = 1) {
  const tex = new THREE_NS.CanvasTexture(c);
  tex.colorSpace = THREE_NS.SRGBColorSpace;
  tex.wrapS = THREE_NS.RepeatWrapping;
  tex.wrapT = THREE_NS.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  return tex;
}

function make(key, draw) {
  if (cache.has(key)) return cache.get(key);
  const c = document.createElement('canvas');
  c.width = ART_W;
  c.height = ART_H;
  draw(c.getContext('2d'));
  const tex = new THREE_NS.CanvasTexture(c);
  tex.colorSpace = THREE_NS.SRGBColorSpace;
  tex.anisotropy = 8;
  cache.set(key, tex);
  return tex;
}

export function cardTexture(rank, suit) {
  return make(`${rank}${suit}`, (g) => drawFace(g, rank, suit));
}

export function cardBackTexture() {
  return make('back', drawBack);
}

export function carpetTexture() {
  const c = canvas(512, 512);
  const g = c.getContext('2d');
  g.fillStyle = '#2a1016';
  g.fillRect(0, 0, 512, 512);
  g.strokeStyle = 'rgba(34, 12, 16, 0.18)';
  g.lineWidth = 1.2;
  for (let i = -512; i < 512; i += 40) {
    g.beginPath();
    g.moveTo(i, 0);
    g.lineTo(i + 512, 512);
    g.stroke();
    g.beginPath();
    g.moveTo(i, 512);
    g.lineTo(i + 512, 0);
    g.stroke();
  }
  return makeTexture(c, 3, 3);
}

export function woodTexture() {
  const c = canvas(256, 256);
  const g = c.getContext('2d');
  g.fillStyle = '#5a3418';
  g.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 7) {
    const n = 18 + ((y * 17) % 28);
    g.fillStyle = `rgba(30, 16, 6, ${0.08 + (y % 3) * 0.04})`;
    g.fillRect(0, y, 256, 3 + (y % 4));
    g.fillStyle = 'rgba(220, 160, 90, 0.05)';
    g.fillRect(0, y + n % 5, 256, 1);
  }
  return makeTexture(c, 2, 2);
}

export function velvetTexture() {
  const c = canvas(256, 256);
  const g = c.getContext('2d');
  // Muted burgundy with faint, even stripes. One tile spans the whole wall.
  g.fillStyle = '#33202a';
  g.fillRect(0, 0, 256, 256);
  g.fillStyle = 'rgba(255, 220, 210, 0.035)';
  for (let x = 0; x < 256; x += 8) g.fillRect(x, 0, 4, 256);
  return makeTexture(c);
}

export function feltTexture() {
  const c = canvas(512, 512);
  const g = c.getContext('2d');
  g.fillStyle = '#1a7a42';
  g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 900; i++) {
    const x = (i * 47) % 512;
    const y = (i * 91) % 512;
    g.fillStyle = `rgba(0, 0, 0, ${0.02 + (i % 5) * 0.008})`;
    g.fillRect(x, y, 2, 2);
  }
  return makeTexture(c);
}

export function wingTexture() {
  const c = canvas(128, 256);
  const g = c.getContext('2d');
  g.clearRect(0, 0, 128, 256);
  g.beginPath();
  g.moveTo(64, 8);
  g.quadraticCurveTo(124, 70, 108, 210);
  g.quadraticCurveTo(64, 250, 20, 210);
  g.quadraticCurveTo(4, 70, 64, 8);
  g.fillStyle = 'rgba(255, 255, 255, 0.55)';
  g.fill();
  g.strokeStyle = 'rgba(40, 50, 60, 0.55)';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(64, 16);
  g.lineTo(64, 230);
  g.moveTo(64, 70);
  g.quadraticCurveTo(90, 120, 96, 190);
  g.moveTo(64, 70);
  g.quadraticCurveTo(38, 120, 32, 190);
  g.stroke();
  return makeTexture(c);
}

export function artTexture(kind) {
  const c = canvas(512, 512);
  const g = c.getContext('2d');
  if (kind === 'suits') {
    g.fillStyle = '#1b2420';
    g.fillRect(0, 0, 512, 512);
    g.fillStyle = '#e8d7b0';
    g.font = '180px Georgia, serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('♠', 160, 180);
    g.fillStyle = '#d23a3a';
    g.fillText('♥', 352, 180);
    g.fillStyle = '#d23a3a';
    g.fillText('♦', 160, 360);
    g.fillStyle = '#e8d7b0';
    g.fillText('♣', 352, 360);
  } else {
    g.fillStyle = '#241810';
    g.fillRect(0, 0, 512, 512);
    g.fillStyle = '#6a2030';
    g.beginPath();
    g.ellipse(256, 270, 150, 190, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#e6c27a';
    g.fillRect(236, 70, 40, 70);
    g.beginPath();
    g.arc(220, 70, 22, 0, Math.PI * 2);
    g.arc(292, 70, 22, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#f4ead8';
    g.font = '700 42px Georgia, serif';
    g.textAlign = 'center';
    g.fillText('HOUSE', 256, 430);
  }
  return makeTexture(c);
}

export function rulesTexture() {
  const c = canvas(512, 640);
  const g = c.getContext('2d');
  g.fillStyle = '#f3e6c8';
  g.fillRect(0, 0, 512, 640);
  g.fillStyle = '#2a160e';
  g.fillRect(0, 0, 512, 86);
  g.fillStyle = '#f3e6c8';
  g.font = '700 40px Georgia, serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('HOUSE RULES', 256, 44);
  g.fillStyle = '#2a160e';
  g.font = '32px Georgia, serif';
  const lines = ['No-limit hold \'em', 'Five flies only', 'Blinds 5 / 10', 'Spectator cards up', 'Dealer is a beetle'];
  lines.forEach((line, i) => g.fillText(line, 256, 170 + i * 78));
  return makeTexture(c);
}
