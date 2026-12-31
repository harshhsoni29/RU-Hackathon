/** Table controls and the contender strip. Inspection lives in the brain panel. */

import { sfx } from './sound.js';
import { bindFling, bindRubber, setOdometer, staggerIn } from './ux.js';
import {
  DEFAULT_SPEED, SPEEDS, keepBetline, nextSpeed, primaryAction, seatStatus, sessionOver, sharedTableWords, streetLabel, winnerSummary,
} from './hud-model.js';

const HINT_KEY = 'fly-howto-v2';
const LOG_STORE = 'fly-log-open-v4';
const SPEED_STORE = 'fly-speed-v1';

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[ch]));
}

function actionText(ev) {
  const amount = ev.amount ? ` <b class="amt">${esc(ev.amount)}</b>` : '';
  if (ev.action === 'raise') return `raises to <b class="amt">${esc(ev.raiseTo ?? ev.amount ?? '')}</b>`;
  if (ev.action === 'bet') return `bets${amount}`;
  if (ev.action === 'call') return `calls${amount}`;
  if (ev.action === 'fold') return 'folds';
  if (ev.action === 'check') return 'checks';
  if (ev.handEnded) return 'ends the hand';
  return esc(ev.action || '');
}

const STACK = '<span class="sh-stack" aria-hidden="true"><i></i><i></i><i></i></span>';

