/** DOM labels pinned to points in the 3D scene. */

import * as THREE from 'three';
import { EMOTE_WORD, labelScale, layoutLabels } from './labels.js';

const CSS_URL = new URL('./labels.css', import.meta.url).href;
const OBSTACLES = '#hud .top > *, #hud [data-betline] > *, #hud [data-log-tab], #hud .leave-btn, #hud [data-party-hud], #hud [data-winner], #hud .brain-hint';

function ensureCss(onLoad) {
  let link = document.querySelector('link[data-cast-css]');
  if (!link) {
    link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = CSS_URL;
    link.dataset.castCss = '';
    document.head.appendChild(link);
  }
  if (!link.sheet) link.addEventListener('load', onLoad, { once: true });
}

const el = (tag, cls, parent) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  parent?.appendChild(n);
  return n;
};

function cell(cls, parent) {
  const outer = el('span', cls, parent);
  return el('span', '', outer);
}

export function createOverlay() {
  const root = el('div', 'cast-labels');
  root.setAttribute('aria-hidden', 'true');
  const canvas = document.getElementById('view');
  if (canvas) canvas.after(root);
  else document.body.prepend(root);
  const labels = [];
  const v = new THREE.Vector3();
  let dirty = true;
  let lastKey = '';
  let bounds = null;
  let obstacles = [];
  let measuredAt = -1e9;
  const invalidate = () => { dirty = true; measuredAt = -1e9; for (const l of labels) l.w = 0; };
  ensureCss(invalidate);
  document.fonts?.ready?.then(invalidate);

  function add({ id, name, accent, dealer = false }) {
    const node = el('div', `cast-label${dealer ? ' is-dealer' : ''}`, root);
    node.dataset.cast = id;
    if (accent) node.style.setProperty('--accent', accent);
    const word = el('div', 'cast-word', node);
    word.hidden = true;
    const tag = el('div', 'cast-tag', node);
    const nameEl = cell('cast-name', tag);
    const stackEl = cell('cast-stack', tag);
    cell('cast-hint', tag).textContent = 'Inspect';
    nameEl.textContent = name;
    const label = {
      id, node, word, nameEl, stackEl, dealer,
      anchor: new THREE.Vector3(), kind: '', key: '', w: 0, h: 0, scale: 0,
      x: 0, y: 0, box: null, below: false, fresh: false, flags: '',
    };
    labels.push(label);
    dirty = true;
    return label;
  }

  function set(label, { stack, kind = '', amount = '', key = '', acting = false, out = false, fresh = false }) {
    const text = stack == null ? '' : String(stack);
    if (label.stackEl.textContent !== text) { label.stackEl.textContent = text; label.w = 0; dirty = true; }
    const old = !fresh && kind !== 'win';
    const flags = `${acting}|${out}|${old}`;
    if (flags !== label.flags) {
      label.flags = flags;
      label.node.classList.toggle('is-acting', acting);
      label.node.classList.toggle('is-out', out);
      label.word.classList.toggle('is-old', old);
      label.w = 0;
      dirty = true;
    }
    label.fresh = fresh;
    label.acting = acting;
    const full = `${kind}|${amount}|${key}`;
    if (full === label.key) return;
    label.key = full;
    label.kind = kind;
    label.w = 0;
    dirty = true;
    // A fresh node restarts the pop animation.
    const word = el('div', `cast-word${old ? ' is-old' : ''}`);
    word.hidden = !kind;
    if (kind) {
      word.dataset.kind = kind;
      el('i', '', word);
      const b = el('b', '', word);
      const text = EMOTE_WORD[kind].text;
      if (kind === 'allin') for (const ch of text) el('em', '', b).textContent = ch;
      else b.textContent = text;
      el('small', '', word).textContent = amount;
    }
    label.word.replaceWith(word);
    label.word = word;
  }

  function hover(label, on) {
    if (label.hover === on) return;
    label.hover = on;
    label.node.classList.toggle('is-hover', on);
    label.w = 0;
    dirty = true;
  }

  function measure(W, H) {
    const hud = document.getElementById('hud');
    const dock = hud?.querySelector('.dock');
    let bottom = H - 6;
    if (dock) {
      const r = dock.getBoundingClientRect();
      if (r.height > 0 && r.top > H * 0.3) bottom = Math.min(bottom, r.top - 4);
    }
    bounds = { left: 4, top: 4, right: W - 4, bottom };
    obstacles = [];
    if (!hud) return;
    for (const n of hud.querySelectorAll(OBSTACLES)) {
      if (n.hidden) continue;
      let r = n.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      if (n.parentElement?.classList.contains('top')) {
        // Header columns stretch; only their content blocks labels.
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        const range = document.createRange();
        for (const c of n.children) {
          if (!c.textContent.trim() && !c.children.length) continue;
          range.selectNodeContents(c);
          const q = range.getBoundingClientRect();
          if (q.width < 1) continue;
          x0 = Math.min(x0, q.left); y0 = Math.min(y0, q.top); x1 = Math.max(x1, q.right); y1 = Math.max(y1, q.bottom);
        }
        if (x1 < x0) continue;
        r = { left: x0, top: y0, width: x1 - x0, height: y1 - y0 };
      }
      obstacles.push({ x: r.left, y: r.top, w: r.width, h: r.height });
    }
  }

  const project = (p, camera, W, H) => {
    v.copy(p).project(camera);
    return { x: (v.x * 0.5 + 0.5) * W, y: (0.5 - v.y * 0.5) * H, z: v.z };
  };
  const center = new THREE.Vector3(0, 0.8, 0);

  function update(camera, top, now) {
    const hud = document.getElementById('hud');
    const hidden = Boolean(hud?.hidden);
    if (root.hidden !== hidden) { root.hidden = hidden; invalidate(); }
    if (hidden) return;
    const W = window.innerWidth, H = window.innerHeight;
    camera.updateMatrixWorld();
    const e = camera.matrixWorld.elements;
    const key = `${W}|${H}|${top}|${e[12].toFixed(3)}|${e[13].toFixed(3)}|${e[14].toFixed(3)}|${e[0].toFixed(4)}|${e[5].toFixed(4)}|${camera.fov}`;
    if (now - measuredAt > 400) {
      const snap = () => `${bounds?.bottom ?? ''}|${obstacles.map((o) => `${o.x | 0},${o.y | 0},${o.w | 0},${o.h | 0}`).join(';')}`;
      const before = snap();
      measure(W, H);
      measuredAt = now;
      if (snap() !== before) dirty = true;
    }
    if (!dirty && key === lastKey) return;
    dirty = false;
    lastKey = key;

    const mid = project(center, camera, W, H);
    const boxes = [];
    for (const l of labels) {
      const dist = camera.position.distanceTo(l.anchor);
      const scale = labelScale(top ? 11 : dist, W, H);
      if (scale !== l.scale) { l.scale = scale; l.node.style.fontSize = `${(13 * scale).toFixed(1)}px`; l.w = 0; }
      l.screen = project(l.anchor, camera, W, H);
      const off = l.screen.z > 1 || l.screen.x < -W * 0.25 || l.screen.x > W * 1.25 || l.screen.y < -H * 0.25 || l.screen.y > H * 1.25;
      if (l.node.hidden !== off) { l.node.hidden = off; l.w = 0; }
      if (off) { l.box = null; continue; }
      const below = top && l.screen.y > mid.y + 20;
      if (below !== l.below) { l.below = below; l.node.classList.toggle('is-below', below); }
    }
    for (const l of labels) {
      if (l.node.hidden) continue;
      if (!l.w) { l.w = l.node.offsetWidth; l.h = l.node.offsetHeight; }
      const { x, y } = l.screen;
      let bx = x - l.w / 2;
      let by = y - l.h - 6;
      let prefer = { dx: 0, dy: -1 };
      if (top) {
        const dx = x - mid.x, dy = y - mid.y;
        const len = Math.hypot(dx, dy) || 1;
        prefer = { dx: dx / len, dy: dy / len };
        // Sit just outside the fly, away from the cards.
        bx = x - l.w / 2 + prefer.dx * Math.min(28, l.w * 0.28);
        by = y - l.h / 2 + prefer.dy * Math.min(22, l.h * 0.32);
      }
      const weight = l.kind ? EMOTE_WORD[l.kind].weight : 0;
      const priority = l.dealer ? -1 : (l.hover ? 100 : 0) + (l.kind === 'win' ? 50 : 0) + (l.fresh ? 20 : 0) + (l.acting ? 10 : 0) + weight;
      boxes.push({ l, x: bx, y: by, w: l.w, h: l.h, priority, prefer });
    }
    for (const b of layoutLabels(boxes, bounds, obstacles, 2)) {
      b.l.box = b;
      b.l.node.style.transform = `translate3d(${Math.round(b.x)}px, ${Math.round(b.y)}px, 0)`;
    }
  }

  /** Which fly's label is under a screen point. */
  function hit(x, y) {
    if (root.hidden) return null;
    for (const l of labels) {
      const b = l.box;
      if (!l.dealer && b && x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return l.id;
    }
    return null;
  }

  return { add, set, hover, update, hit, invalidate, touch() { dirty = true; }, dispose() { root.remove(); } };
}
