/** The fly brain panel: what a fly decided, how the signal ran, and a short view of how it has been playing. */

import { bindFling, originFrom, reducedMotion, showScrim } from './ux.js';
import { badge, button, card, gauge, h, heading, icon, moveGlyph, note, notice, ransom, text, trendGlyph } from './brain/parts.js';
import { createCircuit, createTimeline } from './brain/charts.js';
import * as W from './brain/words.js';

const TABS = [['decision', 'Decision'], ['brain', 'Brain'], ['learning', 'Learning']];
const panels = new WeakMap();
const plateOf = (id) => document.querySelector(`button[data-fly="${id}"]`) || document.querySelector(`[data-fly="${id}"]`);
const label = (btn, value) => text(btn.firstChild, value);

/** Plays the table forward until this empty state goes away or the panel closes. */
async function advance(event) {
  const btn = event.currentTarget;
  const root = btn.closest('.fly-brain');
  const empty = btn.closest('.fb-fill');
  const was = btn.textContent;
  const pane = empty.closest('.fb-pane');
  btn.disabled = true;
  label(btn, 'Playing…');
  const going = () => btn.isConnected && !empty.hidden && !pane.hidden && root.classList.contains('is-open');
  for (let idle = 0; going() && idle < 100;) {
    const next = ['[data-deal]', '[data-next]'].map((q) => document.querySelector(q)).find((b) => b && !b.disabled);
    if (next) { next.click(); idle = 0; } else idle++;
    await new Promise((r) => setTimeout(r, 120));
  }
  btn.disabled = false;
  label(btn, was);
}

/** Keeps the same notice across updates, so a running advance() carries on. */
function showEmpty(empty, title, body, action) {
  if (empty.dataset.title === title) return;
  empty.dataset.title = title;
  empty.replaceChildren(notice(title, body, [action, advance]));
}

