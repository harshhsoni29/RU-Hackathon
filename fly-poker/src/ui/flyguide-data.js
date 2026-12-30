/** Facts for the fly guide. Pure data, so tests can read it. */
import { DEFAULT_STYLES, FLY_CATALOG, STYLE_META, aggressionPrior } from '../brains/styles.js';

// [share of hands won, average party odds], measured over 15,000 hands in 10-round matches.
const MEASURED = {
  vera: [0.12, 8.7], buzz: [0.19, 5.0], nib: [0.05, 19.8], callie: [0.23, 4.6], mani: [0.38, 3.0], soni: [0.16, 6.1],
  clock: [0.11, 8.5], hex: [0.08, 11.1], pip: [0.16, 5.9], rook: [0.05, 18.9], zig: [0.24, 4.4], moss: [0.21, 4.9],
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

export const guideFor = (id) => GUIDE.find((f) => f.id === id) || GUIDE[0];
