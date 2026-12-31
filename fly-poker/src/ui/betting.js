// Betting UI in the main HUD. The house runs in the browser by default (src/betting/);
// ?api=<url> opts into the remote API and ?dev=1 shows test controls.
//
//   const betting = initBetting({ playerNames, onDeal });
//   betting.balance                  cents
//   betting.onSettle(fn)             fn({ staked, returned, balance }) after every settled round; returns unsubscribe
//   betting.resetBankroll(cents)     start over with exactly this much
//   betting.setEnabled(false)        hide betting and stop opening rounds (party mode)
//   betting.setRebuyEnabled(false)   no free restart when broke
//
// Seat N is the Nth fly. <html data-bet="hidden|open|prompt"> drives the CSS.

import { sfx } from './sound.js';
import { createBettingClient } from '../betting/client.js';
import { HOUSE, roundCap } from '../betting/house.js';
import { createPoller, createSession } from '../betting/session.js';
import { describeResult, fitChip, fitStake, money, oddsText, payoutOf, paysText, slipSummary, splitStake } from '../betting/words.js';

const DEFAULTS = {
  playerNames: [],
  windowSeconds: 15,
  promptMs: 4000,
  resultHoldMs: 2600,   // how long a result has the stage before the next window opens
  resultMs: 6500,
  onDeal: null,         // deal the next hand; falls back to the HUD's [data-deal]
  onWindowOpen: null,   // solo table can clear the last hand once betting reopens
  dev: new URLSearchParams(location.search).get('dev') === '1',
};
const CHIPS = [100, 500, 2500, 10000];
const START = HOUSE.STARTING_BALANCE;

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}
function button(cls, text, onClick) {
  const b = el('button', cls, text);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}
function text(node, value) { if (node.textContent !== value) node.textContent = value; }
function restartAnim(node, cls) {
  node.classList.remove(cls);
  void node.offsetWidth;
  node.classList.add(cls);
}