export function mountHud() {
  const root = document.createElement('div');
  root.id = 'hud';
  root.hidden = true;
  root.innerHTML = `
    <header class="top">
      <div class="brand sh-tab">
        <h1>Full House<span class="brand-flies">flies</span></h1>
        <p class="room-pulse" data-room hidden></p>
      </div>
      <div class="status sh-slab">
        <p class="street" data-street>Ready</p>
        <p class="sub" data-sub>Place your bets, then deal</p>
        <p class="betline" data-betline hidden></p>
        <div class="board-row" data-board aria-label="Community cards"></div>
      </div>
      <div class="potline sh-badge">
        <p class="pot-label">Pot</p>
        <p class="pot" data-pot>0</p>
        <p class="sub" data-note></p>
        <i class="hand-track" data-track aria-hidden="true" hidden></i>
      </div>
    </header>
    <aside class="party-hud" data-party-hud hidden></aside>
    <p class="brain-hint sh-slab" data-brain-hint>Pick a fly to open its brain</p>
    <button type="button" class="sound-btn" data-sound aria-label="Sound effects"></button>
    <button type="button" class="leave-btn" data-leave data-tip="Back to the title screen"><span aria-hidden="true">‹</span> Leave</button>
    <button type="button" class="guide-tab" data-guide-open aria-haspopup="dialog" aria-label="Open fly guide">Flies</button>
    <aside class="log-drawer" data-log-drawer aria-label="Action log">
      <button type="button" class="log-tab" data-log-tab aria-controls="action-log">Log</button>
      <div class="log sh-side" id="action-log" data-log></div>
    </aside>
    <div class="hud-scrim" data-scrim aria-hidden="true"></div>
    <div class="howto sh-dialog" data-howto hidden role="dialog" aria-labelledby="howto-title">
      ${STACK}
      <h2 class="sh-dialog-title" id="howto-title">How to play</h2>
      <div class="sh-dialog-body">
        <p>Bet play money on the fly you think will win, then deal and step through each move. Pick any fly to see how it thinks.</p>
        <button type="button" class="ui-btn ui-btn--primary sh-wedge" data-howto-ok>Got it</button>
      </div>
    </div>
    <div class="help-pop sh-dialog" data-help hidden role="dialog" aria-labelledby="help-title" aria-modal="true">
      ${STACK}
      <h2 class="sh-dialog-title" id="help-title">Help</h2>
      <div class="sh-dialog-body">
        <ul>
          <li><kbd>D</kbd> Deal a hand</li>
          <li><kbd>N</kbd> Next move</li>
          <li><kbd>A</kbd> Play or pause auto-play</li>
          <li>Pick a fly, or its name plate, to open its brain</li>
          <li>Top view looks straight down at the table</li>
        </ul>
        <button type="button" class="ui-btn sh-wedge sh-wedge--ghost" data-help-close>Close</button>
      </div>
    </div>
    <div class="winner-call" data-winner hidden>
      <p class="winner-kicker">Hand over</p>
      <p class="winner-name" data-winner-name></p>
      <p class="winner-hand" data-winner-hand></p>
    </div>
    <footer class="dock">
      <div class="undo-toast sh-slab" data-undo-toast role="status" hidden><span data-undo-text></span><button type="button" data-undo>Undo</button></div>
      <div class="dock-top">
        <div class="controls">
          <button type="button" class="ui-btn ui-btn--primary sh-wedge hud-primary" data-deal>Deal</button>
          <button type="button" class="ui-btn ui-btn--primary sh-wedge hud-primary" data-next hidden>Next move</button>
          <button type="button" class="ui-btn ui-btn--primary sh-wedge hud-primary" data-new-table hidden>New table</button>
          <button type="button" class="ui-btn sh-slab hud-auto" data-auto aria-pressed="false">Play</button>
          <button type="button" class="ui-btn sh-slab hud-speed" data-speed-cycle aria-label="Speed">1×</button>
          <input type="range" min="1" max="19" value="15" data-speed hidden />
          <span data-speed-label hidden>0.7s</span>
          <button type="button" class="ui-btn sh-slab" data-more aria-expanded="false" aria-controls="hud-more">More</button>
          <div class="hud-more sh-menu" id="hud-more" data-more-panel hidden>
            <button type="button" class="sh-menu-item" data-reset>New table</button>
            <button type="button" class="sh-menu-item" data-log-open>Action log</button>
            <button type="button" class="sh-menu-item" data-help-open>Help</button>
          </div>
        </div>
        <div class="bet-bar" data-bet-bar></div>
      </div>
      <div class="stats" data-stats></div>
    </footer>
    <p class="error sh-slab" data-error hidden></p>
  `;
  document.body.appendChild(root);

  const street = root.querySelector('[data-street]');
  const sub = root.querySelector('[data-sub]');
  const pot = root.querySelector('[data-pot]');
  const note = root.querySelector('[data-note]');
  const boardRow = root.querySelector('[data-board]');
  const log = root.querySelector('[data-log]');
  const stats = root.querySelector('[data-stats]');
  const error = root.querySelector('[data-error]');
  const deal = root.querySelector('[data-deal]');
  const next = root.querySelector('[data-next]');
  const newTable = root.querySelector('[data-new-table]');
  const auto = root.querySelector('[data-auto]');
  const reset = root.querySelector('[data-reset]');
  const speed = root.querySelector('[data-speed]');
  const speedLabel = root.querySelector('[data-speed-label]');
  const speedBtn = root.querySelector('[data-speed-cycle]');
  const partyHud = root.querySelector('[data-party-hud]');
  const howto = root.querySelector('[data-howto]');
  const help = root.querySelector('[data-help]');
  const track = root.querySelector('[data-track]');
  const undoToast = root.querySelector('[data-undo-toast]');
  const undoText = root.querySelector('[data-undo-text]');
  const moreBtn = root.querySelector('[data-more]');
  const morePanel = root.querySelector('[data-more-panel]');
  const winnerCall = root.querySelector('[data-winner]');
  const winnerName = root.querySelector('[data-winner-name]');
  const winnerHand = root.querySelector('[data-winner-hand]');
  const brainHint = root.querySelector('[data-brain-hint]');
  const betline = root.querySelector('[data-betline]');

  let speedId = SPEEDS.some((s) => s.id === localStorage.getItem(SPEED_STORE))
    ? localStorage.getItem(SPEED_STORE)
    : DEFAULT_SPEED.id;

  const logDrawer = root.querySelector('[data-log-drawer]');
  const logTab = root.querySelector('[data-log-tab]');
  function setLogOpen(open) {
    logDrawer.classList.toggle('open', open);
    logTab.setAttribute('aria-expanded', String(open));
    logTab.title = open ? 'Hide the action log' : 'Show the action log';
    log.inert = !open;
    localStorage.setItem(LOG_STORE, open ? '1' : '0');
  }
  logTab.addEventListener('click', () => setLogOpen(!logDrawer.classList.contains('open')));
  setLogOpen(localStorage.getItem(LOG_STORE) === '1');
  bindRubber(log);
  bindFling(logDrawer, { axis: 'x', sign: 1, onClose: () => setLogOpen(false) });

  function markDialogs() {
    const open = !help.hidden || !howto.hidden;
    root.classList.toggle('has-dialog', open);
  }

  function setMore(open) {
    morePanel.hidden = !open;
    moreBtn.setAttribute('aria-expanded', String(open));
    root.classList.toggle('has-menu', open);
  }
  moreBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    setMore(morePanel.hidden);
  });
  document.addEventListener('click', (event) => {
    if (!morePanel.hidden && !morePanel.contains(event.target) && event.target !== moreBtn) setMore(false);
  });

  function setHelp(open) {
    help.hidden = !open;
    markDialogs();
    if (open) help.querySelector('[data-help-close]').focus();
  }

  /** Says what just happened and offers a way back for a few seconds. Hovering or focusing it holds the clock. */
  const UNDO_MS = 7000;
  let undo = null;
  let undoTimer = 0;
  function hideUndo() {
    clearTimeout(undoTimer);
    undo = null;
    undoToast.hidden = true;
  }
  function holdUndo(on) {
    clearTimeout(undoTimer);
    if (!on && undo) undoTimer = setTimeout(hideUndo, UNDO_MS);
  }
  function showUndo(message, fn) {
    undo = fn;
    undoText.textContent = message;
    undoToast.hidden = false;
    holdUndo(false);
  }
  undoToast.addEventListener('pointerenter', () => holdUndo(true));
  undoToast.addEventListener('pointerleave', () => holdUndo(false));
  undoToast.addEventListener('focusin', () => holdUndo(true));
  undoToast.addEventListener('focusout', () => holdUndo(false));
  root.querySelector('[data-undo]').addEventListener('click', () => {
    const back = undo;
    hideUndo();
    back?.();
  });

  root.querySelector('[data-help-open]').addEventListener('click', () => {
    setMore(false);
    setHelp(true);
  });
  root.querySelector('[data-help-close]').addEventListener('click', () => setHelp(false));
  root.querySelector('[data-log-open]').addEventListener('click', () => {
    setMore(false);
    setLogOpen(true);
  });

  if (localStorage.getItem(HINT_KEY) !== '1') {
    howto.hidden = false;
    markDialogs();
  }
  function closeHowto() {
    howto.hidden = true;
    localStorage.setItem(HINT_KEY, '1');
    markDialogs();
  }
  root.querySelector('[data-howto-ok]').addEventListener('click', closeHowto);
  root.querySelector('[data-scrim]').addEventListener('click', () => {
    if (!help.hidden) setHelp(false);
    if (!howto.hidden) closeHowto();
  });

  function hideBrainHint() {
    if (brainHint.hidden) return;
    brainHint.hidden = true;
  }

  const handlers = { deal: [], next: [], auto: [], reset: [], select: [], leave: [] };
  const leaveBtn = root.querySelector('[data-leave]');
  leaveBtn.addEventListener('click', async () => {
    hideUndo();
    setMore(false);
    leaveBtn.disabled = true;
    try { await Promise.all(handlers.leave.map((fn) => fn())); } finally { leaveBtn.disabled = false; }
  });
  deal.addEventListener('click', () => {
    hideBrainHint();
    handlers.deal.forEach((fn) => fn());
  });
  next.addEventListener('click', () => {
    hideBrainHint();
    handlers.next.forEach((fn) => fn());
  });
  newTable.addEventListener('click', () => handlers.reset.forEach((fn) => fn()));
  auto.addEventListener('click', () => handlers.auto.forEach((fn) => fn()));
  reset.addEventListener('click', () => {
    setMore(false);
    for (const fn of handlers.reset) {
      Promise.resolve(fn()).then((done) => { if (done) showUndo(done.message, done.undo); });
    }
  });
  stats.addEventListener('click', (event) => {
    const button = event.target.closest('[data-fly]');
    if (!button) return;
    hideBrainHint();
    handlers.select.forEach((fn) => fn(button.dataset.fly, button));
  });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (!help.hidden) setHelp(false);
    if (!howto.hidden) closeHowto();
    if (!morePanel.hidden) setMore(false);
  });

  function delayMs() {
    return (SPEEDS.find((s) => s.id === speedId) || DEFAULT_SPEED).ms;
  }
  function paintSpeed() {
    const preset = SPEEDS.find((s) => s.id === speedId) || DEFAULT_SPEED;
    speedBtn.textContent = preset.label;
    speedBtn.title = `${preset.name} · ${preset.ms / 1000}s between moves`;
    speedLabel.textContent = `${(preset.ms / 1000).toFixed(1)}s`;
    speed.value = String(Math.max(1, Math.min(19, 21 - Math.round(preset.ms / 100))));
  }
  speedBtn.addEventListener('click', () => {
    speedId = nextSpeed(speedId).id;
    localStorage.setItem(SPEED_STORE, speedId);
    paintSpeed();
  });
  paintSpeed();

  function paintBetline() {
    const show = keepBetline(betline.dataset.phase, betline.textContent);
    if (betline.hidden === show) betline.hidden = !show;
  }
  new MutationObserver(paintBetline).observe(betline, { attributes: true, attributeFilter: ['data-phase'], childList: true, characterData: true, subtree: true });
  paintBetline();

  let lastWinnerHand = null;
  let winnerTimer = 0;
  let winnerIds = [];

  function paintWinner(state) {
    const summary = winnerSummary(state);
    if (state?.handLive) {
      winnerCall.hidden = true;
      winnerIds = [];
      return;
    }
    if (!summary) {
      lastWinnerHand = null;
      winnerIds = [];
      clearTimeout(winnerTimer);
      winnerCall.classList.remove('is-in');
      winnerCall.hidden = true;
      return;
    }
    winnerIds = summary.ids;
    if (summary.hand === lastWinnerHand) return;
    lastWinnerHand = summary.hand;
    winnerName.textContent = `${summary.names} ${summary.verb}`;
    winnerHand.textContent = `${summary.amount} · ${summary.detail}`;
    winnerCall.hidden = false;
    winnerCall.classList.remove('is-in');
    requestAnimationFrame(() => winnerCall.classList.add('is-in'));
    clearTimeout(winnerTimer);
    winnerTimer = setTimeout(() => {
      winnerCall.classList.remove('is-in');
      winnerCall.hidden = true;
    }, 3200);
  }

  function syncPartyHud() {
    partyHud.hidden = partyHud.childElementCount === 0 && !partyHud.textContent.trim();
  }
  syncPartyHud();
  new MutationObserver(syncPartyHud).observe(partyHud, { childList: true, subtree: true, characterData: true });

  let shared = false;
  let lastRender = null;
  let recap = '';
  function render(state, opts = {}) {
    const { busy = false, selectedId = null } = opts;
    lastRender = [state, opts];
    const live = Boolean(state?.handLive);
    const action = primaryAction(state, busy);
    street.textContent = streetLabel(state);
    const actor = state?.seats?.find((seat) => seat.isActor);
    sub.textContent = actor ? `${actor.name} to act` : (state?.message || (live ? 'Hand in play' : 'Place your bets, then deal'));
    setOdometer(pot, String(state?.pot ?? 0));
    note.textContent = state?.handNumber ? (state.handLimit ? `${state.handNumber} of ${state.handLimit}` : `Hand ${state.handNumber}`) : '';
    const over = !shared && sessionOver(state);
    track.hidden = shared || !state?.handLimit || !state.handNumber;
    if (!track.hidden) {
      track.style.setProperty('--of', state.handLimit);
      track.style.setProperty('--at', state.handNumber);
    }
    root.toggleAttribute('data-session-over', over);
    if (over && recap) sub.textContent = recap;
    if (shared) {
      const words = sharedTableWords(state);
      street.textContent = words.street;
      sub.textContent = words.sub;
      note.textContent = 'Live';
    }
    deal.disabled = busy || !state?.canDeal;
    next.disabled = busy || !live;
    deal.hidden = action.kind !== 'deal';
    next.hidden = action.kind !== 'next';
    newTable.hidden = !over;
    newTable.disabled = busy;
    auto.disabled = over;
    if (action.kind === 'deal') deal.textContent = action.label;
    boardRow.innerHTML = (state?.board || []).map(cardChip).join('');
    paintLog(state);
    paintWinner(state);
    paintStats(state, selectedId);
    syncPartyHud();
  }

  /** One column per fly: a bet card ([data-bet-seat], filled by betting.js) above the name plate. Updated in place so bet buttons survive renders. */
  function paintStats(state, selectedId) {
    const seats = state?.seats || [];
    const key = seats.map((seat) => seat.id).join('|');
    if (stats.dataset.key !== key) {
      stats.dataset.key = key;
      stats.style.setProperty('--cols', String(Math.max(1, seats.length)));
      stats.innerHTML = seats.map((seat, i) => `
        <div class="seat">
          <div class="bet-slot" data-bet-seat="${i + 1}"></div>
          <button type="button" class="plate sh-cut" data-fly="${esc(seat.id)}" data-tip="Open ${esc(seat.name)}'s brain">
            <span class="who"></span>
            <span class="chips"></span>
            <span class="meta"></span>
            <span class="hand"></span>
          </button>
        </div>`).join('');
      staggerIn(stats.querySelectorAll('.plate'), 36);
      document.dispatchEvent(new CustomEvent('seats-built'));
    }
    seats.forEach((seat, i) => {
      const col = stats.children[i];
      if (!col) return;
      const accent = seat.colorHex || `#${Number(seat.color || 0).toString(16).padStart(6, '0')}`;
      col.style.setProperty('--fly', accent);
      const plate = col.querySelector('.plate');
      plate.classList.toggle('acting', !!seat.isActor);
      plate.classList.toggle('picked', seat.id === selectedId);
      plate.classList.toggle('folded', !!seat.folded || seat.stack === 0);
      plate.querySelector('.who').textContent = seat.name;
      setOdometer(plate.querySelector('.chips'), seat.stack);
      plate.querySelector('.meta').textContent = seatStatus(seat, state, winnerIds);
      const handHtml = (seat.holeCards || []).map(cardChip).join('');
      const handEl = plate.querySelector('.hand');
      if (handEl.dataset.html !== handHtml) {
        handEl.dataset.html = handHtml;
        handEl.innerHTML = handHtml;
      }
    });
  }

  const SUIT_GLYPH = { h: '♥', d: '♦', c: '♣', s: '♠' };
  function cardChip(card) {
    const rank = card?.rank ?? card?.code?.[0];
    const suit = String(card?.suit ?? card?.code?.[1] ?? '').toLowerCase();
    if (!rank || !SUIT_GLYPH[suit]) return '';
    const red = suit === 'h' || suit === 'd' ? ' red' : '';
    return `<span class="pcard${red}">${esc(rank === 'T' ? '10' : rank)}${SUIT_GLYPH[suit]}</span>`;
  }

  let shownKey = null;
  let shownEvents = new Set();
  function paintLog(state) {
    const seats = Object.fromEntries((state?.seats || []).map((seat) => [seat.id, seat]));
    const events = (state?.lastActions || []).slice(-14);
    const ids = events.map((ev) => `${ev.handNumber}:${ev.seq}:${ev.flyId}:${ev.action}`);
    const key = ids.join('|');
    if (key === shownKey) return;
    shownKey = key;
    const seen = shownEvents;
    shownEvents = new Set(ids);
    if (!events.length) {
      log.innerHTML = '<p class="log-title">Action log</p><p class="empty">No actions yet.</p>';
      return;
    }
    const rows = ['<p class="log-title">Action log</p>'];
    let hand = null;
    events.forEach((ev, i) => {
      if (ev.handNumber !== hand) {
        hand = ev.handNumber;
        rows.push(`<p class="hand-break"><span>${shared ? 'This hand' : `Hand ${esc(hand)}`}</span></p>`);
      }
      const seat = seats[ev.flyId];
      const accent = seat ? seat.colorHex || `#${Number(seat.color || 0).toString(16).padStart(6, '0')}` : 'var(--ink)';
      rows.push(`<p class="log-row${seen.has(ids[i]) ? '' : ' fresh'}" data-act="${ev.handEnded ? 'win' : esc(ev.action || '')}">`
        + `<b class="who" style="color:${esc(accent)}">${esc(seat?.name || ev.flyId || 'Someone')}</b> ${actionText(ev)}`
        + `<span class="st">${esc(ev.street || '')}</span></p>`);
    });
    log.innerHTML = rows.join('');
    log.scrollTop = log.scrollHeight;
  }

  return {
    root,
    delayMs,
    render,
    setAuto(on) {
      auto.classList.toggle('on', on);
      auto.setAttribute('aria-pressed', String(on));
      auto.textContent = on ? 'Pause' : 'Play';
    },
    setError(message) {
      if (message && (error.hidden || error.textContent !== message)) sfx('error');
      error.hidden = !message;
      error.textContent = message || '';
    },
    /** Public table: hide the solo walkthrough and hand numbers. */
    setShared(on) {
      shared = Boolean(on);
      howto.hidden = shared || localStorage.getItem(HINT_KEY) === '1';
      markDialogs();
      shownKey = null;
      if (lastRender) render(...lastRender);
    },
    show() {
      root.hidden = false;
      root.classList.add('is-in');
    },
    dealButton: deal,
    /** The player's result, shown in the header once the session is over. */
    setRecap(text) {
      recap = text;
      if (lastRender) render(...lastRender);
    },
    hideUndo,
    onDeal(fn) { handlers.deal.push(fn); },
    onNext(fn) { handlers.next.push(fn); },
    onAuto(fn) { handlers.auto.push(fn); },
    onReset(fn) { handlers.reset.push(fn); },
    onSelect(fn) { handlers.select.push(fn); },
    onLeave(fn) { handlers.leave.push(fn); },
  };
}
