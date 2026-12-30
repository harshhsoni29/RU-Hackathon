/**
 * Lineup picks for the six-seat table. The full cast lives in FLY_CATALOG;
 * each session seats a varied six so betting stays fresh without a collection shop.
 */

import { FLY_CATALOG, FLIES } from './styles.js';

export const LINEUP_SIZE = 6;

function shuffle(list, rand) {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Pick `size` flies for tonight's table.
 * Always seats Soni when present (copycat is the spectacle), then fills with
 * style diversity so the rail never sees six maniacs.
 */
export function pickLineup(rand = Math.random, size = LINEUP_SIZE) {
  const catalog = FLY_CATALOG.length ? FLY_CATALOG : FLIES;
  if (catalog.length <= size) return catalog.slice(0, size);

  const soni = catalog.find((fly) => fly.id === 'soni');
  const pool = shuffle(catalog.filter((fly) => fly.id !== 'soni'), rand);
  const picked = [];
  if (soni) picked.push(soni);

  const styleCount = new Map();
  const bump = (style) => styleCount.set(style, (styleCount.get(style) || 0) + 1);
  for (const fly of picked) bump(fly.style);

  while (picked.length < size && pool.length) {
    pool.sort((a, b) => (styleCount.get(a.style) || 0) - (styleCount.get(b.style) || 0));
    const next = pool.shift();
    picked.push(next);
    bump(next.style);
  }

  // Seat order is shuffled so Soni isn't glued to one angle every night.
  return shuffle(picked, rand);
}
