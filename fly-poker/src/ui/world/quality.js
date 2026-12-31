/** Adaptive render quality. Tiers drop on a sustained slump and can recover with backoff. */

export const TIERS = {
  high: {
    pixelRatio: 1.5,
    shadows: true,
    shadowSize: 2048,
    bloom: true,
    env: true,
    antialias: true,
  },
  medium: {
    pixelRatio: 1.2,
    shadows: true,
    shadowSize: 1024,
    bloom: false,
    env: true,
    antialias: true,
  },
  low: {
    pixelRatio: 1,
    shadows: false,
    shadowSize: 512,
    bloom: false,
    env: false,
    antialias: false,
  },
};

/** Phones have few pixels to fill, and cards and labels blur at 1.2, so medium draws them sharper there. */
const PHONE_MEDIUM_RATIO = 1.75;

/** The canvas pixel ratio for a tier. A lower tier never draws more pixels than a higher one on the same screen. */
export function renderRatio(name, { width = 1440, dpr = 1 } = {}) {
  const tier = TIERS[name] || TIERS.high;
  const cap = name === 'medium' && width < 720 ? PHONE_MEDIUM_RATIO : tier.pixelRatio;
  return Math.min(dpr || 1, cap);
}

const NAMES = new Set(['high', 'medium', 'low']);

export function parseQualityQuery(search = '') {
  const raw = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search).get('quality');
  if (!raw) return null;
  const name = raw.toLowerCase();
  return NAMES.has(name) ? name : null;
}

export function defaultQuality({ width = 1440, dpr = 1 } = {}) {
  if (width < 720 || dpr >= 2.5) return 'medium';
  return 'high';
}

export function pickQuality(search = '', device = {}) {
  return parseQualityQuery(search) || defaultQuality(device);
}

export function lowerTier(tier) {
  if (tier === 'high') return 'medium';
  return 'low';
}

export function raiseTier(tier, ceiling = 'high') {
  if (tier === ceiling) return tier;
  if (tier === 'low') return ceiling === 'low' ? 'low' : 'medium';
  return ceiling;
}

export function createFpsGuard({
  start = 'high', locked = false, floor = 36, holdMs = 160, warmupMs = 700, hitchMs = 120,
  recoverMs = 4000,
} = {}) {
  let tier = start;
  let slowSince = 0;
  let goodSince = 0;
  let ema = 60;
  let born = 0;
  let recoveries = 0;
  const recent = [];
  const displayFloor = () => {
    if (recent.length < 16) return floor;
    const sorted = recent.slice().sort((a, b) => a - b);
    const mid = sorted[Math.floor(sorted.length / 2)];
    // A 30 Hz cap is healthy at ~30 FPS; dropping quality cannot beat the display.
    if (mid >= 28 && mid <= 34) return Math.min(floor, 25);
    return floor;
  };
  return {
    get tier() { return tier; },
    sample(now, fps, dt = 0) {
      if (!born) born = now;
      if (dt > hitchMs) {
        slowSince = 0;
        goodSince = 0;
        return tier;
      }
      if (dt >= 8 && dt <= 40) {
        recent.push(fps);
        if (recent.length > 24) recent.shift();
      }
      ema = ema * 0.3 + fps * 0.7;
      if (locked) {
        slowSince = 0;
        goodSince = 0;
        return tier;
      }
      if (now - born < warmupMs) return tier;
      const need = displayFloor();
      // Until the display rate is known, only a clear sub-30 slump can drop quality.
      if (recent.length < 16 && ema >= 26) {
        slowSince = 0;
        return tier;
      }
      if (ema < need && tier !== 'low') {
        goodSince = 0;
        if (!slowSince) slowSince = now;
        else if (now - slowSince >= holdMs) {
          tier = lowerTier(tier);
          slowSince = 0;
          ema = need;
        }
        return tier;
      }
      slowSince = 0;
      const ceiling = start;
      const healthy = ema >= (need <= 25 ? 28 : 48);
      if (tier !== ceiling && healthy) {
        if (!goodSince) goodSince = now;
        else if (now - goodSince >= recoverMs * (2 ** Math.min(recoveries, 3))) {
          const next = raiseTier(tier, ceiling);
          if (next !== tier) {
            tier = next;
            recoveries += 1;
          }
          goodSince = 0;
          ema = 60;
        }
      } else {
        goodSince = 0;
      }
      return tier;
    },
  };
}
