import test from 'node:test';
import assert from 'node:assert/strict';
import { payoutFor } from '../src/betting/house.js';
import { FLY_CATALOG } from '../src/brains/styles.js';
import { soloHands, soloOdds } from '../scripts/solo.mjs';

const HANDS = 12_000;

/**
 * Bets the same strategies a player could follow, at the real odds. If this fails after a change to how flies play,
 * the prices are out of date: run `node scripts/rates.mjs` and update src/betting/rates.js.
 */
test('no simple solo betting strategy is clearly profitable', () => {
  const tracks = new Map();
  const bet = (name, odds, seats, picks) => {
    const back = picks.reduce((sum, i) => sum + (seats.includes(i + 1) ? payoutFor(100, odds[i], seats.length) : 0), 0);
    const roi = back / (100 * picks.length) - 1;
    const t = tracks.get(name) || { n: 0, sum: 0, squares: 0 };
    t.n += 1; t.sum += roi; t.squares += roi * roi;
    tracks.set(name, t);
  };
  let lineup = null;
  let odds = null;
  for (const { flies, seats } of soloHands({ seed: 4242, hands: HANDS })) {
    if (flies !== lineup) { lineup = flies; odds = soloOdds(flies); }
    bet('favourite', odds, seats, [odds.indexOf(Math.min(...odds))]);
    bet('longshot', odds, seats, [odds.indexOf(Math.max(...odds))]);
    bet('every fly', odds, seats, flies.map((_, i) => i));
    flies.forEach((fly, i) => bet(`always ${fly.id}`, odds, seats, [i]));
  }
  assert.equal(tracks.size, 3 + FLY_CATALOG.length);
  for (const [name, { n, sum, squares }] of tracks) {
    const roi = sum / n;
    const error = Math.sqrt((squares / n - roi * roi) / n);
    // 3 standard errors: with 15 strategies, plain luck should almost never get this far.
    assert.ok(roi - 3 * error < 0, `${name} returns ${(roi * 100).toFixed(1)}% ± ${(error * 100).toFixed(1)}% over ${n} hands`);
  }
  // The spread is the steadiest measure of the margin itself, which should cost players about 5%.
  const spread = tracks.get('every fly');
  assert.ok(spread.sum / spread.n > -0.12 && spread.sum / spread.n < 0, `every fly returns ${spread.sum / spread.n}`);
});