function enter(el, dir = 0) {
  if (reducedMotion() || !el.animate) return;
  el.animate([{ opacity: 0, translate: dir ? `${dir * 28}px ${-dir * 8}px` : '0 10px' }, { opacity: 1, translate: '0 0' }],
    { duration: 260, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' });
}

const strip = (value, cls = '') => h('p', { class: `fb-strip ${cls}`.trim() }, h('span', { text: value }));

/* ---------- Decision ---------- */

function decisionTab() {
  const kicker = strip('');
  const said = h('span');
  const title = h('h3', {}, said);
  const sub = note('', 'fb-why');
  const group = (name, cls) => {
    const row = h('div');
    return { row, el: h('div', { class: `fb-hand ${cls}` }, row, h('span', { class: 'fb-cap', text: name })) };
  };
  const hole = group('Its cards', 'is-hole');
  const board = group('Table', 'is-board');
  const cards = h('div', { class: 'fb-cards' }, hole.el, board.el);
  const hand = note('', 'fb-handline');
  const chance = h('strong');
  const fill = h('i');
  const price = h('b');
  const meter = h('div', { class: 'fb-meter', role: 'img' }, fill, price);
  const priceNote = note('');
  const odds = h('div', { class: 'fb-odds' },
    h('div', { class: 'fb-burst' }, chance, h('span', { text: 'win chance' })),
    h('div', { class: 'fb-price' }, meter, priceNote));
  // Every move keeps its own row, so values change in place and nothing shifts.
  const rows = W.MOVES.map((move, i) => {
    const val = h('span', { class: 'fb-move-val' });
    const el = h('li', { class: 'fb-move', style: `--i:${i};--v:0` },
      moveGlyph(move), h('span', { class: 'fb-move-name', text: W.MOVE[move] }),
      h('em', { text: 'Picked' }), val, h('i', { class: 'fb-move-bar' }));
    return { move, val, el };
  });
  const moves = h('ul', { class: 'fb-moves' }, rows.map((r) => r.el));
  const aside = h('p', { class: 'fb-aside' });
  const circuitHost = h('div', { class: 'fb-circuit' });
  const circuit = createCircuit(circuitHost, (i) => text(aside, describe(i)));
  const body = h('div', { class: 'fb-decision' },
    h('div', { class: 'fb-verdict' }, kicker, title, sub),
    h('div', { class: 'fb-table' }, h('div', { class: 'fb-deal' }, cards, hand), odds),
    h('section', { class: 'fb-choices' }, heading('Chance of each move'), moves),
    h('section', { class: 'fb-path' }, heading('Signal path'), aside, circuitHost));
  const empty = h('div', { class: 'fb-fill' });
  const el = h('div', { class: 'fb-pane fb-pane--decision' }, empty, body);
  let g = null;
  let glyph = null;
  let glyphOf = '';

  function describe(i) {
    if (i < 0 || !g) return 'Point at a cell to see what it feeds';
    const n = g.nodes[i];
    return `${n.x === 0 ? W.SENSE_TIPS[n.y] : W.nodeName(n)}: ${W.pct(g.act[i])} active`;
  }

  function deal(row, list, slots) {
    const key = list.map((c) => `${c.rank}${c.suit}`).join();
    if (row.dataset.key === key) return;
    row.dataset.key = key;
    row.replaceChildren(...Array.from({ length: Math.max(slots, list.length) }, (_, i) => (list[i] ? card(list[i], i) : h('span', { class: 'fb-card is-empty', 'aria-hidden': 'true' }))));
  }

  function update(insp, graph) {
    const d = insp.decision;
    const s = insp.situation || {};
    body.hidden = !d?.action;
    empty.hidden = Boolean(d?.action);
    if (!d?.action) {
      showEmpty(empty, `${insp.name} hasn’t moved yet`, 'Its cards, odds, and the signal behind its choice will show up here.', 'Play until it moves');
      return;
    }
    g = graph;
    text(kicker.firstChild, W.when(d, s) || 'This move');
    const line = W.headline(d);
    if (glyphOf !== d.action) {
      glyph?.remove();
      glyph = moveGlyph(d.action);
      glyphOf = d.action;
      title.prepend(glyph);
    }
    text(said, line);
    // Rough width of the line in ems, so any headline shrinks to fit its badge.
    const ems = [...line].reduce((t, ch) => t + (/[a-z]/i.test(ch) ? 0.74 : /[0-9]/.test(ch) ? 0.62 : 0.34), 1.1);
    title.style.setProperty('--ems', ems.toFixed(2));
    text(sub, W.why(d, s));
    deal(hole.row, s.hole || [], 2);
    board.el.hidden = !(s.board?.length);
    deal(board.row, s.board || [], 5);
    text(hand, W.handLine(d) || (s.board?.length ? '' : 'No table cards yet'));

    const win = d.equityEstimate;
    const need = d.toCall > 0 ? d.potOdds : null;
    const ahead = need != null && win >= need;
    text(chance, W.pct(win));
    fill.style.setProperty('--v', W.clamp01(win));
    price.hidden = need == null;
    if (need != null) price.style.left = `${W.clamp01(need) * 100}%`;
    meter.setAttribute('aria-label', `Chance of winning ${W.pct(win)}${need == null ? '' : `, needs ${W.pct(need)}`}`);
    text(priceNote, need == null ? `Free to stay in. Pot is ${W.num(d.pot)}.` : `${ahead ? 'Ahead of' : 'Behind'} the price: needs ${W.pct(need)} to call ${W.num(d.toCall)}.`);
    const leans = Object.fromEntries(W.leans(d).map((r) => [r.move, r]));
    for (const r of rows) {
      const l = leans[r.move];
      const chosen = r.move === d.action;
      r.el.classList.toggle('is-chosen', chosen);
      r.el.classList.toggle('is-off', !l && !chosen);
      r.el.style.setProperty('--v', l ? l.share : 0);
      text(r.val, l ? W.pct(l.share) : chosen ? '' : 'N/A');
      if (l || chosen) r.val.removeAttribute('aria-label'); else r.val.setAttribute('aria-label', 'Not available');
    }
    text(aside, describe(-1));
    circuit.set(g, d.action);
  }
  return { el, update };
}

/* ---------- Brain ---------- */

function brainTab() {
  let view = null;
  let loading = false;
  let failed = false;
  let mode = 'signal';
  let insp = null;
  let g = null;
  let played = '';
  let current = -1;

  const host = h('div', { class: 'fb-gl' });
  const status = h('div', { class: 'fb-fill fb-over' });
  const capTitle = h('strong');
  const capBody = h('span');
  const caption = h('p', { class: 'fb-caption', 'aria-live': 'polite' }, capTitle, capBody);
  const credit = h('p', { class: 'fb-credit' }, h('a', { href: new URL('../../assets/brain/CREDITS.md', import.meta.url).href, target: '_blank', rel: 'noopener', text: 'Anatomy: JFRC2 and BANC, CC BY 4.0' }));
  const tools = h('div', { class: 'fb-tools', hidden: true },
    button('+', () => view?.zoom(0.8), 'fb-icon', { 'aria-label': 'Zoom in' }),
    button('−', () => view?.zoom(1.25), 'fb-icon', { 'aria-label': 'Zoom out' }),
    button(icon('M12 4a8 8 0 1 1-7.7 10h3.2A5 5 0 1 0 12 7v4L5 5.5 12 0z'), () => view?.reset(), 'fb-icon', { 'aria-label': 'Reset view', 'data-tip': 'Reset view' }));
  const modes = [['signal', 'This move'], ['change', 'What changed']].map(([key, name], i) => button(name, () => setMode(key), 'fb-seg', { 'data-mode': key, style: `--i:${i}` }));
  const replay = button([icon('M6 3l15 9-15 9z'), 'Replay'], () => view?.play(), 'fb-btn fb-primary');
  const steps = W.LAYERS.map((l, i) => button([h('i', { 'aria-hidden': 'true' }), h('span', { class: 'fb-step-name', text: l.name })], () => view?.hold(current === i ? -1 : i), 'fb-step'));
  const timeline = h('div', { class: 'fb-steps' }, replay, h('div', { class: 'fb-track', role: 'group', 'aria-label': 'Signal timeline' }, steps));
  const legend = h('p', { class: 'fb-legend' },
    h('span', { class: 'up' }, trendGlyph('up'), h('i'), 'Stronger'),
    h('span', { class: 'down' }, trendGlyph('down'), h('i'), 'Weaker'));
  const stage = h('div', { class: 'fb-stage' }, host, status, h('div', { class: 'fb-segs', role: 'group', 'aria-label': 'Show' }, modes), tools, caption);
  const moods = h('ul', { class: 'fb-moods' });
  const change = h('div', { class: 'fb-change' });
  const el = h('div', { class: 'fb-pane' },
    h('div', { class: 'fb-brain' },
      h('div', { class: 'fb-brain-main' }, stage, h('div', { class: 'fb-under-stage' }, timeline, legend)),
      h('aside', { class: 'fb-brain-side' }, heading('Mood'), moods, heading('Last hand'), change, credit)));

  const record = () => W.defaultRecord(insp?.learning?.recent);
  const tell = (a, b = '') => { text(capTitle, a); text(capBody, b); };

  function say(i, playing) {
    current = i;
    steps.forEach((b, k) => {
      b.classList.toggle('on', k === i);
      b.classList.toggle('past', playing && k < i);
      b.setAttribute('aria-pressed', String(k === i));
    });
    if (!insp) return;
    const d = insp.decision;
    if (mode === 'change') {
      const r = record();
      if (!r) tell('No changes yet', 'Connections light up once a hand changes them.');
      else if (r.rewire > 0) tell(`${W.changeWord(r.rewire)} rewiring`, `after hand ${W.handNo(r.handNumber)}`);
      else tell('No rewiring', `after hand ${W.handNo(r.handNumber)}`);
    } else if (!d?.action) tell('Resting', 'until its first move');
    else if (i >= 0 && i < 4) tell(W.LAYERS[i].name, W.LAYERS[i].does);
    else tell(W.headline(d), W.when(d, insp.situation || {}));
  }

  function setMode(next) {
    if (next === mode) return;
    mode = next;
    paint();
    if (mode === 'signal' && insp?.decision?.action) view?.play();
    else view?.hold(-1);
  }

  function paint() {
    if (!insp) return;
    modes.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)));
    timeline.hidden = mode !== 'signal';
    legend.hidden = mode !== 'change' || !(record()?.rewire > 0);
    const live = Boolean(insp.decision?.action) && !failed;
    [replay, ...steps].forEach((b) => { b.disabled = !live; });
    const mood = W.MOODS.map((m) => (Number.isFinite(insp.neuromodulators?.[m.key]) ? W.moodPos(insp.neuromodulators[m.key]) : 0.5));
    const chosen = W.MOVES.indexOf(insp.decision?.action);
    view?.set({ g, chosen: chosen < 0 ? -1 : 40 + chosen, mood, changes: W.shiftsOf(record()), view: mode, legal: insp.decision?.legal });
    say(current, false);
  }

  function autoplay() {
    if (!view || !insp || el.hidden || mode !== 'signal') return;
    // A live decision and the same decision once made count as one, so the signal plays once.
    const d = insp.decision;
    const key = `${insp.id}|${(insp.policyCompare?.decisions || 0) + (d?.live ? 1 : 0)}|${d?.action || ''}`;
    if (key === played) return;
    played = key;
    if (d?.action) view.play(); else view.hold(-1);
  }

  async function load() {
    if (view || loading) return;
    loading = true;
    failed = false;
    status.replaceChildren(strip('Opening the brain…'));
    status.hidden = false;
    try {
      const { createBrainView } = await import('./brain/view3d.js');
      view = await createBrainView(host, { onStep: say });
      status.hidden = true;
      tools.hidden = false;
      view.setActive(!el.hidden);
      paint();
      autoplay();
      if (el.hidden) view.compile();
    } catch (error) {
      console.warn('3D brain failed to load', error);
      failed = true;
      tools.hidden = true;
      status.replaceChildren(notice('The 3D brain couldn’t load', 'Check your connection and that hardware acceleration is on.', ['Try again', load]));
      paint();
    } finally {
      loading = false;
    }
  }

  function update(next, graph) {
    if (insp?.id !== next.id) { played = ''; mode = 'signal'; current = -1; }
    insp = next;
    g = graph;
    moods.replaceChildren(...W.MOODS.map((m, i) => {
      const v = insp.neuromodulators?.[m.key];
      const word = W.moodWord(m, v);
      return h('li', { class: 'fb-mood', 'data-tip': m.tip, tabindex: 0, style: `--i:${i}` },
        h('span', { class: 'fb-mood-name', text: m.name }),
        h('span', { class: 'fb-mood-word', text: word }),
        gauge(Number.isFinite(v) ? W.moodPos(v) : null, { count: 9, mark: 0.5, label: `${m.name}: ${word}` }));
    }));
    const r = record();
    if (!r) change.replaceChildren(note('After a hand, you’ll see what it learned.'));
    else {
      const l = W.lessonOf(r, insp);
      change.replaceChildren(
        h('div', { class: 'fb-stat' }, h('strong', { text: W.signed(r.chipsDelta) }), h('span', { text: `chips in hand ${W.handNo(r.handNumber)}` })),
        note(l.changes.length ? `Now a little ${W.list(l.changes.slice(0, 2))}.` : 'Its way of playing stayed the same.'));
    }
    paint();
    if (!el.hidden) autoplay();
  }

  return {
    el, update,
    changes() { setMode('change'); },
    /** Load and compile before the tab is opened, so opening it doesn't stall. */
    warm: load,
    show(on) {
      if (on) { load(); view?.setActive(true); if (insp) autoplay(); } else view?.setActive(false);
    },
  };
}

