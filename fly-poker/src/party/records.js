/** A player's record across matches, kept on this device. */

const KEY = 'fly-party-record';
export const EMPTY = Object.freeze({ matches: 0, wins: 0, podiums: 0, bestChips: 0, bestPlace: 0, hits: 0, picks: 0, bestOdds: 0, awards: {}, last: '',
  endless: Object.freeze({ runs: 0, rounds: 0, longest: 0, peak: 0, bestStreak: 0, bestOdds: 0, hits: 0 }),
});

export function loadRecord(store) {
  try {
    store ||= globalThis.localStorage;
    const saved = JSON.parse(store?.getItem(KEY) || '{}');
    return { ...EMPTY, ...saved, awards: { ...saved.awards }, endless: { ...EMPTY.endless, ...saved.endless } };
  } catch {
    return { ...EMPTY, awards: {} };
  }
}

/** Fold one finished match into the record. `key` stops the same match counting twice. */
export function addMatch(record, match, me, key) {
  const p = match.players.find((row) => row.id === me);
  const row = match.standings.find((r) => r.id === me);
  if (!p || !row || record.last === key) return record;
  if (match.mode === 'endless') {
    if (!p.played) return record;
    const e = { ...EMPTY.endless, ...record.endless };
    return {
      ...record, last: key,
      endless: {
        runs: e.runs + 1, rounds: e.rounds + p.played, longest: Math.max(e.longest, p.played),
        peak: Math.max(e.peak, p.peak), bestStreak: Math.max(e.bestStreak, p.bestStreak),
        bestOdds: Math.max(e.bestOdds, p.bestOdds), hits: e.hits + p.hits,
      },
    };
  }
  const awards = { ...record.awards };
  for (const a of match.awards || []) if (a.id === me) awards[a.key] = (awards[a.key] || 0) + 1;
  return {
    matches: record.matches + 1,
    wins: record.wins + (row.place === 1 ? 1 : 0),
    podiums: record.podiums + (row.place <= 3 ? 1 : 0),
    bestChips: Math.max(record.bestChips, row.bankroll),
    bestPlace: record.bestPlace ? Math.min(record.bestPlace, row.place) : row.place,
    hits: record.hits + p.hits,
    picks: record.picks + match.rounds,
    bestOdds: Math.max(record.bestOdds, p.bestOdds),
    awards,
    last: key,
    endless: record.endless,
  };
}

export function saveRecord(record, store) {
  try { (store || globalThis.localStorage)?.setItem(KEY, JSON.stringify(record)); } catch { /* private mode */ }
}
