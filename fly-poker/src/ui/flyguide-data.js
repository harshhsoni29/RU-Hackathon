/** Facts for the fly guide. Pure data, so tests can read it. */
import { DEFAULT_STYLES, FLY_CATALOG, STYLE_META, aggressionPrior } from '../brains/styles.js';

// [share of hands won, average party odds], measured over 120,000 hands in 10-round matches.
const MEASURED = {
  vera: [0.10, 9.3], buzz: [0.18, 5.3], nib: [0.05, 21.2], callie: [0.23, 4.2], mani: [0.35, 2.8], soni: [0.15, 6.1],
  clock: [0.10, 9.2], hex: [0.10, 9.0], pip: [0.19, 5.1], rook: [0.04, 24.0], zig: [0.23, 4.2], moss: [0.21, 4.5],
};

const COPY = {
  'tight-aggressive': ['Picky but bold', 'Waits for good cards, then bets hard and folds the rest.'],
  'loose-aggressive': ['Plays a lot', 'Jumps into plenty of pots and keeps the pressure on with bets and bluffs.'],
  'tight-passive': ['Very cautious', 'Sits out most hands and often gives up once the betting heats up.'],
  'loose-passive': ['Calls often', 'Plays lots of hands and keeps calling. Rarely bluffs or backs down.'],
  maniac: ['Wild raiser', 'Plays almost anything and raises constantly. Wins often, and swings wildly.'],
  copycat: ['Copycat', 'Each hand she copies another fly, and learns who is worth copying.'],
  trap: ['Sets traps', 'Plays few hands, then hides strong ones behind quiet checks before striking back.'],
  glass: ['All or nothing', 'Picks its spots, then goes big with oversized bets and daring bluffs.'],
};

const clamp = (n) => Math.max(0, Math.min(1, n));

/** Five traits on a 0..1 scale, each relative to the rest of the cast. */
export function traitsOf(id) {
  const s = DEFAULT_STYLES[id];
  return [
    { key: 'range', label: 'Hands played', value: clamp(s.vpip / 0.7), text: `${Math.round(s.vpip * 100)}%` },
    { key: 'aggro', label: 'Aggression', value: clamp(aggressionPrior(s) / 0.8) },
    { key: 'bluff', label: 'Bluffing', value: clamp(s.bluff / 0.6) },
    { key: 'nerve', label: 'Nerve', value: clamp(1 - s.foldToPressure) },
    { key: 'learn', label: 'Learning', value: clamp((s.learnRate - 0.06) / 0.16) },
  ].map((t) => ({ ...t, pips: Math.max(1, Math.round(t.value * 5)) }));
}

export function oddsTier(odds) {
  if (odds < 4) return 'Favourite';
  if (odds < 6) return 'Contender';
  if (odds < 8) return 'Underdog';
  return 'Long shot';
}

export const GUIDE = FLY_CATALOG.map((fly, i) => {
  const [win, odds] = MEASURED[fly.id];
  const s = DEFAULT_STYLES[fly.id];
  return {
    ...fly, no: i + 1, win, odds, tier: oddsTier(odds),
    styleLabel: STYLE_META[fly.style].label,
    nick: COPY[fly.style][0], about: COPY[fly.style][1],
    traits: traitsOf(fly.id),
    // Position on the style map: x is how many hands, y is how hard it bets.
    x: clamp(s.vpip / 0.75), y: clamp((aggressionPrior(s) - 0.15) / 0.7),
    hex: `#${fly.color.toString(16).padStart(6, '0')}`,
  };
});

/** Nudges crowded dots apart on the style map. Sizes are in pixels of the smallest plot. */
export function spreadDots(points, w = 168, h = 122, gap = 21) {
  const dots = points.map((p) => ({ id: p.id, x: p.x * w, y: p.y * h }));
  for (let pass = 0; pass < 200; pass++) {
    for (let i = 0; i < dots.length; i++) {
      for (let j = i + 1; j < dots.length; j++) {
        const a = dots[i], b = dots[j];
        const dx = b.x - a.x, dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        if (d >= gap) continue;
        const ux = d ? dx / d : 1, uy = d ? dy / d : 0;
        const push = (gap - d) / 2 + 0.05;
        a.x -= ux * push; a.y -= uy * push;
        b.x += ux * push; b.y += uy * push;
      }
    }
    for (const p of dots) { p.x = Math.max(0, Math.min(w, p.x)); p.y = Math.max(0, Math.min(h, p.y)); }
  }
  return Object.fromEntries(dots.map((p) => [p.id, { x: p.x / w, y: p.y / h }]));
}
export const MAP_SPOTS = spreadDots(GUIDE);

export const guideFor = (id) => GUIDE.find((f) => f.id === id) || GUIDE[0];
