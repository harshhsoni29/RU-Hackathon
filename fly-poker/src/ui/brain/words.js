/** Turns a fly inspection into plain words and numbers. No DOM here, so it runs in tests. */

export const MOVES = ['fold', 'check', 'call', 'bet', 'raise'];
export const MOVE = { fold: 'Fold', check: 'Check', call: 'Call', bet: 'Bet', raise: 'Raise' };
export const DOING = { fold: 'folding', check: 'checking', call: 'calling', bet: 'betting', raise: 'raising' };
/** One outline per move, in a 24×24 box, so moves differ by shape as well as name. */
export const MOVE_GLYPH = {
  fold: 'M5 2l7 7 7-7 3 3-7 7 7 7-3 3-7-7-7 7-3-3 7-7-7-7z',
  check: 'M2 13l4-4 4 4L19 4l4 4-13 13z',
  call: 'M3 5h18v5H3zM3 14h18v5H3z',
  bet: 'M12 2l10 11h-6v9H8v-9H2z',
  raise: 'M12 1l10 10h-6l-4-4-4 4H2zM12 11l10 10h-6l-4-4-4 4H2z',
};
const DID = { fold: 'Folded', check: 'Checked', call: 'Called', bet: 'Bet', raise: 'Raised' };
const STREET = { preflop: 'before the flop', flop: 'on the flop', turn: 'on the turn', river: 'on the river' };

export const LAYERS = [
  { key: 'sensory', name: 'Eyes', does: 'takes in the cards and the bets' },
  { key: 'kenyon', name: 'Memory', does: 'weighs this spot using what it has learned' },
  { key: 'central', name: 'Center', does: 'balances the signals against each other' },
  { key: 'descending', name: 'Nerve cord', does: 'carries the choice toward the body' },
  { key: 'motor', name: 'Move', does: 'makes the move' },
];

/** Chart labels, in sensory order. Keep each to 16 characters. */
export const SENSES = [
  'Hand strength', 'Cost to call', 'Chips in reserve', 'Late in the hand', 'Acts last', 'Stack at stake',
  'Table card risk', 'Could improve', 'Rivals bet hard', 'Rivals stay in', 'Chips committed', 'Good bluff spot',
];

/** What each sense actually measures, for hover and the circuit readout. */
export const SENSE_TIPS = [
  'How strong this hand is',
  'Share of the pot needed to call',
  'Chips left compared with the pot',
  'How far the hand has gone',
  'Acts after the others still in',
  'Share of remaining chips needed to call',
  'How dangerous the table cards are',
  'Chance to improve on later cards',
  'How often rivals bet and raise',
  'How often rivals play a hand',
  'Share of the pot already put in',
  'A cheap spot to bluff in position',
];

export const MOODS = [
  { key: 'octopamine', name: 'Energy', low: 'Calm', high: 'Fired up', tip: 'More energy nudges it toward betting and raising.' },
  { key: 'reward', name: 'Confidence', low: 'Shaken', high: 'On a roll', tip: 'More confidence nudges it toward calling and betting.' },
  { key: 'punishment', name: 'Wariness', low: 'Relaxed', high: 'Stung', tip: 'More wariness nudges it toward folding.' },
];

const known = Number.isFinite;
export const clamp01 = (v) => (known(v) ? Math.max(0, Math.min(1, v)) : 0);
export const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);

const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const whole = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0, useGrouping: false });

