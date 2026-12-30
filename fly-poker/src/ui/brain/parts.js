/** The few pieces every tab of the brain panel is built from. */

import { MOVE_GLYPH, pips } from './words.js';

export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'text') el.textContent = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat().filter((k) => k != null && k !== false));
  return el;
}

export function s(tag, attrs, ...kids) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === 'text') el.textContent = v;
    else if (v != null) el.setAttribute(k, v);
  }
  el.append(...kids.flat().filter(Boolean));
  return el;
}

export function text(el, value) {
  if (el.textContent !== value) el.textContent = value;
}

export const button = (label, onclick, cls = 'fb-btn', extra) => h('button', { type: 'button', class: cls, onclick, ...extra }, h('span', { class: 'fb-in' }, label));

/** A heading cut out of paper, sitting across the edge of what it names. */
export const heading = (title, cls = '') => h('h4', { class: `fb-heading ${cls}`.trim() }, h('span', { text: title }));

export const note = (value, cls = '') => h('p', { class: `fb-note ${cls}`.trim(), text: value });

/** Empty and error states: what happened, and the action that helps. */
export function notice(title, body, action) {
  return h('div', { class: 'fb-notice' }, h('h3', {}, h('span', { text: title })), body && note(body), action && button(action[0], action[1], 'fb-btn fb-primary'));
}

const TREND = { up: 'M12 3l10 17H2z', down: 'M12 21L2 4h20z', same: 'M3 10h18v4H3z' };
export const icon = (d, cls = '') => s('svg', { viewBox: '0 0 24 24', class: `fb-glyph ${cls}`.trim(), 'aria-hidden': 'true' }, s('path', { d }));
export const moveGlyph = (move) => icon(MOVE_GLYPH[move] || TREND.same);
export const trendGlyph = (dir) => icon(TREND[dir], `is-${dir}`);

/** A row of slanted segments. `mark` outlines the segment where it started or usually sits. */
export function gauge(value, { count = 10, mark = null, label = '' } = {}) {
  const on = Number.isFinite(value) ? pips(value, count) : 0;
  const at = Number.isFinite(mark) ? Math.max(0, pips(mark, count) - 1) : -1;
  const el = h('span', { class: 'fb-gauge', role: label ? 'img' : null, 'aria-label': label || null, 'aria-hidden': label ? null : 'true' });
  for (let i = 0; i < count; i++) el.append(h('i', { class: `${i < on ? 'on' : ''}${i === at ? ' at' : ''}`.trim() || null, style: `--k:${i / (count - 1)}` }));
  return el;
}

/** Ransom-note lettering: each letter cut from a different scrap, with one red scrap per name. */
export function ransom(word) {
  const chars = [...word];
  const seed = chars.reduce((n, ch) => n + ch.charCodeAt(0), 0);
  const red = chars.length > 1 ? 1 + (seed % (chars.length - 1)) : 0;
  const rest = [0, 1, 3, 4];
  return chars.map((ch, i) => h('span', { class: `fb-scrap s${i === red ? 2 : rest[(i + seed) % rest.length]}`, 'aria-hidden': 'true', text: ch }));
}

const SUIT = { c: '♣', d: '♦', h: '♥', s: '♠' };
const SUIT_NAME = { c: 'clubs', d: 'diamonds', h: 'hearts', s: 'spades' };
export function card(c, i = 0) {
  const rank = c.rank === 'T' ? '10' : c.rank;
  return h('span', { class: `fb-card${c.suit === 'h' || c.suit === 'd' ? ' is-red' : ''}`, style: `--i:${i}`, role: 'img', 'aria-label': `${rank} of ${SUIT_NAME[c.suit]}` },
    h('b', { text: rank }), h('span', { text: `${SUIT[c.suit]}\uFE0E` }));
}

