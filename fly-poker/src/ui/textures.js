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

/* Room surfaces. Flat, graphic shapes in the same deep red and near-black as the UI, kept dim so the table leads. */
const TAU = Math.PI * 2;

function seeded(seed) {
  let s = seed;
  return () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
}

function poly(g, pts, fill) {
  g.beginPath();
  pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.closePath();
  g.fillStyle = fill;
  g.fill();
}

function ease(grd, rgb, from, to) {
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    grd.addColorStop(t, `rgba(${rgb},${(from + (to - from) * t * t * (3 - 2 * t)).toFixed(3)})`);
  }
  return grd;
}

/** Diagonal checkerboard tiles. */
export function carpetTexture() {
  const S = 512;
  const c = canvas(S, S);
  const g = c.getContext('2d');
  const rnd = seeded(7);
  g.fillStyle = '#1a1112';
  g.fillRect(0, 0, S, S);
  const h = S / 4;
  for (let j = 0; j <= 2; j++) {
    for (let i = 0; i <= 2; i++) {
      const x = i * h * 2;
      const y = j * h * 2;
      poly(g, [[x, y - h], [x + h, y], [x, y + h], [x - h, y]], '#2a1d1f');
    }
  }
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = rnd() > 0.5 ? 'rgba(255,230,220,0.035)' : 'rgba(0,0,0,0.12)';
    g.fillRect(rnd() * S, rnd() * S, 2, 2);
  }
  return makeTexture(c, 6, 5.3);
}

/** The oval rug under the table: rings, a band of ticks, and a quiet dotted field. */
export function rugTexture() {
  const S = 1024;
  const c = canvas(S, S);
  const g = c.getContext('2d');
  g.translate(S / 2, S / 2);
  const disc = (r, fill) => { g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fillStyle = fill; g.fill(); };
  const ring = (r, w, stroke) => { g.beginPath(); g.arc(0, 0, r, 0, TAU); g.lineWidth = w; g.strokeStyle = stroke; g.stroke(); };
  disc(512, '#140c0e');
  disc(500, '#5e111b');
  disc(492, '#1c1012');
    for (let i = 0; i < 96; i++) {
    g.save();
    g.rotate((i / 96) * TAU);
    poly(g, [[-7, -486], [7, -486], [3, -462], [-11, -462]], '#4c131b');
    g.restore();
  }
  ring(456, 3, '#5e111b');
  disc(450, '#2c1418');
  g.save();
  g.beginPath(); g.arc(0, 0, 446, 0, TAU); g.clip();
  g.fillStyle = '#3a1a20';
  for (let y = -460, r = 0; y < 460; y += 22, r++) {
    for (let x = -460 + (r % 2) * 13; x < 460; x += 26) {
      const k = Math.max(0, (Math.hypot(x, y) - 250) / 200);
      if (k > 0.05) { g.beginPath(); g.arc(x, y, 2 + k * 7, 0, TAU); g.fill(); }
    }
  }
  g.restore();
  return makeTexture(c);
}

/** Dark stained wood with long, clean grain. */
export function woodTexture() {
  const c = canvas(512, 256);
  const g = c.getContext('2d');
  const rnd = seeded(11);
  g.fillStyle = '#4a2420';
  g.fillRect(0, 0, 512, 256);
  for (let i = 0; i < 46; i++) {
    const y = rnd() * 256;
    const a = 2 + rnd() * 5;
    g.strokeStyle = rnd() > 0.3 ? `rgba(20,8,8,${0.12 + rnd() * 0.2})` : `rgba(190,110,90,${0.06 + rnd() * 0.08})`;
    g.lineWidth = 1 + rnd() * 3;
    for (const o of [-256, 0, 256]) {
      g.beginPath();
      for (let x = 0; x <= 512; x += 32) g.lineTo(x, y + o + Math.sin((x / 512) * TAU * 2 + i) * a);
      g.stroke();
    }
  }
  return makeTexture(c, 2, 2);
}

/** Vertical slats for the lower wall. */
export function panelTexture(repeat = 10) {
  const c = canvas(256, 128);
  const g = c.getContext('2d');
  g.fillStyle = '#0e090a';
  g.fillRect(0, 0, 256, 128);
  for (let x = 0; x < 256; x += 32) {
    g.fillStyle = x % 64 ? '#2a1819' : '#261516';
    g.fillRect(x + 3, 0, 26, 128);
    g.fillStyle = 'rgba(255,220,210,0.05)';
    g.fillRect(x + 3, 0, 4, 128);
  }
  g.fillStyle = '#0e090a';
  g.fillRect(0, 112, 256, 16);
  return makeTexture(c, repeat, 1);
}

/** One whole wall, 20 units tall: wave scales low down, fading into plain dark above. */
export function velvetTexture({ disc = null, slash = 0 } = {}) {
  const S = 1024;
  const U = S / 20;
  const c = canvas(S, S);
  const g = c.getContext('2d');
  const Y = (u) => S - u * U;
  const X = (u) => S / 2 + u * U;
  g.fillStyle = '#241719';
  g.fillRect(0, 0, S, S);

  if (slash) {
    const x = X(slash);
    poly(g, [[x - 60, Y(1)], [x + 150, Y(1)], [x + 465, Y(15)], [x + 255, Y(15)]], '#3a141c');
    poly(g, [[x + 180, Y(1)], [x + 215, Y(1)], [x + 530, Y(15)], [x + 495, Y(15)]], '#34131a');
  }
  if (disc) {
    const [u, y, r] = disc;
    g.beginPath(); g.arc(X(u), Y(y), r * U, 0, TAU);
    g.fillStyle = '#5c111b'; g.fill();
    g.save(); g.clip();
    g.fillStyle = '#4a0f17';
    for (let j = 0; j < 14; j++) {
      for (let i = -14; i < 14; i++) {
        const k = j / 14;
        g.beginPath(); g.arc(X(u) + i * 16 + (j % 2) * 8, Y(y) + j * 14 - 40, 1 + k * 8, 0, TAU); g.fill();
      }
    }
    g.restore();
  }

  // Seigaiha: overlapping fans of rings, drawn top row first.
  const R = 44;
  const waves = canvas(S, 400);
  const w = waves.getContext('2d');
  for (let row = 0; row < 22; row++) {
    for (let i = -1; i < S / (R * 2) + 1; i++) {
      const x = i * R * 2 + (row % 2) * R;
      const y = 60 + row * (R / 2);
      w.beginPath(); w.arc(x, y, R, 0, TAU);
      w.fillStyle = '#000'; w.globalCompositeOperation = 'destination-out'; w.fill();
      w.globalCompositeOperation = 'source-over';
      w.strokeStyle = '#fff'; w.lineWidth = 3;
      for (const k of [0.92, 0.68, 0.44, 0.2]) { w.beginPath(); w.arc(x, y, R * k, 0, TAU); w.stroke(); }
    }
  }
  w.globalCompositeOperation = 'source-in';
  w.fillStyle = ease(w.createLinearGradient(0, 20, 0, 330), '255,190,180', 0, 0.1);
  w.fillRect(0, 0, S, 400);
  g.drawImage(waves, 0, Y(1.1) - 340);

  g.fillStyle = ease(g.createLinearGradient(0, Y(5), 0, Y(14)), '8,5,6', 0, 0.7);
  g.fillRect(0, 0, S, Y(5));
  const tex = makeTexture(c);
  tex.wrapS = tex.wrapT = THREE_NS.ClampToEdgeWrapping;
  return tex;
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