/** 1,250 up to five digits, then 125K. Unknown values are a dash. */
export function num(v) {
  if (!known(v)) return '—';
  return Math.abs(v) >= 100000 ? compact.format(v) : whole.format(v);
}
/** Hand numbers stay exact so neighbouring hands never look alike. */
export const handNo = (v) => (known(v) ? whole.format(v) : '—');
export function signed(v) {
  if (!known(v)) return '—';
  if (Math.round(v) === 0) return '0';
  return `${v > 0 ? '+' : '−'}${num(Math.abs(v))}`;
}
export const pct = (v) => (known(v) ? `${Math.round(clamp01(v) * 100)}%` : '—');
export const plural = (n, one, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;

export function list(items) {
  if (items.length < 2) return items[0] || '';
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/* ---------- Decision ---------- */

export function headline(d) {
  if (!d?.action) return 'No move yet';
  const verb = d.live ? `About to ${d.action}` : DID[d.action] || capital(d.action);
  if (d.allIn) return `${d.live ? 'About to go' : 'Went'} all-in${d.amount > 0 ? ` for ${num(d.amount)}` : ''}`;
  if (d.action === 'raise' && known(d.raiseTo)) return `${verb} to ${num(d.raiseTo)}`;
  if (d.amount > 0) return `${verb} ${num(d.amount)}`;
  return verb;
}

export function when(d, s = {}) {
  const bits = [];
  if (known(s.handNumber)) bits.push(`Hand ${handNo(s.handNumber)}`);
  if (STREET[d?.street]) bits.push(bits.length ? STREET[d.street] : capital(STREET[d.street]));
  return bits.join(', ');
}

const DRAWS = [
  [/flush draw/, 'one card from a flush'],
  [/open-ended straight draw/, 'close to a straight'],
  [/gutshot/, 'needs one exact card for a straight'],
  [/two overcards/, 'two high cards'],
];

export function handLine(d) {
  if (!d) return '';
  const name = d.street !== 'preflop' && d.handName ? capital(String(d.handName)) : '';
  const reasons = (d.reasons || []).join(' ');
  const draws = DRAWS.filter(([re]) => re.test(reasons)).map(([, words]) => words);
  return [name, ...draws].filter(Boolean).join(', ');
}

/** Share of the lean for each legal move, in table order. */
export function leans(d) {
  const legal = MOVES.filter((m) => (d?.legal || []).includes(m) && known(d.logits?.[m]) && d.logits[m] > -1e8);
  if (!legal.length) return [];
  const top = Math.max(...legal.map((m) => d.logits[m]));
  const e = legal.map((m) => Math.exp(d.logits[m] - top));
  const sum = e.reduce((a, b) => a + b, 0);
  return legal.map((move, i) => ({ move, share: e[i] / sum, chosen: move === d.action }));
}

const STYLE_WHY = [
  [/inside the preflop-raise range/, 'These cards are among the ones it raises with.'],
  [/outside the raise range/, 'These cards aren’t strong enough for it to raise.'],
  [/inside VPIP/, 'It likes to play these cards without raising.'],
  [/outside VPIP/, 'It doesn’t usually play cards like these.'],
  [/inside the 4-bet range|inside the 3-bet range/, 'These cards are strong enough to raise back.'],
  [/inside the continue range|inside the calling range/, 'These cards are good enough to stay in.'],
  [/outside the continue range|outside the calling range/, 'These cards aren’t good enough to face that raise.'],
  [/Strong made hand/, 'It has a strong hand and wants to win more chips.'],
  [/Medium hand/, 'It has a middling hand.'],
  [/Weak hand/, 'Its hand is weak, so a bet would be a bluff.'],
  [/Equity clears the bet/, 'Its hand is well ahead of the price.'],
  [/Close spot/, 'It’s a close call, so its temperament decides.'],
  [/behind the price/, 'Its hand is behind the price.'],
];

/** One or two sentences on why this move. */
export function why(d, s = {}) {
  if (!d?.action) return '';
  const reasons = (d.reasons || []).map(String);
  const all = reasons.join('\n');
  const out = [];
  const hit = STYLE_WHY.find(([re]) => re.test(all));
  if (hit) out.push(hit[1]);
  const copy = all.match(/^Copying (.+)'s (\w+)/m);
  const follow = all.match(/^Following (.+)'s style/m);
  const rows = leans(d);
  const mine = rows.find((r) => r.chosen);
  const other = rows.filter((r) => !r.chosen).sort((a, b) => b.share - a.share)[0];
  if (copy) out.push(`It’s copying ${copy[1]}, who chose to ${copy[2]}.`);
  else if (follow) out.push(`It’s playing like ${follow[1]} this hand.`);
  else if (mine && other && mine.share - other.share < 0.12) out.push(`It nearly chose ${DOING[other.move]}.`);
  else if (/Large bet/.test(all) && s.facing) out.push(`${s.facing} made a big bet.`);
  return out.join(' ');
}

export function urgency(insp) {
  const d = insp?.decision;
  if (!known(insp?.stack)) return '';
  if (d?.allIn && insp.situation?.current !== false && (insp.stack > 0 || d.live)) return 'All-in';
  if (insp.stack <= 0) return 'Out of chips';
  if (insp.stack < 10 * (insp.bigBlind || 10)) return 'Short stack';
  return '';
}

/* ---------- Circuit ---------- */

/** Indexed graph. Built once per inspection. */
export function graphOf(insp) {
  const nodes = insp?.nodes || [];
  const index = new Map(nodes.map((n, i) => [n.id, i]));
  const act = nodes.map((_, i) => clamp01(insp.activity?.[i]));
  const edges = (insp?.edges || []).map((e, i) => ({
    i, from: index.get(e.from), to: index.get(e.to), sign: e.sign < 0 ? -1 : 1,
    gain: e.gain ?? 1, start: e.start ?? e.gain ?? 1,
  })).filter((e) => e.from != null && e.to != null);
  return { nodes, act, edges };
}

/** The few strongest connections that carried this decision, traced back from the chosen move. */
export function activePath(g, action) {
  const target = g.nodes.findIndex((n) => n.layer === 'motor' && n.label === action);
  const path = new Set();
  if (target < 0) return path;
  const flow = (e) => g.act[e.from] * e.gain * (g.nodes[e.to].x - g.nodes[e.from].x > 1 ? 0.3 : 1);
  const into = (to, k) => g.edges
    .filter((e) => e.to === to && e.sign > 0 && g.nodes[e.from].x < g.nodes[to].x && flow(e) > 0.01)
    .sort((a, b) => flow(b) - flow(a)).slice(0, k);
  const walk = (to, k, depth) => {
    if (depth > 5) return;
    for (const e of into(to, k)) {
      if (path.has(e.i)) continue;
      path.add(e.i);
      walk(e.from, depth === 0 ? 2 : 1, depth + 1);
    }
  };
  walk(target, 3, 0);
  return path;
}

/** Plain name for any node of the circuit. */
export function nodeName(n) {
  if (!n) return 'Signal';
  if (n.x === 0) return SENSES[n.y] || n.label;
  if (n.x === 4) return MOVE[n.label] || n.label;
  return ['', 'Memory cell', /inhibitory/.test(n.label) ? 'Braking cell' : 'Center cell', 'Nerve cord cell'][n.x] || n.label;
}

/** How many segments of a gauge to fill. Any real value fills at least one. */
export function pips(v, count = 10) {
  const k = clamp01(v);
  return k <= 0 ? 0 : Math.max(1, Math.round(k * count));
}

/* ---------- Learning ---------- */

/** Connection changes from one hand: Map of edge index to signed change. */
export function shiftsOf(record) {
  const out = new Map();
  const flat = record?.shifts || [];
  for (let i = 0; i + 1 < flat.length; i += 2) out.set(flat[i], flat[i + 1]);
  return out;
}

export function changeWord(v) {
  if (!known(v)) return '—';
  if (v <= 0) return 'None';
  if (v < 0.15) return 'Slight';
  if (v < 0.6) return 'Moderate';
  return 'Large';
}

const TRAITS = {
  aggression: ['Aggression', 'more aggressive', 'less aggressive'],
  bluff: ['Bluffing', 'more willing to bluff', 'less willing to bluff'],
  foldToPressure: ['Folds to bets', 'quicker to fold under pressure', 'slower to fold under pressure'],
  copyStrength: ['Copies others', 'more likely to copy moves', 'less likely to copy moves'],
};
export const TRAIT_TIPS = {
  aggression: 'How hard it pushes with bets and raises',
  bluff: 'How often it bets with a weak hand',
  foldToPressure: 'How readily it folds when rivals bet or raise',
  copyStrength: 'How closely it copies another fly',
};
const READS = {
  vpip: ['plays more hands', 'plays fewer hands'],
  pfr: ['raises early more often', 'raises early less often'],
  aggression: ['is pushier', 'is less pushy'],
  foldRate: ['folds more often', 'folds less often'],
};

/** Structured lesson for one hand. */
export function lessonOf(record, insp = {}) {
  const name = insp.name || 'This fly';
  const rivals = insp.opponentModel || {};
  const who = (id) => rivals[id]?.name || capital(String(id));
  const deltas = record?.deltas || [];
  const chips = record?.chipsDelta ?? 0;
  const mimic = Boolean(insp.mimic);
  const changes = [];
  if (record?.habit && DOING[record.habit] && Math.abs(record.lean || 0) > 1e-6 && record.rewire >= 0.15) {
    changes.push(record.lean > 0 ? `more inclined to ${record.habit}` : `less inclined to ${record.habit}`);
  }
  for (const d of deltas) {
    if (!TRAITS[d.parameter]) continue;
    if (mimic && d.parameter !== 'copyStrength') continue; // a copycat plays with borrowed style
    changes.push(TRAITS[d.parameter][d.delta > 0 ? 1 : 2]);
  }
  const followed = String(record?.summary || '').match(/^Followed (.+?) ·/)?.[1] || null;
  const follow = deltas.filter((d) => d.parameter.startsWith('follow.') && Math.abs(d.delta) >= 0.01)
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))[0];
  const read = deltas.filter((d) => d.parameter.startsWith('opp.') && Math.abs(d.delta) >= 0.005)
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))[0];
  const pressure = deltas.map((d) => String(d.why).match(/while (.+) bet or raised/)?.[1]).find(Boolean);
  const bluff = deltas.find((d) => d.parameter === 'bluff');

  const result = chips > 0 ? `${name} won ${num(chips)} chips` : chips < 0 ? `${name} lost ${num(-chips)} chips` : `${name} sat this hand out`;
  const cause = pressure ? `after calling ${pressure}’s bets` : bluff ? (chips > 0 ? 'with a bluff' : 'on a bluff') : '';
  const extra = [];
  if (follow) extra.push(`is ${follow.delta > 0 ? 'more' : 'less'} likely to follow ${who(follow.parameter.slice(7))}`);
  let noticed = '';
  if (read) {
    const [, id, stat] = read.parameter.split('.');
    if (READS[stat]) noticed = `${who(id)} ${READS[stat][read.delta > 0 ? 0 : 1]} than it thought`;
  }
  return { name, chips, result, cause, followed, changes: [...changes, ...extra], noticed, record };
}

