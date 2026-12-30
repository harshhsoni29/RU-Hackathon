/** Shared interaction patterns: toasts, tooltips, odometer, scrim, motion. */

import { createFpsGuard } from './hud-model.js';

export const OPEN_MS = 260;
export const CLOSE_MS = 150;
export const SPINNER_DELAY_MS = 300;
export const TIP_FIRST_MS = 480;
export const TIP_REST_MS = 80;
export const TIP_CHAIN_MS = 320;

export function reducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function flashChange(el) {
  if (!el) return;
  el.classList.remove('is-changed');
  void el.offsetWidth;
  el.classList.add('is-changed');
}

export function setOdometer(el, next) {
  if (!el) return;
  const text = String(next ?? '');
  const prev = el.dataset.odo ?? el.textContent;
  if (prev === text) {
    el.dataset.odo = text;
    if (!el.querySelector('.odo')) el.textContent = text;
    return;
  }
  const changed = prev !== text && prev !== '';
  el.dataset.odo = text;
  el.setAttribute('aria-label', text);
  if (reducedMotion() || !changed) {
    el.textContent = text;
    if (changed) flashChange(el);
    return;
  }
  const prevChars = [...String(prev)];
  const nextChars = [...text];
  const width = Math.max(prevChars.length, nextChars.length);
  const frag = document.createDocumentFragment();
  for (let i = 0; i < width; i++) {
    const from = prevChars[prevChars.length - width + i] ?? '';
    const to = nextChars[nextChars.length - width + i] ?? '';
    if (from === to || !/\d/.test(to)) {
      const span = document.createElement('span');
      span.className = 'odo-static';
      span.textContent = to;
      frag.append(span);
      continue;
    }
    const col = document.createElement('span');
    col.className = 'odo';
    col.setAttribute('aria-hidden', 'true');
    const reel = document.createElement('span');
    reel.className = 'odo-reel';
    const a = document.createElement('span');
    a.textContent = from || '0';
    const b = document.createElement('span');
    b.textContent = to;
    reel.append(a, b);
    col.append(reel);
    frag.append(col);
    requestAnimationFrame(() => reel.classList.add('is-rolled'));
  }
  el.replaceChildren(frag);
  flashChange(el);
  clearTimeout(el._odoTimer);
  el._odoTimer = setTimeout(() => {
    if (el.dataset.odo === text) el.textContent = text;
  }, 240);
}

const toasts = [];
let toastHost = null;

function ensureToastHost() {
  if (toastHost) return toastHost;
  toastHost = document.createElement('div');
  toastHost.className = 'ux-toasts';
  toastHost.setAttribute('aria-live', 'polite');
  document.body.append(toastHost);
  return toastHost;
}

export function pushToast(text, kind = '', { undo, ms } = {}) {
  if (ms == null) ms = typeof undo === 'function' ? 8000 : 4200;
  if (!text) return null;
  const host = ensureToastHost();
  const node = document.createElement('div');
  node.className = 'ux-toast';
  node.dataset.kind = kind;
  const label = document.createElement('span');
  label.textContent = text;
  node.append(label);
  if (typeof undo === 'function') {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ux-toast-undo';
    btn.textContent = 'Undo';
    btn.addEventListener('click', () => {
      undo();
      dismissToast(node);
    });
    node.append(btn);
  }
  host.prepend(node);
  toasts.unshift(node);
  requestAnimationFrame(() => node.classList.add('is-in'));
  const timer = setTimeout(() => dismissToast(node), ms);
  node._timer = timer;
  return node;
}

function dismissToast(node) {
  if (!node || node._gone) return;
  node._gone = true;
  clearTimeout(node._timer);
  node.classList.remove('is-in');
  node.classList.add('is-out');
  setTimeout(() => {
    node.remove();
    const i = toasts.indexOf(node);
    if (i >= 0) toasts.splice(i, 1);
  }, reducedMotion() ? 0 : CLOSE_MS);
}

let tipEl = null;
let tipTimer = 0;
let lastTipHide = 0;
let tipTarget = null;

function ensureTip() {
  if (tipEl) return tipEl;
  tipEl = document.createElement('div');
  tipEl.className = 'ux-tip ui-tip';
  tipEl.hidden = true;
  tipEl.setAttribute('role', 'tooltip');
  document.body.append(tipEl);
  return tipEl;
}