/** Calls draw(width, height) whenever the host changes size. */
export function sized(host, draw) {
  let key = '';
  const run = (force) => {
    const w = Math.round(host.clientWidth);
    const ht = Math.round(host.clientHeight);
    if (w < 40 || ht < 40) return;
    if (!force && key === `${w}x${ht}`) return;
    key = `${w}x${ht}`;
    draw(w, ht);
  };
  new ResizeObserver(() => run(false)).observe(host);
  return () => run(true);
}

/** The fly’s accessory, as a small mark. */
export function badge(accessory) {
  const color = 'currentColor';
  const el = s('svg', {
    viewBox: '0 0 48 48',
    class: 'fb-badge',
    'aria-hidden': 'true',
  });
  const add = (name, attrs) => el.appendChild(s(name, { fill: color, ...attrs }));
  if (accessory === 'top-hat') {
    add('rect', { x: 16, y: 8, width: 16, height: 16, rx: 1 });
    add('ellipse', { cx: 24, cy: 28, rx: 16, ry: 5 });
  } else if (accessory === 'scarf') {
    add('path', { d: 'M8 18c10 3 22 3 32 0-2 7-8 9-12 8 3 6 5 12 3 16-5-5-7-10-7-14-1 5-3 11-8 16-1-5 1-11 3-16-5 1-9-1-11-10z' });
  } else if (accessory === 'monocle') {
    add('circle', { cx: 22, cy: 20, r: 10, fill: 'none', stroke: color, 'stroke-width': 3 });
    add('path', { d: 'M31 26c3 5 3 9 1 14', fill: 'none', stroke: color, 'stroke-width': 2 });
  } else if (accessory === 'bow') {
    add('path', { d: 'M24 22 C18 10 6 12 8 22 C14 24 20 23 24 22z' });
    add('path', { d: 'M24 22 C30 10 42 12 40 22 C34 24 28 23 24 22z' });
    add('circle', { cx: 24, cy: 23, r: 3 });
    add('path', { d: 'M22 25c-1 6-3 10-7 12 3-1 5-4 6-8z' });
    add('path', { d: 'M26 25c1 6 3 10 7 12-3-1-5-4-6-8z' });
  } else if (accessory === 'crown') {
    add('path', { d: 'M6 32 L10 16 L18 24 L24 10 L30 24 L38 16 L42 32 Z' });
    add('rect', { x: 6, y: 32, width: 36, height: 5 });
  } else if (accessory === 'sunglasses') {
    add('rect', { x: 4, y: 17, width: 40, height: 3, rx: 1.5 });
    add('path', { d: 'M7 19h15c0 8-3 12-8 12s-7-4-7-12z' });
    add('path', { d: 'M26 19h15c0 8-2 12-7 12s-8-4-8-12z' });
  } else if (accessory === 'pocketwatch') {
    add('circle', { cx: 24, cy: 24, r: 12, fill: 'none', stroke: color, 'stroke-width': 3 });
    add('path', { d: 'M24 16v10l6 4', fill: 'none', stroke: color, 'stroke-width': 2.5 });
  } else if (accessory === 'cap') {
    add('ellipse', { cx: 24, cy: 28, rx: 16, ry: 5 });
    add('path', { d: 'M10 28c2-12 26-12 28 0' });
    add('rect', { x: 8, y: 26, width: 14, height: 4, rx: 1 });
  } else if (accessory === 'bowler') {
    add('ellipse', { cx: 24, cy: 30, rx: 16, ry: 4 });
    add('path', { d: 'M12 30c1-14 23-14 24 0' });
  } else if (accessory === 'antennae') {
    add('circle', { cx: 14, cy: 12, r: 4 });
    add('circle', { cx: 34, cy: 12, r: 4 });
    add('path', { d: 'M18 28 L14 16', fill: 'none', stroke: color, 'stroke-width': 2.5 });
    add('path', { d: 'M30 28 L34 16', fill: 'none', stroke: color, 'stroke-width': 2.5 });
  } else {
    add('circle', { cx: 24, cy: 24, r: 8 });
  }
  return el;
}

