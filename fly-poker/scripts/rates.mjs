#!/usr/bin/env node
/**
 * Measure the solo win rates in src/betting/rates.js. Rerun after changing how flies play.
 *
 *   node scripts/rates.mjs [hands=120000] [seed=77]
 *
 * Prints the tables to paste. Does not write files.
 */
import { pathToFileURL } from 'node:url';
import { FLY_CATALOG } from '../src/brains/styles.js';
import { soloHands } from './solo.mjs';

export function measureRates({ hands = 120_000, seed = 77 } = {}) {
  const ids = FLY_CATALOG.map((fly) => fly.id);
  const alone = Object.fromEntries(ids.map((id) => [id, { dealt: 0, won: 0 }]));
  const beside = Object.fromEntries(ids.map((id) => [id, {}]));
  for (const { flies, seats } of soloHands({ seed, hands })) {
    flies.forEach((fly, i) => {
      const share = seats.includes(i + 1) ? 1 / seats.length : 0;
      alone[fly.id].dealt += 1;
      alone[fly.id].won += share;
      for (const other of flies) {
        if (other === fly) continue;
        const pair = (beside[fly.id][other.id] ||= { dealt: 0, won: 0 });
        pair.dealt += 1;
        pair.won += share;
      }
    });
  }
  const rate = Object.fromEntries(ids.map((id) => [id, alone[id].dealt ? alone[id].won / alone[id].dealt : 0]));
  const context = Object.fromEntries(ids.map((a) => [a, Object.fromEntries(ids
    .filter((b) => beside[a][b])
    .map((b) => [b, rate[a] ? +(beside[a][b].won / beside[a][b].dealt / rate[a]).toFixed(3) : 1]))]));
  return { rate, context };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { rate, context } = measureRates({ hands: Number(process.argv[2]) || 120_000, seed: Number(process.argv[3]) || 77 });
  const lines = Object.entries(rate).map(([id, r]) => `  ${id}: ${r.toFixed(4)},`);
  console.log(`export const WIN_RATE = Object.freeze({\n${lines.join('\n')}\n});\n`);
  const rows = Object.entries(context).map(([id, row]) =>
    `  ${id}: Object.freeze({ ${Object.entries(row).map(([other, factor]) => `${other}: ${factor}`).join(', ')} }),`);
  console.log(`export const CONTEXT = Object.freeze({\n${rows.join('\n')}\n});`);
}
