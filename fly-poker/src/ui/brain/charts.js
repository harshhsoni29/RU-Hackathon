import { s, sized } from './parts.js';
import { handNo, LAYERS, MOVE, MOVE_GLYPH, SENSES, SENSE_TIPS, activePath, num, ticks } from './words.js';

const f = (v) => v.toFixed(1);
const diamond = (x, y, r) => `M${f(x)},${f(y - r)}L${f(x + r)},${f(y)}L${f(x)},${f(y + r)}L${f(x - r)},${f(y)}Z`;
/** A slab whose right end is cut at an angle. */
const slab = (x, y, w, ht, cut = 8) => `M${f(x + cut * 0.6)},${f(y)}H${f(x + w)}L${f(x + w - cut)},${f(y + ht)}H${f(x)}Z`;

/* ---------- Circuit ---------- */

export function createCircuit(host, onHover) {
  let g = null;
  let action = null;
  let focus = -1;
  let edgeEls = [];
  let nodeEls = [];
  let path = new Set();

  function paint() {
    if (!g) return;
    const lit = new Set();
    g.edges.forEach((e, k) => {
      const on = focus >= 0 ? e.from === focus || e.to === focus : path.has(e.i);
      edgeEls[k].classList.toggle('on', on);
      if (on) { lit.add(e.from); lit.add(e.to); }
    });
    nodeEls.forEach((el, i) => el.classList.toggle('on', lit.has(i) || i === focus));
  }

  const redraw = sized(host, (w, ht) => {
    if (!g) return;
    const narrow = w < 560;
    const slim = w < 400;
    const left = slim ? 108 : narrow ? 114 : 138;
    const right = slim ? 88 : narrow ? 106 : 130;
    const tight = ht < 340;
    const top = tight ? 28 : 44;
    const inner = ht - top - 8;
    const cols = [12, 10, 10, 8, 5];
    const rowH = inner / 12;
    const colX = (i) => left + (i / 4) * (w - left - right);
    const pos = g.nodes.map((n) => ({
      x: colX(n.x) + (n.x > 0 && n.x < 4 ? (n.y / cols[n.x] - 0.5) * (narrow ? -8 : -22) : 0),
      y: top + ((n.y + 0.5) / cols[n.x]) * inner,
    }));
    const svg = s('svg', { viewBox: `0 0 ${w} ${ht}`, width: w, height: ht, role: 'img', 'aria-label': 'The fly’s circuit, from what it senses to the move it makes' });
    LAYERS.forEach((l, i) => {
      if (narrow && i % 2) return;
      const x = i === 0 ? 8 : i === 4 ? w - 8 : colX(i);
      const anchor = i === 0 ? 'start' : i === 4 ? 'end' : 'middle';
      svg.append(s('text', { class: 'fb-col', x, y: tight ? 14 : 20, 'text-anchor': anchor, text: l.name }));
    });
    const wires = s('g', { class: 'fb-wires' });
    edgeEls = g.edges.map((e) => {
      const a = pos[e.from];
      const b = pos[e.to];
      const dx = b.x - a.x;
      const d = Math.abs(dx) < 30
        ? `M${f(a.x)},${f(a.y)}L${f(a.x + 22)},${f(a.y + 8)}L${f(b.x + 22)},${f(b.y - 8)}L${f(b.x)},${f(b.y)}`
        : `M${f(a.x)},${f(a.y)}L${f(a.x + dx * 0.28)},${f(a.y)}L${f(b.x - dx * 0.28)},${f(b.y)}L${f(b.x)},${f(b.y)}`;
      const el = s('path', { d, class: `${e.sign < 0 ? 'neg' : ''}${g.nodes[e.to].x === 4 ? ' out' : ''}`, pathLength: dx > 30 && e.sign > 0 ? 1 : null, style: `--d:${g.nodes[e.from].x * 90}ms` });
      return el;
    });
    // Lit wires go on top.
    wires.append(...edgeEls.filter((_, k) => !path.has(g.edges[k].i)), ...edgeEls.filter((_, k) => path.has(g.edges[k].i)));
    const dotsG = s('g');
    nodeEls = g.nodes.map((n, i) => {
      const { x, y } = pos[i];
      const v = g.act[i];
      const chosen = n.layer === 'motor' && n.label === action;
      const el = s('g', { class: `fb-node${chosen ? ' chosen' : ''}${v < 0.02 ? ' off' : ''}` });
      if (n.x === 0) {
        const bh = Math.min(24, rowH - (tight ? 3 : 4));
        el.setAttribute('tabindex', 0);
        el.setAttribute('aria-label', `${SENSES[n.y]}: ${SENSE_TIPS[n.y]}`);
        el.append(s('path', { class: 'fb-chip', d: slab(0, y - bh / 2, x - 4, bh, 7) }),
          s('path', { class: 'fb-level', d: `M2,${f(y + bh / 2 - 3)}h${f((x - 14) * v)}v3H2z` }),
          s('path', { class: 'fb-dotn', d: diamond(x, y, 4 + v * 3) }),
          s('text', { x: x - 16, y: y + 4.5, 'text-anchor': 'end', text: SENSES[n.y] }));
      } else if (n.x === 4) {
        const bh = Math.min(32, inner / 5 - 8);
        const bw = right - 6;
        const gs = slim ? 11 : narrow ? 13 : 15;
        if (chosen) el.append(s('path', { class: 'fb-chip-back', d: slab(x + 3, y - bh / 2 + 5, bw, bh, 12) }));
        el.append(s('path', { class: 'fb-chip', d: slab(x - 2, y - bh / 2, bw, bh, 12) }),
          s('path', { class: 'fb-mglyph', d: MOVE_GLYPH[n.label], transform: `translate(${f(x + (slim ? 6 : 9))},${f(y - gs / 2)}) scale(${gs / 24})` }),
          s('text', { class: 'fb-mname', x: x + (slim ? 10 : 14) + gs, y: y + 5, text: MOVE[n.label] }));
      } else {
        el.append(s('path', { class: 'fb-dotn', d: diamond(x, y, 3.5 + Math.min(1, v * 1.4) * 4) }), s('circle', { cx: x, cy: y, r: 11, class: 'hit' }));
      }
      const on = () => { focus = i; paint(); onHover(i); };
      const off = () => { focus = -1; paint(); onHover(-1); };
      el.addEventListener('pointerenter', on);
      el.addEventListener('pointerleave', off);
      el.addEventListener('focus', on);
      el.addEventListener('blur', off);
      el.addEventListener('click', on);
      dotsG.append(el);
      return el;
    });
    svg.append(wires, dotsG);
    host.replaceChildren(svg);
    paint();
  });

  return {
    set(graph, move) { g = graph; action = move; focus = -1; path = activePath(g, move); redraw(); },
    focus(i) { focus = i; paint(); },
  };
}