/* ---------- Learning ---------- */

function learningTab(openChanges) {
  let insp = null;
  let rows = [];
  let pinned = null;

  const kicker = strip('');
  const delta = h('strong');
  const headline = h('h3');
  const blurb = note('', 'fb-why');
  const readout = h('p', { class: 'fb-readout' });
  const chartHost = h('div', { class: 'fb-chart', tabindex: 0, role: 'slider', 'aria-label': 'Hand' });
  const pick = (i) => { pinned = rows[Math.max(0, Math.min(rows.length - 1, i))]?.handNumber ?? null; sync(); };
  const chart = createTimeline(chartHost, { onHover: (i) => point(i < 0 ? pickedIndex() : i), onPick: pick });
  const traits = h('ul', { class: 'fb-traits' });
  const prev = button(icon('M16 3l3 3-6 6 6 6-3 3-9-9z'), () => pick(pickedIndex() - 1), 'fb-icon', { 'aria-label': 'Previous hand' });
  const next = button(icon('M8 3L5 6l6 6-6 6 3 3 9-9z'), () => pick(pickedIndex() + 1), 'fb-icon', { 'aria-label': 'Next hand' });
  const latest = button('Latest', () => { pinned = null; sync(); }, 'fb-btn');
  const see = button('See it in the brain', () => openChanges(), 'fb-btn fb-primary');
  const body = h('div', { class: 'fb-learn' },
    h('div', { class: 'fb-result' }, kicker, delta, headline, blurb, see),
    h('section', { class: 'fb-history' }, heading('Chips over time'), readout, chartHost,
      h('div', { class: 'fb-pager' }, prev, next, latest,
        h('span', { class: 'fb-key' }, h('span', {}, trendGlyph('up'), 'Won'), h('span', {}, trendGlyph('down'), 'Lost')))),
    h('section', { class: 'fb-traits-box' }, heading('Style since the start'), traits));
  const empty = h('div', { class: 'fb-fill' });
  const el = h('div', { class: 'fb-pane' }, empty, body);

  const recent = () => insp.learning?.recent || [];
  const picked = () => recent().find((r) => r.handNumber === pinned) || W.defaultRecord(recent());
  const pickedIndex = () => {
    const i = rows.findIndex((r) => r.handNumber === picked()?.handNumber);
    return i < 0 ? rows.length - 1 : i;
  };

  function point(i) {
    const r = rows[i];
    if (!r) return;
    chart.mark(i);
    const change = W.changeWord(r.rewire).toLowerCase();
    chartHost.setAttribute('aria-valuenow', i + 1);
    chartHost.setAttribute('aria-valuetext', `Hand ${W.handNo(r.handNumber)}: ${W.num(r.stack)} chips, ${W.signed(r.delta)}, brain change ${change}`);
    readout.replaceChildren(h('b', { text: `Hand ${W.handNo(r.handNumber)}` }), h('span', { text: `${W.num(r.stack)} chips (${W.signed(r.delta)})` }),
      h('span', { text: `Brain change: ${change}` }));
  }

  function sync() {
    if (!rows.length) return;
    const i = pickedIndex();
    const usual = W.defaultRecord(recent())?.handNumber;
    latest.hidden = pinned == null || pinned === usual;
    prev.disabled = i <= 0;
    next.disabled = i >= rows.length - 1;
    point(i);
    const r = picked();
    if (!r) return;
    const l = W.lessonOf(r, insp);
    see.hidden = !(r.rewire > 0 && r.handNumber === usual);
    text(kicker.firstChild, `Hand ${W.handNo(r.handNumber)}`);
    text(delta, W.signed(r.chipsDelta));
    delta.classList.toggle('is-loss', r.chipsDelta < 0);
    text(headline, l.result);
    text(blurb, W.lessonLine(l));
  }

  function update(nextInsp) {
    if (insp?.id !== nextInsp.id) pinned = null;
    insp = nextInsp;
    rows = insp.profile?.history || [];
    if (pinned != null && !rows.some((r) => r.handNumber === pinned)) pinned = null;
    body.hidden = !rows.length;
    empty.hidden = Boolean(rows.length);
    if (!rows.length) {
      showEmpty(empty, `${insp.name} hasn’t finished a hand`, 'Chips and how its style shifts will show up here.', 'Finish this hand');
      return;
    }
    chartHost.setAttribute('aria-valuemin', 1);
    chartHost.setAttribute('aria-valuemax', rows.length);
    chart.set(rows, insp.profile.startStack);
    traits.replaceChildren(...W.traitRows(insp).map((r, i) => h('li', { class: 'fb-trait', style: `--i:${i}`, tabindex: 0, 'data-tip': `${W.TRAIT_TIPS[r.key] || r.name}: ${W.pct(r.before)} at the start, ${W.pct(r.after)} now` },
      h('span', { class: 'fb-mood-name', text: r.name }),
      h('span', { class: 'fb-trend' }, trendGlyph(W.trendOf(r)), W.traitChange(r)),
      gauge(r.after, { count: 12, mark: r.before, label: `${r.name}: ${W.pct(r.before)} at the start, ${W.pct(r.after)} now` }))));
    sync();
  }

  return { el, update };
}

