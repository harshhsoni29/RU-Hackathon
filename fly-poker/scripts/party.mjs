/** Plays party rounds without a server: a fresh lineup every match, and one table kept for the whole match. */
import { fliesFor, lineupFor, matchTable, mixSeed, runMatchRound } from '../src/party/engine.js';
import { PARTY_CONFIG } from '../src/party/rules.js';

/** Yields { match, round, flies, scout, seats }. `scout` is what players see before betting; `seats` won, counted from 1. */
export function* partyHands({ seed, hands }) {
  let played = 0;
  for (let match = 0; played < hands; match++) {
    const matchSeed = mixSeed(seed, match);
    const ids = lineupFor(matchSeed);
    const flies = fliesFor(ids);
    const table = matchTable(ids);
    let scout = null;
    for (let round = 1; round <= PARTY_CONFIG.rounds && played < hands; round++) {
      const result = runMatchRound(table, mixSeed(matchSeed, round), round);
      played += 1;
      yield { match, round, flies, scout, seats: result.winners.map((id) => ids.indexOf(id) + 1) };
      scout = result.scout;
    }
  }
}