export function initBetting(options = {}) {
  const cfg = { ...DEFAULTS, ...options };
  const root = document.documentElement;
  const transport = cfg.transport || createBettingClient({ search: location.search });
  const remote = transport.kind !== 'local';
  const session = createSession(transport, { players: cfg.playerNames, onChange: () => changed() });
  const S = session.state;

  const ui = {
    enabled: true, rebuy: true, chip: CHIPS[1], phase: 'hidden',
    left: 0, total: 0, tick: 0, lastTick: 0, promise: null, resolve: null,
    offerResolve: null, offerTimer: 0, offered: false,
    roundId: null, gen: 0, holding: null, result: null, resultTimer: 0, note: '', noteTimer: 0, busy: false,
  };
  const listeners = new Set();

  // ------------------------------------------------------------ DOM
  const barHost = document.querySelector('[data-bet-bar]');
  const betline = document.querySelector('[data-betline]');
  const roomEl = document.querySelector('[data-room]');
  const dock = document.querySelector('.dock');
  const hud = document.getElementById('hud') || document.body;

  const bank = el('div', 'bet-bank');
  const bankAmt = el('strong', 'bet-bank-amt');
  bank.append(el('i', 'bet-bank-back'), el('span', 'bet-bank-label', 'Bank'), bankAmt);
  bank.querySelector('.bet-bank-back').setAttribute('aria-hidden', 'true');
  const rebuyLabel = 'Restart with ' + money(START);
  const rebuyBtn = button('bet-rebuy', rebuyLabel, rebuy);
  const reopenBtn = button('bet-reopen', 'Place bets', () => openWindow());
  barHost?.append(bank, rebuyBtn, reopenBtn);

  // The strip above the seat cards: countdown, slip, chips, deal.
  const strip = el('div', 'bet-lock');
  strip.setAttribute('role', 'group');
  strip.setAttribute('aria-label', 'Betting');
  const timer = el('div', 'bet-timer');
  timer.setAttribute('role', 'timer');
  const timerNum = el('strong', 'bet-timer-num');
  const timerLabel = el('span', 'bet-timer-label');
  const timerBar = el('i', 'bet-timer-bar');
  timer.append(timerBar, timerNum, timerLabel);

  const slip = el('p', 'bet-slip');
  slip.setAttribute('aria-live', 'polite');
  const slipTop = el('span', 'bet-slip-top');
  const slipMain = el('b', 'bet-slip-main');
  slip.append(slipTop, slipMain);

  const chipRow = el('div', 'bet-chips');
  chipRow.setAttribute('role', 'radiogroup');
  chipRow.setAttribute('aria-label', 'Bet size');
  const chips = CHIPS.map((c) => {
    const b = button('bet-chip', money(c), () => { ui.chip = c; ui.custom = false; render(); });
    b.setAttribute('role', 'radio');
    b.dataset.chip = String(c);
    chipRow.append(b);
    return { c, b };
  });
  chipRow.addEventListener('keydown', (e) => {
    const dir = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!dir) return;
    e.preventDefault();
    const usable = chips.filter((x) => !x.b.disabled);
    const i = usable.findIndex((x) => x.c === ui.chip);
    const next = usable[(i + dir + usable.length) % usable.length];
    if (next) { ui.chip = next.c; render(); next.b.focus(); }
  });
  // Any other amount: type it, drag it, or scale it.
  const amountRow = el('div', 'bet-amount');
  amountRow.setAttribute('role', 'group');
  amountRow.setAttribute('aria-label', 'Custom bet size');
  const amountBox = el('label', 'bet-amount-box');
  const amountIn = el('input', 'bet-amount-in');
  amountIn.inputMode = 'numeric';
  amountIn.autocomplete = 'off';
  amountIn.maxLength = 7;
  amountIn.setAttribute('aria-label', 'Dollars per bet');
  amountBox.append(el('span', '', '$'), amountIn);
  const amountRange = el('input', 'bet-amount-range');
  amountRange.type = 'range';
  amountRange.min = '1';
  amountRange.step = '1';
  amountRange.setAttribute('aria-label', 'Bet size slider');
  const setStake = (cents) => { ui.chip = fitStake(cents, room()); ui.custom = true; render(); };
  const scaleBtn = (label, aria, fn) => {
    const b = button('bet-chip bet-scale', label, () => { amountIn.blur(); setStake(fn()); });
    b.setAttribute('aria-label', aria);
    return b;
  };
  const halfBtn = scaleBtn('½', 'Halve the bet size', () => ui.chip / 2);
  const doubleBtn = scaleBtn('2×', 'Double the bet size', () => ui.chip * 2);
  const maxBtn = scaleBtn('Max', 'Set the bet size to everything left', () => room());
  amountRow.append(amountBox, amountRange, halfBtn, doubleBtn, maxBtn);
  amountIn.addEventListener('focus', () => amountIn.select());
  amountIn.addEventListener('blur', () => render());
  amountIn.addEventListener('input', () => {
    const digits = amountIn.value.replace(/\D/g, '');
    const cents = Number(digits) * 100;
    const shown = cents > room() ? String(Math.floor(room() / 100)) : digits;
    if (amountIn.value !== shown) amountIn.value = shown;
    if (Number(shown) > 0) setStake(Number(shown) * 100);
  });
  amountIn.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') amountIn.blur();
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    setStake(ui.chip + (e.key === 'ArrowUp' ? 100 : -100));
    amountIn.value = String(ui.chip / 100);
  });
  amountRange.addEventListener('input', () => setStake(Number(amountRange.value) * 100));

  const clearBtn = button('bet-clear', 'Clear', () => withdraw());
  clearBtn.setAttribute('aria-label', 'Clear all bets');
  const dealBtn = button('bet-skip', 'Deal now', () => endWindow('skipped'));
  dealBtn.dataset.betDeal = '';
  strip.append(timer, slip, chipRow, amountRow, clearBtn, dealBtn);
  const stats = dock?.querySelector('[data-stats], .stats');
  if (stats) stats.before(strip);
  else (dock || barHost || document.body).append(strip);

  // Floating layer: result and the auto-play offer.
  const overlay = el('div', 'bet-overlay');
  const offerBtn = button('bet-alert', '', () => finishOffer(true));
  const offerTitle = el('span', 'bet-alert-mark', 'Bet on next hand');
  const offerSub = el('span', 'bet-alert-sub');
  const offerNum = el('b', 'bet-alert-num');
  const offerCopy = el('span', 'bet-alert-copy');
  offerCopy.append(offerTitle, offerSub);
  offerBtn.append(el('i', 'bet-alert-bar'), offerCopy, offerNum);

  const banner = el('div', 'bet-banner');
  banner.setAttribute('role', 'status');
  const bTitle = el('h3', 'bet-banner-title');
  const bBig = el('p', 'bet-banner-big');
  const bSub = el('p', 'bet-banner-sub');
  const bRebuy = button('bet-rebuy', rebuyLabel, rebuy);
  const bClose = button('bet-banner-close', '×', () => dismissResult());
  bClose.setAttribute('aria-label', 'Dismiss result');
  const bLayers = el('span', 'bet-banner-layers');
  bLayers.setAttribute('aria-hidden', 'true');
  bLayers.append(el('i'), el('i'), el('i'));
  banner.append(bLayers, bTitle, bBig, bSub, bRebuy, bClose);
  banner.addEventListener('click', (e) => { if (!e.target.closest('button')) dismissResult(); });
  overlay.append(offerBtn, banner);
  hud.append(overlay);

  // Keep floating pieces just above the dock, whatever its height.
  if (dock && 'ResizeObserver' in window) {
    new ResizeObserver(() => {
      const top = dock.getBoundingClientRect().top;
      if (top > 0) overlay.style.setProperty('--bet-floor', Math.round(innerHeight - top) + 'px');
    }).observe(dock);
  }

  if (cfg.dev) mountDev();
  function mountDev() {
    const menu = el('div', 'bet-wallet');
    menu.hidden = true;
    const toggle = button('bet-wallet-btn', 'Dev', (e) => { e.stopPropagation(); show(menu.hidden); });
    toggle.setAttribute('aria-expanded', 'false');
    function show(on) {
      menu.hidden = !on;
      toggle.setAttribute('aria-expanded', String(on));
      if (!on) return;
      const r = toggle.getBoundingClientRect();
      menu.style.right = Math.max(12, innerWidth - r.right) + 'px';
      menu.style.bottom = innerHeight - r.top + 16 + 'px';
    }
    menu.append(el('p', 'bet-wallet-title', 'Test money'));
    for (const [label, fn] of [
      ['Reset to $1,000', () => session.resetBankroll(START)],
      ['Add $1,000', () => session.deposit(100_000)],
      ['Set to $1', () => session.resetBankroll(100)],
      ['Set to $0', () => session.resetBankroll(0)],
    ]) menu.append(button('bet-wallet-opt', label, () => { show(false); act(fn); }));
    document.addEventListener('click', (e) => { if (!menu.hidden && !menu.contains(e.target)) show(false); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') show(false); });
    document.body.append(menu);
    barHost?.append(toggle);
  }

  const cards = new Map();
  function card(seat) {
    let c = cards.get(seat);
    if (c?.slot.isConnected) return c;
    const slot = document.querySelector(`[data-bet-seat="${seat}"]`);
    if (!slot) return null;
    c = { slot };
    const face = el('i', 'bet-plate-face');
    face.setAttribute('aria-hidden', 'true');
    c.odds = el('span', 'bet-odds');
    c.pays = el('b', 'bet-preview-amt');
    c.crowd = el('span', 'bet-crowd');
    const head = el('div', 'bet-head');
    head.append(c.odds, c.pays);
    c.less = button('bet-less', '−', () => {
      const mine = stakeOn(seat);
      if (mine) withdraw(seat, Math.min(ui.chip, mine));
    });
    c.btn = button('bet-btn', '', () => placeBet(seat));
    const actions = el('div', 'bet-actions');
    actions.append(c.less, c.btn);
    c.crowd.hidden = true;
    slot.replaceChildren(face, head, c.crowd, actions);
    slot.style.setProperty('--i', String(seat - 1));
    cards.set(seat, c);
    return c;
  }
  document.addEventListener('seats-built', () => render());

  // ------------------------------------------------------------ derived state
  const activeBets = () => S.bets.filter((b) => b.status === 'active');
  const stakeOn = (seat) => activeBets().reduce((s, b) => s + (b.seat === seat ? b.amount : 0), 0);
  const staked = () => activeBets().reduce((s, b) => s + b.amount, 0);
  const nameOf = (seat) => S.round?.players?.[seat - 1]?.name || S.players[seat - 1] || '';
  const isOpen = () => ui.enabled && S.online && S.round?.status === 'open';
  const isBroke = () => S.online && S.balance < HOUSE.MIN_BET && !activeBets().length && (!remote || !!S.round || ui.synced);
  const room = () => { const t = staked(); return Math.max(0, Math.min(S.balance, roundCap(S.balance, t) - t)); };
  function plateOf(seat) {
    return document.querySelector(`[data-bet-seat="${seat}"]`)?.closest('.seat')?.querySelector('.plate, [data-fly]');
  }
  function seatOut(seat) {
    if (document.documentElement.classList.contains('house-on')) return false;
    const plate = plateOf(seat);
    if (!plate) return false;
    const meta = (plate.querySelector('.meta')?.textContent || '').trim();
    if (/^out$/i.test(meta)) return true;
    const chipsEl = plate.querySelector('.chips');
    if (!chipsEl) return false;
    const raw = (chipsEl.dataset.odo || chipsEl.getAttribute('aria-label') || chipsEl.textContent || '').trim();
    if (!raw) return false;
    return Number(raw.replace(/[^\d]/g, '')) === 0;
  }
  function gameOver() {
    const street = document.querySelector('[data-street]')?.textContent || '';
    if (/game over/i.test(street)) return true;
    const dealBtn = document.querySelector('[data-deal]');
    return !!(dealBtn && !dealBtn.hidden && /game over/i.test(dealBtn.textContent || ''));
  }

  // ------------------------------------------------------------ actions
  function say(msg) {
    ui.note = msg;
    clearTimeout(ui.noteTimer);
    ui.noteTimer = setTimeout(() => { ui.note = ''; render(); }, 3000);
    render();
  }
  async function act(fn) {
    if (remote) { if (ui.busy) return; ui.busy = true; render(); }
    try { await fn(); } catch (err) { sfx('error'); say(err.message); } finally { ui.busy = false; render(); }
  }
  function placeBet(seat) {
    if (ui.phase !== 'open' || !isOpen() || seatOut(seat) || gameOver()) return;
    dismissResult();
    act(async () => {
      for (const part of splitStake(ui.chip)) await session.placeBet(seat, part);
      sfx('stake');
      const c = cards.get(seat);
      if (c) {
        restartAnim(c.slot, 'is-hit');
        clearTimeout(c.hitTimer);
        c.hitTimer = setTimeout(() => c.slot.classList.remove('is-hit'), 260);
      }
    });
  }
  function withdraw(seat, amount) {
    if (ui.phase !== 'open' || !isOpen()) return;
    act(async () => { await session.withdraw(seat, amount); sfx('unstake'); });
  }
  function rebuy() {
    if (!ui.rebuy) return;
    act(async () => {
      await session.rebuy();
      sfx('rebuy');
      ui.chip = CHIPS[1];
      ui.custom = false;
      dismissResult();
    });
  }

  // ------------------------------------------------------------ result
  session.onSettle((e) => {
    ui.roundId = null;
    if (!e.staked || !ui.enabled) return;
    ui.result = { ...describeResult(e), at: Date.now() };
    sfx(e.returned > e.staked ? 'won' : 'lost');
    paintResult();
    clearTimeout(ui.resultTimer);
    ui.resultTimer = setTimeout(dismissResult, cfg.resultMs);
  });
  function paintResult() {
    const r = ui.result;
    banner.hidden = !r;
    root.toggleAttribute('data-bet-result', !!r);
    if (!r) return;
    banner.dataset.kind = r.kind;
    bTitle.textContent = r.title;
    bTitle.style.setProperty('--n', r.title.length);
    bBig.textContent = r.amount;
    bSub.textContent = r.line;
    restartAnim(banner, 'is-in');
  }
  function dismissResult() {
    clearTimeout(ui.resultTimer);
    if (ui.result) { ui.result = null; paintResult(); }
    ui.holding?.();
  }

  // ------------------------------------------------------------ window lifecycle
  function setPhase(p) {
    ui.phase = p;
    root.dataset.bet = p;
    render();
  }

  async function openWindow({ seconds = cfg.windowSeconds, total = seconds, stillWanted, holdResult = false, skipHold = false } = {}) {
    if (!ui.enabled || gameOver() || (stillWanted && !stillWanted())) return 'aborted';
    const gen = ++ui.gen;
    const blocking = ui.offered;   // auto-play is waiting on this call
    ui.offered = false;
    finishOffer(false);
    abortWindow();
    ui.holding?.();

    const hold = Math.max(
      ui.result ? ui.result.at + cfg.resultHoldMs - Date.now() : 0,
      holdResult ? cfg.resultHoldMs : 0,
    );
    if (hold > 0 && !blocking && !skipHold) {
      await new Promise((resolve) => {
        const t = setTimeout(resolve, hold);
        ui.holding = () => { clearTimeout(t); resolve(); };
      });
      ui.holding = null;
      if (gen !== ui.gen) return 'aborted';
      if (!ui.enabled || gameOver() || (stillWanted && !stillWanted())) return 'aborted';
    }

    ui.opening = true;
    render();
    const ok = await session.open(seconds, blocking ? session.budgetMs : 8000);
    if (gen === ui.gen) ui.opening = false;
    if (gen !== ui.gen) return 'aborted';
    if (!ok) { render(); return 'offline'; }
    if (!ui.enabled || gameOver() || (stillWanted && !stillWanted())) { await session.cancel(); return 'aborted'; }

    ui.roundId = S.round.id;
    ui.total = total * 1000;
    ui.left = seconds * 1000;
    ui.lastTick = performance.now();
    ui.promise = new Promise((resolve) => { ui.resolve = resolve; });
    ui.tick = setInterval(tickWindow, 100);
    refit();
    paintTimer();
    setPhase('open');
    cfg.onWindowOpen?.();
    if (!remote) poller.start();
    return ui.promise;
  }

  // The countdown waits while the player reads help or a fly's brain, or is in another tab.
  const shared = () => root.classList.contains('house-on');
  const reading = () => !shared() && (document.hidden
    || !!document.querySelector('#brain .is-open, #brain.is-open, .fg.is-open, [data-howto]:not([hidden]), [data-help]:not([hidden]), [data-reset-confirm]:not([hidden])'));

  function tickWindow() {
    const now = performance.now();
    const dt = shared() ? now - ui.lastTick : Math.min(now - ui.lastTick, 1000);
    ui.lastTick = now;
    const paused = reading();
    if (paused !== ui.paused) { ui.paused = paused; paintTimer(); }
    if (paused) return;
    ui.left = Math.max(0, ui.left - dt);
    paintTimer();
    if (ui.left <= 0) endWindow('expired');
  }
  function paintTimer() {
    const secs = Math.ceil(ui.left / 1000);
    const low = secs <= 3;
    text(timerNum, String(secs));
    text(timerLabel, ui.paused ? 'Timer paused' : low ? 'Last call!' : 'Dealing in');
    timer.dataset.low = String(low);
    timer.setAttribute('aria-label', `Dealing in ${secs} seconds`);
    timerBar.style.transform = `scaleX(${ui.total ? ui.left / ui.total : 0})`;
  }
  function stopWindow() {
    clearInterval(ui.tick);
    if (!remote) poller.stop();
    const done = ui.resolve;
    ui.resolve = null;
    if (ui.phase === 'open') setPhase('hidden');
    return done;
  }
  async function endWindow(reason) {
    if (ui.phase !== 'open') return;
    const done = stopWindow();
    await session.lock();
    done?.(reason);
    if (reason === 'skipped' || reason === 'expired') deal();
  }
  function deal() {
    if (!ui.enabled) return;
    if (cfg.onDeal) cfg.onDeal();
    else document.querySelector('[data-deal]')?.click();
  }
  function abortWindow() { stopWindow()?.('aborted'); }

  function offer(ms = cfg.promptMs) {
    finishOffer(false);
    ui.offered = false;
    if (!ui.enabled || gameOver() || (isBroke() && !ui.rebuy)) return Promise.resolve(false);
    const again = S.lastBets.reduce((s, b) => s + b.amount, 0);
    offerTitle.textContent = isBroke() ? 'Out of chips? Restart' : again ? 'Change your bet' : 'Bet on next hand';
    offerSub.textContent = again && !isBroke()
      ? `Or wait to repeat ${money(again)}${S.lastBets.length === 1 ? ' on ' + nameOf(S.lastBets[0].seat) : ''}`
      : 'Or wait to watch this hand';
    const end = Date.now() + ms;
    const paint = () => text(offerNum, String(Math.max(1, Math.ceil((end - Date.now()) / 1000))));
    paint();
    offerBtn.style.setProperty('--ms', ms + 'ms');
    return new Promise((resolve) => {
      ui.offerResolve = resolve;
      setPhase('prompt');
      sfx('offer');
      ui.offerClock = setInterval(paint, 200);
      ui.offerTimer = setTimeout(() => finishOffer(false), ms);
    });
  }
  function finishOffer(yes) {
    clearTimeout(ui.offerTimer);
    clearInterval(ui.offerClock);
    const done = ui.offerResolve;
    ui.offerResolve = null;
    if (ui.phase === 'prompt') setPhase('hidden');
    if (done) { ui.offered = yes; done(yes); }
  }

  async function lock() {
    ui.gen++;
    ui.opening = false;
    ui.holding?.();
    finishOffer(false);
    dismissResult();
    if (!ui.enabled) return;
    if (ui.phase === 'open') return endWindow('locked');
    // A hand dealt with no round still feeds the odds history.
    if (!remote && !isOpen() && S.round?.status !== 'locked') await session.ensureOpen();
    await session.lock();
  }
  async function settle(seats) {
    if (!ui.enabled) return;
    ui.roundId = null;
    await session.settle(seats);
  }
  async function cancel() {
    ui.gen++;
    ui.opening = false;
    finishOffer(false);
    abortWindow();
    dismissResult();
    ui.roundId = null;
    await session.cancel();
  }

  // ------------------------------------------------------------ render
  function refit() {
    const left = room();
    if (!ui.custom) ui.chip = fitChip(CHIPS, ui.chip, left);
    else if (ui.chip > left && left >= HOUSE.MIN_BET) ui.chip = fitStake(left, left);
  }

  function changed() {
    ui.synced = true;
    if (ui.phase === 'open') refit();
    for (const fn of listeners) fn(S.round);
    render();
  }

  function render() {
    const r = S.round;
    const open = ui.phase === 'open';
    const bets = activeBets();
    const sum = slipSummary(bets, r);
    const broke = ui.enabled && isBroke();
    const canRebuy = broke && ui.rebuy;
    const left = room();
    const fits = ui.chip <= left;

    root.dataset.betOn = ui.enabled ? '1' : '0';
    root.toggleAttribute('data-bet-live', ui.enabled && !open && bets.length > 0);
    if (barHost) barHost.hidden = !ui.enabled;
    text(bankAmt, remote && !S.online ? '–' : money(S.balance));
    rebuyBtn.hidden = !canRebuy;
    bRebuy.hidden = !canRebuy;
    const hudDeal = document.querySelector('[data-deal]');
    const between = !hudDeal || (!hudDeal.hidden && !hudDeal.disabled);
    reopenBtn.hidden = !(ui.enabled && ui.phase === 'hidden' && !ui.opening && !ui.holding && !bets.length
      && !broke && between && r?.status !== 'locked' && S.online && !gameOver());

    if (betline) {
      const line = !ui.enabled ? ''
        : !S.online ? 'Betting server unreachable. You can keep watching.'
        : '';
      text(betline, line);
      betline.dataset.phase = !S.online ? 'offline' : r?.status || 'idle';
    }
    if (roomEl) text(roomEl, '');

    if (gameOver() && (ui.phase === 'open' || ui.phase === 'prompt' || ui.opening)) {
      cancel();
      return;
    }
    strip.hidden = !open;
    offerBtn.hidden = ui.phase !== 'prompt';
    if (open) {
      strip.classList.toggle('is-busy', ui.busy);
      slip.dataset.kind = ui.note ? 'err' : sum.count ? 'on' : '';
      if (ui.note) { text(slipTop, 'Bet not placed'); text(slipMain, ui.note); }
      else if (broke) { text(slipTop, 'Out of chips'); text(slipMain, ui.rebuy ? 'Restart to keep betting' : 'You are out'); }
      else if (!sum.count) { text(slipTop, 'Stake'); text(slipMain, 'Pick a fly'); }
      else { text(slipTop, 'On the table'); text(slipMain, money(sum.staked)); }
      for (const { c, b } of chips) {
        const on = c === ui.chip && fits;
        b.classList.toggle('is-on', on);
        b.setAttribute('aria-checked', String(on));
        b.disabled = c > left;
        b.tabIndex = on || (!fits && c === CHIPS[0]) ? 0 : -1;
      }
      clearBtn.disabled = !sum.count;
      const top = Math.floor(left / 100);
      const none = top < 1;
      const dollars = String(Math.floor(ui.chip / 100));
      if (document.activeElement !== amountIn && amountIn.value !== dollars) amountIn.value = dollars;
      amountRange.max = String(Math.max(1, top));
      if (amountRange.value !== dollars) amountRange.value = dollars;
      amountRange.style.setProperty('--k', `${top > 1 ? Math.min(100, ((ui.chip / 100 - 1) / (top - 1)) * 100) : 0}%`);
      amountIn.disabled = amountRange.disabled = maxBtn.disabled = none;
      halfBtn.disabled = none || ui.chip <= HOUSE.MIN_BET;
      doubleBtn.disabled = none || ui.chip >= top * 100;
    }

    for (let seat = 1; seat <= S.players.length; seat++) {
      const c = card(seat);
      if (!c) continue;
      const odds = r?.players?.[seat - 1]?.odds;
      const mine = stakeOn(seat);
      const out = seatOut(seat);
      c.slot.classList.toggle('has-mine', mine > 0);
      c.slot.classList.toggle('is-out', out);
      c.slot.toggleAttribute('inert', !open);
      if (!open && !mine) continue;
      const name = nameOf(seat);
      text(c.odds, oddsText(odds));
      const row = r?.players?.[seat - 1];
      c.crowd.hidden = !row?.shared;
      if (row?.shared) text(c.crowd, row.humans ? `${row.humans} backing` : 'No backers');
      text(c.pays, out && !mine ? 'Out' : !open && mine ? money(mine) + ' · ' + paysText(payoutOf(mine, odds)) : paysText(payoutOf(mine || ui.chip, odds)));
      c.less.hidden = !mine || !open;
      if (!open) continue;
      c.less.setAttribute('aria-label', `Take ${money(Math.min(ui.chip, mine))} off ${name}`);
      c.btn.disabled = out || !fits || !isOpen();
      text(c.btn, out ? 'Out' : broke ? 'No chips' : !fits ? 'Limit hit' : (mine ? '+' : '') + money(ui.chip));
      c.btn.setAttribute('aria-label', out
        ? `${name} is out and cannot be backed`
        : fits
          ? `Bet ${money(ui.chip)} on ${name}. Pays ${money(payoutOf(mine + ui.chip, odds))} if ${name} wins.`
          : `${name}: no more room to bet this hand`);
    }
  }

  // The reopen button depends on the HUD's deal button.
  const hudDealBtn = document.querySelector('[data-deal]');
  if (hudDealBtn) new MutationObserver(() => render()).observe(hudDealBtn, { attributes: true, attributeFilter: ['hidden', 'disabled'], childList: true, characterData: true, subtree: true });
  const streetEl = document.querySelector('[data-street]');
  if (streetEl) new MutationObserver(() => render()).observe(streetEl, { childList: true, characterData: true, subtree: true });
  const statsEl = document.querySelector('[data-stats], .stats');
  if (statsEl) new MutationObserver(() => render()).observe(statsEl, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['class'] });

  const poller = createPoller(() => session.refresh(), remote ? 1500 : 700, {
    paused: () => document.hidden || !ui.enabled,
  });

  function setEnabled(on) {
    on = !!on;
    if (on === ui.enabled) return;
    ui.enabled = on;
    if (!on) { cancel(); poller.stop(); }
    else if (remote) poller.start();
    setPhase('hidden');
  }

  paintResult();
  setPhase('hidden');
  session.refresh();
  if (remote) poller.start();

  return {
    refresh: () => session.refresh(),
    render,
    ensureOpen: () => (ui.enabled ? session.ensureOpen() : Promise.resolve()),
    openWindow,
    offer,
    cancelOffer: () => finishOffer(false),
    waitWindow: () => (ui.phase === 'open' && ui.promise) || Promise.resolve('closed'),
    get windowOpen() { return ui.phase === 'open'; },
    get readyToDeal() { return !!ui.roundId && (remote || (S.round?.status === 'locked' && S.round.id === ui.roundId)); },
    lock,
    settle,
    cancel,
    rebet: () => (ui.enabled ? session.rebet() : Promise.resolve(0)),
    forget: () => session.forget(),
    setPlayers(names) { session.setPlayers(names); render(); },
    isOpen,
    get online() { return ui.enabled && S.online; },
    onRoundUpdate(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    get round() { return S.round; },

    get balance() { return S.balance; },
    onSettle: (fn) => session.onSettle(({ staked, returned, balance }) => fn({ staked, returned, balance })),
    resetBankroll(cents = START) {
      dismissResult();
      ui.chip = CHIPS[1];
      ui.custom = false;
      return session.resetBankroll(cents);
    },
    setEnabled,
    get enabled() { return ui.enabled; },
    setRebuyEnabled(on) { ui.rebuy = !!on; render(); },
  };
}