/* ---------- Shared timeline: chips above, brain change below ---------- */

export function createTimeline(host, { onHover, onPick }) {
  let rows = [];
  let start = 0;
  let geo = null;
  let cursor = null;
  let dot = null;
  let bars = [];
  let shown = -1;

  const redraw = sized(host, (w, ht) => {
    if (!rows.length) { host.replaceChildren(); geo = null; return; }
    const L = 50;
    const R = 42;
    const axis = 24;
    const gap = 44;
    const plot = ht - axis - gap - 14;
    const chipH = Math.round(plot * 0.66);
    const barH = plot - chipH;
    const floor = 14 + chipH;
    const barTop = floor + gap;
    const n = rows.length;
    const span = w - L - R;
    const x0 = L + 10;
    const step = Math.min((span - 20) / Math.max(n, 6), 110);
    const x = (i) => x0 + step * (i + 0.5);

    const first = rows[0].stack - (rows[0].delta || 0);
    const vals = [first, ...rows.map((r) => r.stack)];
    const pad = (start || 1000) * 0.05;
    const t = ticks(Math.max(0, Math.min(...vals) - pad), Math.max(...vals) + pad, 3);
    const lo = t[0];
    const hi = t[t.length - 1];
    const y = (v) => floor - ((v - lo) / (hi - lo)) * chipH;

    const svg = s('svg', { viewBox: `0 0 ${w} ${ht}`, width: w, height: ht, 'aria-hidden': 'true' });
    svg.append(s('defs', {}, s('pattern', { id: 'fb-hatch', width: 8, height: 8, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(-35)' },
      s('rect', { class: 'fb-hatch', width: 3, height: 8 }))));
    for (const v of t) {
      svg.append(s('line', { class: 'fb-grid', x1: L, x2: w - R, y1: y(v), y2: y(v) }),
        s('text', { class: 'fb-tick', x: L - 8, y: y(v) + 4, 'text-anchor': 'end', text: num(v) }));
    }
    const line = `M${f(x0)},${f(y(first))}` + rows.map((r, i) => `L${f(x(i))},${f(y(r.stack))}`).join('');
    const area = `${line}L${f(x(n - 1))},${floor}L${f(x0)},${floor}Z`;
    svg.append(s('path', { d: area, class: 'fb-area' }), s('path', { d: area, fill: 'url(#fb-hatch)' }));
    if (start > lo && start < hi) {
      svg.append(s('line', { class: 'fb-base', x1: L, x2: w - R, y1: y(start), y2: y(start) }),
        s('text', { class: 'fb-tick fb-halo', x: w - 8, y: y(start) - 8, 'text-anchor': 'end', text: 'Start' }));
    }
    cursor = s('path', { class: 'fb-cursor', d: `M-3,6L5,6L4,${floor + 8}L-4,${floor + 8}ZM-4,${barTop - 4}L4,${barTop - 4}L3,${barTop + barH}L-5,${barTop + barH}Z` });
    svg.append(cursor, s('path', { d: line, class: 'fb-line-back', transform: 'translate(4,5)' }), s('path', { d: line, class: 'fb-line' }));
    if (step >= 16) {
      rows.forEach((r, i) => {
        if (!r.delta) return;
        const cx = x(i); const cy = y(r.stack);
        svg.append(s('path', r.delta > 0
          ? { class: 'fb-won', d: `M${f(cx)},${f(cy - 7)}l6,11h-12z` }
          : { class: 'fb-lost', d: `M${f(cx)},${f(cy + 7)}l6,-11h-12z` }));
      });
    }

    svg.append(s('text', { class: 'fb-col', x: L, y: barTop - 12, text: 'Brain change' }));
    const max = Math.max(0.6, ...rows.map((r) => r.rewire || 0));
    const bw = Math.max(2, Math.min(22, step * 0.62));
    const lean = Math.min(8, bw * 0.5);
    bars = rows.map((r, i) => {
      const v = r.rewire || 0;
      const bh = v > 0 ? Math.max(4, (v / max) * barH) : 3;
      const bx = x(i) - bw / 2; const by = barTop + barH;
      const k = (lean * bh) / Math.max(1, barH);
      const el = s('path', { class: v > 0 ? 'fb-col-bar' : 'fb-col-bar none', d: `M${f(bx)},${by}L${f(bx + k)},${f(by - bh + Math.min(6, bh / 3))}L${f(bx + bw + k)},${f(by - bh)}L${f(bx + bw)},${by}Z` });
      svg.append(el);
      return el;
    });
    const every = Math.max(1, Math.ceil((24 + 8 * handNo(rows[n - 1].handNumber).length) / step));
    rows.forEach((r, i) => {
      if ((n - 1 - i) % every) return;
      svg.append(s('text', { class: 'fb-tick', x: x(i), y: ht - 5, 'text-anchor': 'middle', text: handNo(r.handNumber) }));
    });
    svg.append(s('text', { class: 'fb-tick', x: L - 8, y: ht - 5, 'text-anchor': 'end', text: 'Hand' }));

    dot = s('path', { class: 'fb-dot', d: 'M0,-13L5,-4L13,-2L5,4L2,13L-4,5L-12,3L-5,-4Z' });
    svg.append(dot);
    host.replaceChildren(svg);
    geo = { x, y, at: (px) => Math.max(0, Math.min(n - 1, Math.floor((px - x0) / step))) };
    mark(shown);
  });

  function mark(i) {
    shown = i;
    if (!geo || !rows[i]) return;
    const cx = geo.x(i);
    cursor.setAttribute('transform', `translate(${f(cx)},0)`);
    dot.setAttribute('transform', `translate(${f(cx)},${f(geo.y(rows[i].stack))})`);
    bars.forEach((b, k) => b.classList.toggle('on', k === i));
  }

  const index = (e) => geo.at(e.clientX - host.getBoundingClientRect().left);
  host.addEventListener('pointermove', (e) => { if (geo && e.pointerType === 'mouse') onHover(index(e)); });
  host.addEventListener('pointerleave', () => onHover(-1));
  host.addEventListener('click', (e) => { if (geo) onPick(index(e)); });
  host.addEventListener('keydown', (e) => {
    const to = { ArrowLeft: shown - 1, ArrowRight: shown + 1, Home: 0, End: rows.length - 1 }[e.key];
    if (to == null || !rows.length) return;
    e.preventDefault();
    onPick(Math.max(0, Math.min(rows.length - 1, to)));
  });

  return {
    set(history, startStack) { rows = history; start = startStack; redraw(); },
    mark,
  };
}
