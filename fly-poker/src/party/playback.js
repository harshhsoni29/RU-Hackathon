/**
 * Shows the host's hand on the 3D table. Playback follows the host clock: if it falls
 * behind (late join, hidden tab, slow animation) it skips ahead without animating.
 */
import { dealHand, fastForward, hashTable, step } from '../contract.js';
import { fliesFor, matchTable, prepareRound, replayMatch } from './engine.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** How many ticks should be on screen `elapsed` ms into a hand. Tick 1 is the deal. */
export function ticksDue(hand, elapsed) {
  if (elapsed < hand.dealMs) return 1;
  if (hand.stepMs <= 0) return hand.seq;
  return Math.min(hand.seq, 2 + Math.floor((elapsed - hand.dealMs) / hand.stepMs));
}

export function createPlayback(game, { now = () => performance.now(), hidden = () => document.hidden, freshHands = false } = {}) {
  let matchKey = null;
  let handKey = null;
  let table = null;
  let run = 0;
  let pausedAt = null;
  let startedAt = 0;
  let played = 0;        // rounds fully applied to `table`
  let open = 0;          // round in progress on `table`

  const clock = () => pausedAt ?? now();

  function finish() {
    while (table.phase === 'betting') step(table);
    played = open;
  }

  function jump(seq, wait = false) {
    if (table.seq >= seq) return wait ? Promise.resolve() : undefined;
    fastForward(table, seq);
    const shown = game.show(table, { jump: true });
    return wait ? shown : shown;
  }

  async function follow(hand, token) {
    const due = () => ticksDue(hand, clock() - startedAt);
    if (due() > 2) await jump(due(), true);
    while (token === run && table.seq < hand.seq) {
      const target = due();
      if (pausedAt != null || table.seq >= target) {
        await sleep(40);
        continue;
      }
      if (hidden() || target - table.seq > 3) {
        await jump(target, true);
        continue;
      }
      const action = table.phase === 'betting' ? step(table) : (dealHand(table), null);
      if (table.seq >= hand.seq) played = hand.round;
      await Promise.race([game.show(table, { action, deal: !action }), sleep(2500)]);
    }
  }

  return {
    sync(room) {
      if (!room.match) return;
      const key = `${room.code}:${room.matchNo}`;
      if (key !== matchKey) {
        matchKey = key;
        handKey = null;
        run += 1;
        played = open = 0;
        game.seat(fliesFor(room.lineup));
        table = matchTable(room.lineup);
        game.show(table, { jump: true });
      }
      const { hand } = room;
      const seeds = room.seeds || [];
      const next = hand && `${key}:${hand.round}`;
      if (freshHands) {
        if (!hand) {
          const idle = `${key}:idle`;
          if (handKey === idle) return;
          handKey = idle;
          run += 1;
          table = matchTable(room.lineup);
          game.show(table, { jump: true, betweenBets: room.match.phase === 'betting' });
          return;
        }
        if (next !== handKey) {
          handKey = next;
          run += 1;
          table = matchTable(room.lineup);
          prepareRound(table, hand.seed, hand.round);
          open = hand.round;
          startedAt = clock() - hand.elapsedMs;
          if (room.match.phase === 'playing') {
            game.show(table, { jump: true });
            follow(hand, run).catch((error) => console.warn('party playback', error));
          }
        } else if (hand.elapsedMs != null) startedAt = clock() - hand.elapsedMs;
        if (room.match.phase !== 'playing') {
          run += 1;
          jump(hand.seq);
          played = hand.round;
          if (hand.hash && hashTable(table) !== hand.hash) console.warn('party table drifted from the host; the host result stands');
        }
        return;
      }
      if (!hand || next !== handKey) {
        const want = hand ? hand.round - 1 : seeds.length;
        const called = !hand && open > want;
        if (!called && open > played && table.phase === 'betting') finish();
        if (called) { run += 1; handKey = null; }
        if (played < want || open > Math.max(played, want)) {
          run += 1;
          table = replayMatch(room.lineup, seeds.slice(0, want));
          played = open = want;
          if (!hand) game.show(table, { jump: true, betweenBets: room.match.phase === 'betting' });
        }
      }
      if (!hand) {
        if (room.match.phase === 'betting' && table.showcase) game.show(table, { jump: true, betweenBets: true });
        return;
      }
      if (next !== handKey) {
        handKey = next;
        run += 1;
        prepareRound(table, hand.seed, hand.round);
        open = hand.round;
        startedAt = clock() - hand.elapsedMs;
        game.show(table, { jump: true });
        if (room.match.phase === 'playing') follow(hand, run).catch((error) => console.warn('party playback', error));
      }
      if (room.match.phase !== 'playing') {
        run += 1;
        jump(hand.seq);
        played = hand.round;
        if (hand.hash && hashTable(table) !== hand.hash) console.warn('party table drifted from the host; the host result stands');
      }
    },
    pause() { pausedAt ??= now(); },
    resume() {
      if (pausedAt == null) return;
      startedAt += now() - pausedAt;
      pausedAt = null;
    },
    stop() {
      run += 1;
      matchKey = handKey = table = pausedAt = null;
    },
  };
}