function placeTip(target) {
  const tip = ensureTip();
  const r = target.getBoundingClientRect();
  tip.hidden = false;
  const tw = tip.offsetWidth;
  const th = tip.offsetHeight;
  let left = r.left + r.width / 2 - tw / 2;
  let top = r.top - th - 12;
  if (top < 8) top = r.bottom + 12;
  left = Math.max(8, Math.min(left, innerWidth - tw - 8));
  tip.style.left = `${Math.round(left)}px`;
  tip.style.top = `${Math.round(top)}px`;
}

function showTip(target) {
  const text = target.getAttribute('title') || target.getAttribute('data-tip');
  if (!text || !target.isConnected) return;
  if (target.hasAttribute('title')) {
    target.dataset.tip = text;
    target.removeAttribute('title');
  }
  const tip = ensureTip();
  tip.textContent = text;
  tipTarget = target;
  placeTip(target);
  void tip.offsetWidth;
  tip.classList.add('is-in');
}

function hideTip() {
  clearTimeout(tipTimer);
  if (!tipEl) return;
  tipEl.classList.remove('is-in');
  if (tipTarget) lastTipHide = Date.now();
  tipEl.hidden = true;
  tipTarget = null;
}

export function bindTooltips(root = document) {
  const arm = (target) => {
    if (!(target instanceof Element)) return;
    const host = target.closest('[data-tip], [title]');
    if (!host || host === tipTarget) return;
    clearTimeout(tipTimer);
    const chained = Date.now() - lastTipHide < TIP_CHAIN_MS;
    const delay = chained || tipTarget ? TIP_REST_MS : TIP_FIRST_MS;
    tipTimer = setTimeout(() => showTip(host), delay);
  };
  root.addEventListener('pointerover', (event) => { if (event.pointerType !== 'touch') arm(event.target); });
  root.addEventListener('pointerdown', hideTip, true);
  root.addEventListener('pointerout', (event) => {
    const host = event.target instanceof Element ? event.target.closest('[data-tip], [title]') : null;
    if (!host) return;
    if (event.relatedTarget instanceof Node && host.contains(event.relatedTarget)) return;
    hideTip();
  });
  root.addEventListener('focusin', (event) => { if (event.target.matches?.(':focus-visible')) arm(event.target); });
  root.addEventListener('focusout', hideTip);
  window.addEventListener('scroll', hideTip, true);
}

export function bindRubber(el) {
  if (!el || el.dataset.rubber === '1') return;
  el.dataset.rubber = '1';
  el.classList.add('ux-rubber');
  let startY = 0;
  let pulling = false;
  el.addEventListener('pointerdown', (event) => {
    startY = event.clientY;
    pulling = true;
  });
  el.addEventListener('pointermove', (event) => {
    if (!pulling) return;
    const dy = event.clientY - startY;
    const atTop = el.scrollTop <= 0 && dy > 0;
    const atBot = el.scrollTop + el.clientHeight >= el.scrollHeight - 1 && dy < 0;
    if (!atTop && !atBot) {
      el.style.transform = '';
      return;
    }
    const stretch = Math.sign(dy) * Math.min(28, Math.abs(dy) * 0.35);
    el.style.transform = `translateY(${stretch}px)`;
  });
  const release = () => {
    pulling = false;
    el.style.transform = '';
  };
  el.addEventListener('pointerup', release);
  el.addEventListener('pointercancel', release);
  el.addEventListener('pointerleave', release);
}

