import test from 'node:test';
import assert from 'node:assert/strict';
import { payoutFor } from '../src/betting/house.js';
import { FLY_CATALOG } from '../src/brains/styles.js';
import { TABLE_LINEUP, handPlan, oddsForRound, publicSeed, winnerSeats } from '../src/house/schedule.js';
import { PARTY_CONFIG, oddsFor } from '../src/party/rules.js';
import { partyHands } from '../scripts/party.mjs';
import { soloHands, soloOdds } from '../scripts/solo.mjs';

/**
 * These bet the simple strategies a player could follow, at the real odds. If one fails after a change to how flies
 * play, the prices are out of date: run `node scripts/rates.mjs` (solo) or `node scripts/rates.mjs party`.
 */
const HANDS = 12_000;

function betEveryWay() {
  const tracks = new Map();
  const bet = (name, odds, seats, picks) => {
    const roi = picks.reduce((sum, i) => sum + (seats.includes(i + 1) ? odds[i] / seats.length : 0), 0) / picks.length - 1;
    const t = tracks.get(name) || { n: 0, sum: 0, squares: 0 };
    t.n += 1; t.sum += roi; t.squares += roi * roi;
    tracks.set(name, t);
  };
  return {
    /** `odds` are multipliers, and `seats` won, counted from 1. */
    hand(ids, odds, seats) {
      bet('favourite', odds, seats, [odds.indexOf(Math.min(...odds))]);
      bet('longshot', odds, seats, [odds.indexOf(Math.max(...odds))]);
      bet('every fly', odds, seats, ids.map((_, i) => i));
      ids.forEach((id, i) => bet(`always ${id}`, odds, seats, [i]));
    },
    check(flies) {
      assert.equal(tracks.size, 3 + flies);
      for (const [name, { n, sum, squares }] of tracks) {
        const roi = sum / n;
        const error = Math.sqrt((squares / n - roi * roi) / n);
        // 3 standard errors: with this many strategies, plain luck should almost never get this far.
        assert.ok(roi - 3 * error < 0, `${name} returns ${(roi * 100).toFixed(1)}% ± ${(error * 100).toFixed(1)}% over ${n} hands`);
      }
      // Backing everyone is the steadiest measure of the house margin, which should cost players about 5%.
      const spread = tracks.get('every fly');
      assert.ok(spread.sum / spread.n > -0.12 && spread.sum / spread.n < 0, `every fly returns ${spread.sum / spread.n}`);
    },
  };
}

test('no simple solo strategy is clearly profitable', () => {
  const bets = betEveryWay();
  let lineup = null;
  let odds = null;
  for (const { flies, seats } of soloHands({ seed: 4242, hands: HANDS })) {
    if (flies !== lineup) { lineup = flies; odds = soloOdds(flies).map((o) => payoutFor(100, o, 1) / 100); }
    bets.hand(flies.map((fly) => fly.id), odds, seats);
  }
  bets.check(FLY_CATALOG.length);
});

test('no simple party strategy is clearly profitable', () => {
  const bets = betEveryWay();
  for (const { flies, scout, seats } of partyHands({ seed: 4242, hands: HANDS })) {
    bets.hand(flies.map((fly) => fly.id), oddsFor(flies, PARTY_CONFIG, scout).map((row) => row.odds), seats);
  }
  bets.check(FLY_CATALOG.length);
});

test('no simple public table strategy is clearly profitable', () => {
  const bets = betEveryWay();
  const odds = oddsForRound().map((row) => row.odds);
  for (let round = 1; round <= HANDS; round++) {
    bets.hand(TABLE_LINEUP, odds, winnerSeats(handPlan(publicSeed(4242, round), round).winners));
  }
  bets.check(TABLE_LINEUP.length);
});
