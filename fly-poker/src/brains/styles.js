/** Roster, default thresholds, and the optional config/styles.json overlay. */

/**
 * Full cast. The table always seats six; pickLineup rotates who sits.
 * Classic six stay first for defaults / docs; newcomers expand the rotation.
 */
export const FLY_CATALOG = Object.freeze([
  Object.freeze({ id: 'vera', name: 'Vera', style: 'tight-aggressive', accessory: 'top-hat', color: 0x1f7a4d }),
  Object.freeze({ id: 'buzz', name: 'Buzz', style: 'loose-aggressive', accessory: 'scarf', color: 0xd4892a }),
  Object.freeze({ id: 'nib', name: 'Nib', style: 'tight-passive', accessory: 'monocle', color: 0x3d5a80 }),
  Object.freeze({ id: 'callie', name: 'Callie', style: 'loose-passive', accessory: 'bow', color: 0xd4537e }),
  Object.freeze({ id: 'mani', name: 'Mani', style: 'maniac', accessory: 'crown', color: 0xc23b22 }),
  Object.freeze({ id: 'soni', name: 'Soni', style: 'copycat', accessory: 'sunglasses', color: 0x7b5cd6 }),
  Object.freeze({ id: 'clock', name: 'Clock', style: 'tight-aggressive', accessory: 'pocketwatch', color: 0x2a9d8f }),
  Object.freeze({ id: 'hex', name: 'Hex', style: 'trap', accessory: 'antennae', color: 0x5c4d7a }),
  Object.freeze({ id: 'pip', name: 'Pip', style: 'glass', accessory: 'bowler', color: 0xc9a227 }),
  Object.freeze({ id: 'rook', name: 'Rook', style: 'tight-passive', accessory: 'cap', color: 0x4a5568 }),
  Object.freeze({ id: 'zig', name: 'Zig', style: 'loose-aggressive', accessory: 'antennae', color: 0xe76f51 }),
  Object.freeze({ id: 'moss', name: 'Moss', style: 'loose-passive', accessory: 'bow', color: 0x6b8f71 }),
]);

/** Default six-seat lineup (classic cast). Boot uses pickLineup for variety. */
export const FLIES = Object.freeze(FLY_CATALOG.slice(0, 6));

export const DEALER = Object.freeze({ id: 'chip', name: 'Chip', kind: 'beetle' });

export const STYLE_META = Object.freeze({
  'tight-aggressive': Object.freeze({ label: 'Tight-aggressive' }),
  'loose-aggressive': Object.freeze({ label: 'Loose-aggressive' }),
  'tight-passive': Object.freeze({ label: 'Tight-passive' }),
  'loose-passive': Object.freeze({ label: 'Loose-passive' }),
  maniac: Object.freeze({ label: 'Maniac' }),
  copycat: Object.freeze({ label: 'Copycat' }),
  trap: Object.freeze({ label: 'Trap' }),
  glass: Object.freeze({ label: 'Glass cannon' }),
});

const KEYS = ['vpip', 'pfr', 'aggression', 'bluff', 'foldToPressure', 'learnRate'];

export const DEFAULT_STYLES = Object.freeze({
  vera: Object.freeze({ vpip: 0.22, pfr: 0.18, aggression: 2.4, bluff: 0.12, foldToPressure: 0.62, learnRate: 0.15 }),
  buzz: Object.freeze({ vpip: 0.36, pfr: 0.28, aggression: 3.1, bluff: 0.3, foldToPressure: 0.4, learnRate: 0.18 }),
  nib: Object.freeze({ vpip: 0.11, pfr: 0.07, aggression: 0.55, bluff: 0.02, foldToPressure: 0.8, learnRate: 0.12 }),
  callie: Object.freeze({ vpip: 0.52, pfr: 0.08, aggression: 0.4, bluff: 0.03, foldToPressure: 0.16, learnRate: 0.15 }),
  mani: Object.freeze({ vpip: 0.7, pfr: 0.58, aggression: 5.5, bluff: 0.58, foldToPressure: 0.1, learnRate: 0.21 }),
  soni: Object.freeze({ vpip: 0.34, pfr: 0.2, aggression: 1.9, bluff: 0.18, foldToPressure: 0.45, learnRate: 0.15 }),
  clock: Object.freeze({ vpip: 0.2, pfr: 0.16, aggression: 2.8, bluff: 0.08, foldToPressure: 0.58, learnRate: 0.14 }),
  hex: Object.freeze({ vpip: 0.16, pfr: 0.09, aggression: 2.2, bluff: 0.06, foldToPressure: 0.35, learnRate: 0.13 }),
  pip: Object.freeze({ vpip: 0.24, pfr: 0.2, aggression: 4.2, bluff: 0.42, foldToPressure: 0.28, learnRate: 0.2 }),
  rook: Object.freeze({ vpip: 0.08, pfr: 0.05, aggression: 0.7, bluff: 0.01, foldToPressure: 0.88, learnRate: 0.1 }),
  zig: Object.freeze({ vpip: 0.48, pfr: 0.36, aggression: 3.6, bluff: 0.38, foldToPressure: 0.22, learnRate: 0.22 }),
  moss: Object.freeze({ vpip: 0.46, pfr: 0.07, aggression: 0.45, bluff: 0.04, foldToPressure: 0.2, learnRate: 0.14 }),
});

