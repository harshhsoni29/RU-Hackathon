/** Pure fixed-odds house math. Integer cents and odds-as-hundredths. */

export const HOUSE = {
  ODDS_PRIOR: 3,
  ODDS_HISTORY: 200,
  MIN_BET: 100,
  MAX_BET: 25_000,
  MAX_ODDS: 4000,
  MAX_EXPOSURE_BPS: 2500,
  MARGIN_BPS: 500,
  STARTING_BALANCE: 100_000,
  NUM_NPCS: 100,
  NPC_BANKROLL: 100_000,
  NPC_WINDOW: 10,
  NPC_BET_CHANCE: 1,
  NPC_LAST_SECOND: 0.3,
  NPC_STAKES: [100, 100, 500, 500, 500, 2500, 2500, 10000],
  STORE_KEY: "flypoker.house",
};

export function memoryStore(seed = {}) {
  const data = { ...seed };
  return {
    getItem(key) {
      return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null;
    },
    setItem(key, value) {
      data[key] = String(value);
    },
    removeItem(key) {
      delete data[key];
    },
  };
}

/** Decimal odds x100 per seat from win counts (split pots count 1/k per winner). */
export function priceOdds(wins, hands, marginBps = HOUSE.MARGIN_BPS, maxOdds = HOUSE.MAX_ODDS) {
  const n = wins.length;
  return wins.map((w) => {
    const p = (w + HOUSE.ODDS_PRIOR) / (hands + HOUSE.ODDS_PRIOR * n);
    const raw = Math.trunc((10_000 / (p * (10_000 + marginBps))) * 100);
    return Math.max(101, Math.min(maxOdds, raw));
  });
}

/**
 * Decimal odds x100 for the flies at a table, from measured win rates adjusted for who else is seated.
 * `ids` and `live` are per seat; a seat that cannot win is priced at the cap and left out of the field.
 * Unknown flies fall back to an even share.
 */
export function priceField(ids, live, rate, context, marginBps = HOUSE.MARGIN_BPS, maxOdds = HOUSE.MAX_ODDS) {
  const even = 1 / Math.max(1, ids.length);
  const field = ids.map((id, i) => (live && live[i] === false ? null : id || `#${i}`));
  const weights = field.map((id) => {
    if (id == null) return 0;
    let w = rate[id] ?? even;
    for (const other of field) {
      if (other != null && other !== id) w *= context[id]?.[other] ?? 1;
    }
    return w;
  });
  const sum = weights.reduce((s, v) => s + v, 0) || 1;
  return weights.map((w) => {
    if (!(w > 0)) return maxOdds;
    const raw = Math.trunc((10_000 / ((w / sum) * (10_000 + marginBps))) * 100);
    return Math.max(101, Math.min(maxOdds, raw));
  });
}

/** Winning bet pays stake x odds / k. Losing bets pay 0. */
export function payoutFor(stake, oddsHundredths, winnerCount) {
  if (!(winnerCount > 0) || !(oddsHundredths > 0) || !(stake > 0)) return 0;
  return Math.floor((stake * oddsHundredths) / (100 * winnerCount));
}

export function computePayouts(bets, winnerSeats, odds) {
  const winners = new Set(winnerSeats);
  const k = winners.size;
  const payouts = {};
  for (const b of bets) {
    payouts[b.id] = winners.has(b.seat) ? payoutFor(b.amount, odds[b.seat - 1], k) : 0;
  }
  const staked = bets.reduce((s, b) => s + b.amount, 0);
  const paid = Object.values(payouts).reduce((s, n) => s + n, 0);
  return { payouts, houseTake: staked - paid };
}

export function roundCap(balance, staked) {
  const bankroll = balance + staked;
  return Math.max(HOUSE.MIN_BET, Math.floor((bankroll * HOUSE.MAX_EXPOSURE_BPS) / 10_000));
}

export function npcPickSeat(strategy, odds, random = Math.random) {
  if (strategy === "odds") {
    const weights = odds.map((o) => (100 / o) ** 2);
    const total = weights.reduce((s, w) => s + w, 0);
    let roll = random() * total;
    for (let i = 0; i < weights.length; i++) {
      roll -= weights[i];
      if (roll <= 0) return i + 1;
    }
    return odds.length;
  }
  return 1 + Math.floor(random() * odds.length);
}

export function npcBetTime(window, random = Math.random) {
  if (!(window > 0)) return 0;
  if (random() < HOUSE.NPC_LAST_SECOND) {
    return Math.max(0, window - (0.05 + random() * 0.95));
  }
  return Math.max(0.3, window * random() ** 0.8 * 0.9);
}

