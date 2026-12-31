/** Deals solo hands the way the browser does: a fresh lineup every 12 hands, and full stacks before each hand. */
import { HOUSE, priceField } from '../src/betting/house.js';
import { CONTEXT, WIN_RATE } from '../src/betting/rates.js';
import { pickLineup } from '../src/brains/roster.js';
import { createTable, dealHand, getPublicState, sharedStyles, step } from '../src/contract.js';
import { makeRng } from '../src/poker/rng.js';

export const SOLO_HANDS = 12;

export function playHand(table) {
  dealHand(table);
  let guard = 0;
  while (table.phase === 'betting') {
    step(table);
    if (++guard > 260) throw new Error('hand exceeded the action cap');
  }
  return table.lastSettlement;
}

/** Yields { session, hand, table, flies, settlement, seats }. `seats` are the winning seats, counted from 1. */
export function* soloHands({ seed, hands, flies: fixed = null, tableOptions = {} }) {
  const rng = makeRng(seed);
  let played = 0;
  for (let session = 0; played < hands; session++) {
    const flies = fixed || pickLineup(() => rng.next());
    const table = createTable({
      seed: (rng.next() * 2 ** 32) >>> 0, flies, styles: sharedStyles(flies), handLimit: SOLO_HANDS, resetStacks: true, ...tableOptions,
    });
    for (let hand = 1; played < hands && (hand === 1 || getPublicState(table).canDeal); hand++) {
      const settlement = playHand(table);
      const won = new Set((settlement.winners || []).map((w) => w.id));
      const seats = flies.flatMap((fly, i) => (won.has(fly.id) ? [i + 1] : []));
      played += 1;
      yield { session, hand, table, flies, settlement, seats };
    }
  }
}

export const soloOdds = (flies, { marginBps = HOUSE.MARGIN_BPS, maxOdds = HOUSE.MAX_ODDS } = {}) =>
  priceField(flies.map((fly) => fly.id), null, WIN_RATE, CONTEXT, marginBps, maxOdds);