function clamp(x, lo, hi) {
  return Math.max(lo, Math.min(hi, x));
}

export function clampStyle(raw) {
  const vpip = clamp(raw.vpip, 0, 1);
  const pfr = Math.min(vpip, clamp(raw.pfr, 0, 1));
  return {
    vpip,
    pfr,
    aggression: clamp(raw.aggression, 0, 20),
    bluff: clamp(raw.bluff, 0, 1),
    foldToPressure: clamp(raw.foldToPressure, 0, 1),
    learnRate: clamp(raw.learnRate, 0, 0.5),
  };
}

function overlay(base, extra) {
  const out = { ...base };
  if (!extra || typeof extra !== 'object') return out;
  for (const key of KEYS) {
    if (extra[key] != null && Number.isFinite(Number(extra[key]))) out[key] = Number(extra[key]);
  }
  return out;
}

export function aggressionPrior(style) {
  return clamp(style.aggression / (style.aggression + 1.5), 0.05, 0.95);
}

export function emptyModel() {
  return { hands: 0, vpip: 0, pfr: 0, bets: 0, raises: 0, calls: 0, folds: 0, checks: 0 };
}

/** Prior strength is 8 hands, then counts take over. */
export function smoothedRates(counts, priorStyle) {
  const p = 8;
  const actions = counts.bets + counts.raises + counts.calls + counts.folds;
  return {
    vpip: (priorStyle.vpip * p + counts.vpip) / (p + counts.hands),
    pfr: (priorStyle.pfr * p + counts.pfr) / (p + counts.hands),
    aggression: (aggressionPrior(priorStyle) * p + counts.bets + counts.raises) / (p + actions),
    foldRate: (priorStyle.foldToPressure * p + counts.folds) / (p + actions),
    hands: counts.hands,
  };
}

function readStylesFile() {
  const proc = globalThis.process;
  if (!proc?.versions?.node || typeof proc.getBuiltinModule !== 'function') return null;
  const fs = proc.getBuiltinModule('fs');
  const path = proc.getBuiltinModule('path');
  const url = proc.getBuiltinModule('url');
  const here = url.fileURLToPath(import.meta.url);
  const file = path.resolve(path.dirname(here), '../../config/styles.json');
  if (!fs.existsSync(file)) return null;
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('styles.json must be an object keyed by fly id');
  }
  return parsed;
}

/** Resolve style numbers for a roster (defaults to the classic six). */
export function resolveStyles(configStyles, roster = FLIES) {
  let file = null;
  let warning = null;
  try {
    file = readStylesFile();
  } catch (err) {
    warning = err.message;
  }
  const styles = {};
  for (const fly of roster) {
    const fallback = DEFAULT_STYLES[fly.id] || DEFAULT_STYLES.vera;
    const merged = overlay(overlay(fallback, file && file[fly.id]), configStyles && configStyles[fly.id]);
    styles[fly.id] = clampStyle(merged);
  }
  let source = 'defaults';
  if (file && configStyles) source = 'file+config';
  else if (configStyles) source = 'config';
  else if (file) source = 'file';
  return { styles, source, warning };
}

export function colorHex(color) {
  return `#${color.toString(16).padStart(6, '0')}`;
}