/** What a hand taught, to sit under its headline. */
export function lessonLine(l) {
  const out = [];
  if (l.cause) out.push(`${l.chips < 0 ? 'Lost' : 'Won'} ${l.cause}.`);
  if (l.followed) out.push(`Followed ${l.followed}’s lead.`);
  if (l.changes.length) out.push(`It’s now a little ${list(l.changes.slice(0, 3))}.`);
  else if (l.noticed) out.push(`It noticed that ${l.noticed}.`);
  else out.push('Nothing in its play changed.');
  return out.join(' ');
}

/** The hand to explain by default: the latest one that taught it something. */
export function defaultRecord(recent = []) {
  return recent.find((r) => r.chipsDelta) || recent[0] || null;
}

/** Before-and-after rows for the traits that can be learned. */
export function traitRows(insp) {
  const base = insp?.playstyle?.base || {};
  const now = insp?.playstyle?.current || {};
  if (insp?.mimic) return [{ key: 'copyStrength', name: TRAITS.copyStrength[0], before: 0.5, after: insp.mimic.copyStrength }];
  const agg = (v) => (known(v) ? v / (v + 1.5) : null);
  return [
    { key: 'aggression', name: TRAITS.aggression[0], before: agg(base.aggression), after: agg(now.aggression) },
    { key: 'bluff', name: TRAITS.bluff[0], before: base.bluff, after: now.bluff },
    { key: 'foldToPressure', name: TRAITS.foldToPressure[0], before: base.foldToPressure, after: now.foldToPressure },
  ];
}

export function traitChange(row) {
  if (!known(row.before) || !known(row.after)) return '—';
  const d = (row.after - row.before) * 100;
  if (Math.abs(d) < 0.05) return 'Same';
  const size = Math.abs(d) < 1 ? '<1' : Math.round(Math.abs(d));
  return `${d > 0 ? 'Up' : 'Down'} ${size}`;
}

export function trendOf(row) {
  const word = traitChange(row);
  return word.startsWith('Up') ? 'up' : word.startsWith('Down') ? 'down' : 'same';
}

export function moodWord(mood, v) {
  if (!known(v)) return '—';
  if (v < 0.46) return mood.low;
  if (v > 0.54) return mood.high;
  return 'Steady';
}
/** Moods stay close to 0.5, so the gauge spans 0.3 to 0.7. */
export const moodPos = (v) => clamp01((v - 0.3) / 0.4);

/** Round axis ticks covering lo..hi. */
export function ticks(lo, hi, count = 3) {
  if (!(hi > lo)) { hi = lo + 10; lo -= 10; }
  const raw = (hi - lo) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw);
  const out = [];
  for (let v = Math.floor(lo / step) * step; v < hi + step * 0.999; v += step) out.push(v);
  return out;
}
