/** Public table UI: title entry, clock sync, mid-hand join, visit wallet. */
import { turnLine } from '../ui/hud-model.js';
import { fliesFor, handWinners } from '../party/engine.js';
import { createPlayback } from '../party/playback.js';
import { createVisitHouse } from './visit.js';

const POLL_MS = 2000;
const WATCH_MS = 250;

function injectCss() {
  if (document.querySelector('link[data-house-css]')) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = new URL('./house.css', import.meta.url).href;
  link.dataset.houseCss = '';
  document.head.append(link);
}

export function mountHouse({ title, hud, game, betting, gate }) {
  if (!title?.root || !game || !betting || !gate) return null;
  injectCss();
  const params = new URLSearchParams(location.search);
  const fast = params.get('table') === 'fast' || params.get('party') === 'fast';
  const visit = createVisitHouse({ fast });
  const playback = createPlayback(game, { freshHands: true });

  const bar = document.createElement('div');
  bar.className = 'house-bar';
  bar.hidden = true;
  bar.innerHTML = '<button type="button" class="ui-btn sh-wedge sh-wedge--ghost" data-house-leave>Leave</button><p><b>Public table</b> <span data-house-note role="status"></span></p>';
  hud.root.querySelector('.dock-top').prepend(bar);
  const noteEl = bar.querySelector('[data-house-note]');

  const enterBtn = document.createElement('button');
  enterBtn.type = 'button';
  enterBtn.className = 'ui-btn sh-wedge sh-wedge--ghost';
  enterBtn.dataset.table = '';
  enterBtn.textContent = 'Watch the table';
  title.root.querySelector('.title-actions')?.append(enterBtn);

  let live = false;
  let gen = 0;
  let timer = 0;
  let watch = 0;
  let snap = null;
  let snapAt = 0;
  let paidRound = 0;
  let shownRound = 0;
  let opening = false;
  let failed = '';

  const note = (text) => { if (noteEl.textContent !== text) noteEl.textContent = text; };

  function roomFrom(s) {
    return {
      code: 'TABLE',
      matchNo: 1,
      lineup: s.lineup,
      seeds: [],
      match: { phase: s.phase },
      hand: s.phase === 'betting' ? null : { ...s.hand, elapsedMs: s.hand.elapsedMs + (performance.now() - snapAt) },
    };
  }

  /** Runs often, so the status and the payout land with the end of the hand on screen. */
  function follow() {
    if (!live) return;
    if (failed) { note(failed); return; }
    if (!snap) { note('Joining…'); return; }
    if (snap.phase === 'betting') { note('Betting is open'); return; }
    const state = game.state();
    const over = shownRound === snap.round && state.handNumber === snap.round && !state.handLive && state.lastSettlement;
    if (!over) { note('Hand in play'); return; }
    const left = snap.leftMs - (performance.now() - snapAt) + (snap.phase === 'playing' ? snap.pace.holdMs : 0);
    note(`${turnLine(state)} · next hand in ${Math.max(1, Math.ceil(left / 1000))}s`);
    if (paidRound !== snap.round) {
      paidRound = snap.round;
      const seats = snap.winnerSeats || handWinners(state.lastSettlement).map((id) => snap.lineup.indexOf(id) + 1).filter((n) => n > 0);
      if (seats.length) betting.settle(seats).catch(() => {});
    }
  }

  async function tick() {
    clearTimeout(timer);
    if (!live || document.hidden) return;
    const mine = gen;
    let wait = POLL_MS;
    try {
      const next = await visit.pull({ fresh: true });
      if (mine !== gen) return;
      snap = next;
      snapAt = performance.now();
      failed = '';
      wait = Math.max(150, Math.min(POLL_MS, snap.leftMs + 60));
      if (snap.phase !== 'betting' && betting.windowOpen) await betting.lock();
      await betting.refresh();
      if (mine !== gen) return;
      if (snap.phase === 'betting' && !betting.windowOpen && !opening && snap.leftMs > 800) {
        opening = true;
        betting.openWindow({ seconds: snap.leftMs / 1000, total: snap.pace.betMs / 1000, skipHold: true, stillWanted: () => mine === gen })
          .catch(() => {})
          .finally(() => { if (mine === gen) opening = false; });
      }
      playback.sync(roomFrom(snap));
      shownRound = snap.round;
    } catch (err) {
      if (mine !== gen) return;
      failed = `${err.name === 'TimeoutError' || err.name === 'TypeError' ? 'Lost the table' : err.message || 'The table is unavailable'}. Retrying…`;
    }
    follow();
    timer = setTimeout(tick, wait);
  }

  async function enter() {
    if (live) return;
    live = true;
    gen += 1;
    snap = null;
    failed = '';
    paidRound = shownRound = 0;
    opening = false;
    gate.current = visit;
    hud.setShared(true);
    game.enter({ house: true });
    betting.setEnabled(true);
    betting.setRebuyEnabled(true);
    bar.hidden = false;
    game.seat(fliesFor(visit.snap()?.lineup || ['vera', 'buzz', 'nib', 'callie', 'mani', 'soni']));
    follow();
    watch = setInterval(follow, WATCH_MS);
    tick();
  }

  function leave() {
    if (!live) return;
    live = false;
    gen += 1;
    clearTimeout(timer);
    clearInterval(watch);
    playback.stop();
    betting.cancel();
    gate.current = gate.solo;
    bar.hidden = true;
    game.leave();
    hud.setShared(false);
    betting.forget();
    betting.refresh();
    if (params.has('table')) {
      const url = new URL(location.href);
      url.searchParams.delete('table');
      history.replaceState(null, '', url);
    }
  }

  enterBtn.addEventListener('click', enter);
  bar.querySelector('[data-house-leave]').addEventListener('click', leave);
  document.addEventListener('visibilitychange', () => {
    if (live && !document.hidden) tick();
  });

  if (params.get('table') === '1' || params.get('table') === 'fast') enter();

  return { enter, leave, get active() { return live; } };
}