/* ---------- Panel ---------- */

export function createBrainPanel(container) {
  if (!container) throw new Error('createBrainPanel needs a container');
  const tabs = { decision: decisionTab(), brain: brainTab(), learning: learningTab(() => { select('brain'); tabs.brain.changes(); }) };
  const mark = h('span', { class: 'fb-mark' });
  const name = h('h2');
  const style = h('span', { class: 'fb-style' });
  const alert = h('span', { class: 'fb-alert', hidden: true });
  const tabBtns = TABS.map(([key, title], i) => button([h('small', { 'aria-hidden': 'true', text: `0${i + 1}` }), title], () => select(key), 'fb-tab',
    { role: 'tab', id: `fb-tab-${key}`, 'aria-controls': `fb-pane-${key}`, style: `--i:${i}` }));
  const tablist = h('div', { class: 'fb-tabs', role: 'tablist', 'aria-label': 'Fly' }, tabBtns);
  const close = button(icon('M4 2l8 7 9-8 1 4-7 7 8 9-4 1-7-7-9 8-1-4 7-7-8-9z'), () => hideBrain(root), 'fb-close', { 'aria-label': 'Close', 'data-tip': 'Close (Esc)' });
  const who = h('div', { class: 'fb-who' }, name, h('div', { class: 'fb-sub' }, mark, style, alert));
  const head = h('header', { class: 'fb-head' }, who, tablist);
  const failure = h('div', { class: 'fb-fill fb-over', hidden: true });
  TABS.forEach(([key]) => {
    Object.assign(tabs[key].el, { id: `fb-pane-${key}`, hidden: true });
    tabs[key].el.setAttribute('role', 'tabpanel');
    tabs[key].el.setAttribute('aria-labelledby', `fb-tab-${key}`);
  });
  const stage = h('div', { class: 'fb-body' }, TABS.map(([k]) => tabs[k].el), failure);
  const root = h('section', { class: 'fly-brain', role: 'dialog', 'aria-label': 'Fly brain', hidden: true, tabindex: -1 },
    h('div', { class: 'fb-frame', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')), head, stage, close);
  container.append(root);

  const warm = () => { if (rec.open) { render('brain'); tabs.brain.warm(); } };
  const rec = { root, warm, tab: 'decision', insp: null, graph: null, dirty: new Set(), open: false, timer: 0, back: null, select, render };
  panels.set(root, rec);

  function render(key) {
    if (!rec.insp || !rec.dirty.has(key)) return;
    rec.dirty.delete(key);
    try {
      failure.hidden = true;
      tabs[key].update(rec.insp, rec.graph);
    } catch (error) {
      console.warn('Brain panel failed to draw', error);
      failure.hidden = false;
      failure.replaceChildren(notice('This view couldn’t be drawn', 'The game is still running.', ['Try again', () => { rec.dirty.add(key); render(key); }]));
    }
  }

  function select(key) {
    const order = TABS.map(([k]) => k);
    const dir = Math.sign(order.indexOf(key) - order.indexOf(rec.tab));
    rec.tab = key;
    order.forEach((k, i) => {
      const on = k === key;
      tabBtns[i].setAttribute('aria-selected', String(on));
      tabBtns[i].tabIndex = on ? 0 : -1;
      tabs[k].el.hidden = !on;
      if (!on) tabs[k].show?.(false);
    });
    render(key);
    if (rec.open) tabs[key].show?.(true);
    root.dataset.tab = key;
    if (dir) enter(tabs[key].el, dir);
  }

  rec.paintHead = (insp, changed) => {
    const called = insp.name || 'Fly';
    if (changed || name.getAttribute('aria-label') !== called) {
      mark.replaceChildren(badge(insp.accessory));
      name.replaceChildren(...ransom(called));
      name.setAttribute('aria-label', called);
      name.style.setProperty('--n', Math.max(4, [...called].length));
      root.setAttribute('aria-label', `${called}’s brain`);
    }
    text(style, insp.playstyle?.label || '');
    const u = W.urgency(insp);
    alert.hidden = !u;
    text(alert, u);
  };
  rec.pause = () => tabs[rec.tab].show?.(false);

  tablist.addEventListener('keydown', (e) => {
    const i = TABS.findIndex(([k]) => k === rec.tab);
    const to = { ArrowRight: (i + 1) % 3, ArrowLeft: (i + 2) % 3, ArrowDown: (i + 1) % 3, ArrowUp: (i + 2) % 3, Home: 0, End: 2 }[e.key];
    if (to == null) return;
    e.preventDefault();
    select(TABS[to][0]);
    tabBtns[to].focus();
  });
  bindFling(who, { axis: 'y', sign: 1, onClose: () => hideBrain(root) });
  select('decision');
  return root;
}

export function showBrain(panel, inspection) {
  const rec = panels.get(panel);
  if (!rec || !inspection) return;
  const changed = rec.insp?.id !== inspection.id;
  rec.insp = inspection;
  rec.graph = W.graphOf(inspection);
  TABS.forEach(([k]) => rec.dirty.add(k));
  rec.paintHead(inspection, changed);
  if (rec.open) { rec.render(rec.tab); return; }

  rec.open = true;
  clearTimeout(rec.timer);
  const { root } = rec;
  rec.back = document.activeElement;
  const dock = document.querySelector('.dock');
  // The panel keeps its size while open. It only makes room when the dock grows into it.
  let held = 0;
  let tall = window.innerHeight;
  const fit = () => {
    const want = dock ? Math.min(Math.round(window.innerHeight - dock.getBoundingClientRect().top), Math.round(window.innerHeight * 0.4)) : 0;
    if (window.innerHeight !== tall) { tall = window.innerHeight; held = 0; }
    if (want <= held + 8 && held) return;
    held = want;
    document.documentElement.style.setProperty('--dock', `${held}px`);
  };
  fit();
  rec.watch?.disconnect();
  if (dock) { rec.watch = new ResizeObserver(fit); rec.watch.observe(dock); }
  root.hidden = false;
  root.classList.remove('is-closing');
  const source = plateOf(inspection.id);
  if (source) originFrom(root, source);
  void root.offsetWidth;
  root.classList.add('is-open');
  const scrim = showScrim(true);
  scrim.onclick = () => hideBrain(root);
  rec.select(rec.tab);
  // Once the opening animation is done.
  setTimeout(rec.warm, 400);
  const target = rec.back?.matches?.(':focus-visible') ? root.querySelector('.fb-tab[aria-selected="true"]') : root;
  target.focus({ preventScroll: true });
}

export function hideBrain(panel) {
  const rec = panels.get(panel);
  if (!rec?.open) return;
  rec.open = false;
  rec.pause();
  rec.watch?.disconnect();
  const { root } = rec;
  root.classList.add('is-closing');
  root.classList.remove('is-open');
  showScrim(false);
  const back = plateOf(rec.insp?.id) || rec.back;
  if (root.contains(document.activeElement)) back?.focus?.({ preventScroll: true });
  rec.timer = setTimeout(() => {
    if (rec.open) return;
    root.hidden = true;
    root.classList.remove('is-closing');
  }, reducedMotion() ? 0 : 150);
}