export function bindFling(el, { onClose, axis = 'y', sign = 1 } = {}) {
  if (!el || typeof onClose !== 'function') return;
  let start = 0;
  let last = 0;
  let t0 = 0;
  let tracking = false;
  el.addEventListener('pointerdown', (event) => {
    if (event.target.closest('button, input, select, a, textarea')) return;
    tracking = true;
    start = axis === 'y' ? event.clientY : event.clientX;
    last = start;
    t0 = performance.now();
    el.setPointerCapture?.(event.pointerId);
  });
  el.addEventListener('pointermove', (event) => {
    if (!tracking) return;
    last = axis === 'y' ? event.clientY : event.clientX;
    const delta = (last - start) * sign;
    if (delta > 0) el.style.transform = axis === 'y' ? `translateY(${delta}px)` : `translateX(${delta}px)`;
  });
  const end = () => {
    if (!tracking) return;
    tracking = false;
    const delta = (last - start) * sign;
    const dt = Math.max(16, performance.now() - t0);
    const velocity = delta / dt;
    el.style.transform = '';
    if (delta > 72 || (delta > 16 && velocity > 0.55)) onClose();
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
}

export function showScrim(on, id = 'ux-scrim') {
  let scrim = document.getElementById(id);
  if (!scrim) {
    scrim = document.createElement('div');
    scrim.id = id;
    scrim.className = 'ux-scrim';
    scrim.hidden = true;
    document.body.append(scrim);
  }
  scrim.hidden = !on;
  document.documentElement.classList.toggle('has-scrim', on);
  return scrim;
}

export async function morphBusy(btn, work, { restore } = {}) {
  if (!btn) return work();
  const label = restore ?? btn.textContent;
  btn.classList.add('is-acting');
  const started = Date.now();
  let spun = false;
  const spinner = setTimeout(() => {
    spun = true;
    btn.classList.add('is-busy');
    btn.dataset.label = label;
    btn.innerHTML = '<span class="btn-spin" aria-hidden="true"></span>';
  }, SPINNER_DELAY_MS);
  try {
    const result = await work();
    clearTimeout(spinner);
    const elapsed = Date.now() - started;
    if (elapsed < 400 && !spun) await wait(Math.max(0, 40));
    btn.classList.remove('is-busy', 'is-acting');
    btn.classList.add('is-done');
    btn.textContent = '✓';
    await wait(reducedMotion() ? 0 : 180);
    btn.classList.remove('is-done');
    btn.textContent = label;
    return result;
  } catch (error) {
    clearTimeout(spinner);
    btn.classList.remove('is-busy', 'is-acting', 'is-done');
    btn.textContent = label;
    throw error;
  }
}

export function playWipe() {
  if (reducedMotion()) return;
  document.querySelector('.ux-wipe')?.remove();
  const wipe = document.createElement('div');
  wipe.className = 'ux-wipe';
  wipe.setAttribute('aria-hidden', 'true');
  wipe.innerHTML = '<i></i><i></i>';
  document.body.append(wipe);
  setTimeout(() => wipe.remove(), 760);
}

export function staggerIn(nodes, step = 40, delay = 0) {
  [...nodes].forEach((node, i) => {
    node.style.setProperty('--stagger', `${delay + i * step}ms`);
    node.classList.add('is-stagger');
  });
}

export function originFrom(panel, source) {
  if (!panel || !source) return;
  const p = panel.getBoundingClientRect();
  const s = source.getBoundingClientRect();
  const x = ((s.left + s.width / 2) - p.left) / Math.max(1, p.width);
  const y = ((s.top + s.height / 2) - p.top) / Math.max(1, p.height);
  panel.style.transformOrigin = `${Math.round(x * 100)}% ${Math.round(y * 100)}%`;
}

export function watchFps() {
  const guard = createFpsGuard();
  let last = 0;
  let frames = 0;
  let windowMs = 0;
  const tick = (now) => {
    const dt = last ? now - last : 0;
    last = now;
    // A long gap is a hidden tab or a one-off stall, not a slow device.
    if (dt > 0 && dt < 250) {
      frames += 1;
      windowMs += dt;
    }
    if (windowMs >= 80) {
      const was = guard.slow;
      const slow = guard.sample((frames * 1000) / windowMs);
      if (slow !== was) document.documentElement.classList.toggle('is-slow', slow);
      frames = 0;
      windowMs = 0;
    }
    requestAnimationFrame(tick);
  };
  document.addEventListener('visibilitychange', () => { last = 0; frames = 0; windowMs = 0; });
  requestAnimationFrame(tick);
}

/** Focus rings are for keyboard navigation. Clicks and automatic focus never draw one. */
function trackInput() {
  const root = document.documentElement;
  root.dataset.input = 'pointer';
  addEventListener('pointerdown', () => { root.dataset.input = 'pointer'; }, true);
  addEventListener('keydown', (e) => {
    if (/^(Tab|Arrow(Up|Down|Left|Right))$/.test(e.key)) root.dataset.input = 'keys';
  }, true);
}

export function mountUx() {
  trackInput();
  bindTooltips(document);
  watchFps();
}
