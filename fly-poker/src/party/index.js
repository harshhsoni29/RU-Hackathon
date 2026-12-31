/** Party mode: lobby controls in [data-party-slot], standings in [data-party-hud], and the match flow. */
import { sfx } from '../ui/sound.js';
import { roomCue, screenCue } from '../ui/sound-cues.js';
import { normalizeRoomCode, roomFromSearch, roomLink } from './codes.js';
import { createPlayback } from './playback.js';
import { MSG, cleanName } from './schema.js';
import { addMatch, loadRecord, saveRecord } from './records.js';
import { TABS, callView, guideFacts, canFinish, modeNote, dockView, endView, halftimeView, lobbyView, roomView, sideShell, sideView, standingsView } from './views.js';

const NICK_KEY = 'fly-party-nick';
const MODE_KEY = 'fly-party-mode';
const END_DELAY_MS = 2600;

function injectCss() {
  if (document.querySelector('link[data-party-css]')) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = new URL('../ui/party.css', import.meta.url).href;
  link.dataset.partyCss = '';
  document.head.append(link);
}

function store(value, key = NICK_KEY) {
  try {
    if (value === undefined) return localStorage.getItem(key) || '';
    localStorage.setItem(key, value);
  } catch { /* private mode */ }
  return '';
}

/** ?party=fast shortens every timer. Used for testing. */
function configFromUrl() {
  if (new URLSearchParams(location.search).get('party') !== 'fast') return undefined;
  return { rounds: 4, betMs: 5000, dealMs: 650, stepMs: 190, handMaxMs: 3000, tailMs: 380, holdMs: 1800, halftimeMs: 6000, lobbyMs: 3000, botMs: [200, 800] };
}

function make(tag, cls, parent) {
  const node = document.createElement(tag);
  node.className = cls;
  parent.append(node);
  return node;
}

/** Bring `from` in line with `to` without replacing nodes, so hover, focus and half-made clicks survive. */
function patch(from, to) {
  const a = [...from.childNodes];
  const b = [...to.childNodes];
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i];
    const y = b[i];
    if (!y) x.remove();
    else if (!x) from.append(y);
    else if (x.nodeName !== y.nodeName) x.replaceWith(y);
    else if (x.nodeType !== 1) { if (x.data !== y.data) x.data = y.data; }
    else {
      for (const { name } of [...x.attributes]) if (!y.hasAttribute(name)) x.removeAttribute(name);
      for (const { name, value } of [...y.attributes]) if (x.getAttribute(name) !== value) x.setAttribute(name, value);
      patch(x, y);
    }
  }
}

/** Replace markup only when it changed, keeping keyboard focus on the same control. */
function paint(node, html, inPlace = false) {
  if (node._html === html) return false;
  const focused = node.contains(document.activeElement) ? document.activeElement : null;
  const key = focused && [focused.dataset.act, focused.dataset.pick];
  node._html = html;
  if (inPlace) {
    const next = document.createElement('template');
    next.innerHTML = html;
    patch(node, next.content);
    if (focused?.isConnected && !focused.disabled) return true;
  } else node.innerHTML = html;
  if (key?.[0]) {
    const sel = key[1] ? `[data-pick="${key[1]}"]` : `[data-act="${key[0]}"]`;
    (node.querySelector(`[data-act="${key[0]}"]${sel}:not(:disabled)`) || node.querySelector(sel))?.focus({ preventScroll: true });
  }
  return true;
}

export function mountParty({ title, hud, game, guide }) {
  const slot = title?.root?.querySelector('[data-party-slot]');
  const board = hud?.root?.querySelector('[data-party-hud]');
  if (!slot || !board || !game) return null;
  injectCss();

  const config = configFromUrl();
  const rooms = typeof BroadcastChannel === 'function';
  let online = false;
  const playback = createPlayback(game);
  const layer = make('div', 'pt pt-layer', document.body);
  layer.hidden = true;
  const dockHost = hud.root.querySelector('.dock') || hud.root;
  const dock = make('section', 'pt pt-dock', dockHost);
  dock.setAttribute('aria-label', 'Party betting');
  dock.hidden = true;
  const callout = make('div', 'pt pt-callout-wrap', hud.root);
  callout.setAttribute('aria-live', 'polite');
  const side = make('aside', 'pt pt-side', document.body);
  side.id = 'pt-side';
  side.hidden = true;
  side.setAttribute('role', 'dialog');
  side.setAttribute('aria-labelledby', 'pt-side-title');
  side.innerHTML = sideShell();
  const sideBody = side.querySelector('.pt-side-body');

  let transport = null;
  let me = null;
  let room = null;
  let deadline = 0;
  let ticker = 0;
  let endTimer = 0;
  let boardOpen = false;
  let joining = false;
  let pausedLeft = null;
  let screen = '';
  let mode = store(undefined, MODE_KEY) === 'endless' ? 'endless' : 'traditional';
  let tab = 'board';
  let record = loadRecord();
  let opener = null;
  let slip = { key: '', chip: 0, size: 1, legs: {} };
  const session = Date.now().toString(36);

  function showLobby(code = null, error = '') {
    const shared = rooms || online;
    slot.innerHTML = lobbyView({ nick: store(), code: shared ? code : null, rooms, online, mode });
    if (error) showError(error);
  }

  function showError(text) {
    const scope = layer.hidden ? slot : layer;
    const line = scope.querySelector('[data-error-line]');
    if (!line) return;
    if (text) sfx('error');
    line.textContent = text;
    line.hidden = !text;
  }

  function nickname() {
    const input = slot.querySelector('[data-nick]');
    const name = cleanName(input.value, '');
    if (name) store(name);
    return name || 'Guest';
  }

  async function connect(kind, opts) {
    if (joining || transport) return;
    joining = true;
    showError('');
    slot.querySelector('.pt-lobby').setAttribute('aria-busy', 'true');
    const nick = nickname();
    try {
      const { createTransport, serverAvailable } = await import('./transport/index.js');
      if (kind === 'resume') kind = 'online';
      else if (kind === 'room') {
        online = await serverAvailable();
        kind = online ? 'online' : rooms ? 'channel' : 'local';
        if (!online) showError(kind === 'local' ? 'Game server is offline. Playing bots on this device.' : 'Game server is offline. Rooms stay on this device.');
      }
      const next = createTransport(kind, { config });
      const early = [];
      next.onMessage((msg) => (transport === next ? onMessage(msg) : early.push(msg)));
      const joined = await next.join({ nickname: nick, ...opts });
      transport = next;
      me = joined.playerId;
      early.forEach(onMessage);
    } catch (error) {
      if (kind === 'resume' || opts.token) {
        try { sessionStorage.removeItem('fly-party-online'); } catch { /* private mode */ }
      }
      showError(error.message || 'Could not open that room');
    } finally {
      joining = false;
      slot.querySelector('.pt-lobby')?.removeAttribute('aria-busy');
    }
  }

  function clearUrl() {
    const url = new URL(location.href);
    if (!url.searchParams.has('room')) return;
    url.searchParams.delete('room');
    history.replaceState(null, '', url);
  }

  function teardown(error = '') {
    if (room) sfx('leave');
    guide?.close();
    transport?.leave();
    transport = me = room = null;
    enterQueued = false;
    clearInterval(ticker);
    clearTimeout(endTimer);
    ticker = endTimer = 0;
    pausedLeft = null;
    boardOpen = false;
    slip = { key: '', chip: 0, size: slip.size, legs: {} };
    dock._key = '';
    sfx('close');
    side.hidden = true;
    screen = '';
    playback.stop();
    for (const node of [layer, dock, board, callout]) paint(node, '');
    layer.hidden = dock.hidden = board.hidden = true;
    delete document.documentElement.dataset.party;
    game.leave();
    clearUrl();
    showLobby(null, error);
  }

  function onMessage(msg) {
    if (msg.type === MSG.CLOSED) return teardown(msg.reason || 'The room closed');
    if (msg.type === MSG.ERROR) return showError(msg.error);
    sfx(roomCue(room, msg.room, me));
    room = msg.room;
    deadline = performance.now() + room.leftMs;
    render();
  }

  function setScreen(name, html) {
    const changed = name !== screen;
    screen = name;
    layer.hidden = !name;
    layer.dataset.screen = name;
    if (changed) layer.classList.remove('is-in');
    paint(layer, html);
    if (changed && name) {
      void layer.offsetWidth;
      layer.classList.add('is-in');
      sfx(screenCue(name, room, me));
      if (!boardOpen && !guide?.isOpen) (layer.querySelector('.pt-btn--go:not(:disabled)') || layer.querySelector('[data-act]'))?.focus({ preventScroll: true });
    }
  }

  let enterQueued = false;
  function render() {
    if (!room) return;
    const { match } = room;
    if (!match) {
      setScreen('room', roomView(room, me));
      if (room.open) startTicker();
      return;
    }
    const entering = !game.active;
    // Paint the start click before rebuilding the cast and HUD.
    if (entering && !enterQueued) {
      enterQueued = true;
      requestAnimationFrame(() => render());
      return;
    }
    if (entering) {
      enterQueued = false;
      game.enter();
    }
    document.documentElement.dataset.party = match.phase;
    playback.sync(room);
    if (!room) return;
    board.hidden = dock.hidden = false;
    paint(board, standingsView(room, me, boardOpen));
    syncSlip();
    paintDock();
    paint(callout, callView(room, me));
    if (entering) requestAnimationFrame(() => game.reframe());

    if (match.phase === 'over') remember();
    if (boardOpen) paintSide();

    const half = match.phase === 'settled' && match.last?.halftime;
    const rematch = room.open && !room.solo && match.phase === 'over' && match.endReason !== 'ended';
    if (match.phase === 'betting' || half || rematch) startTicker();
    else {
      clearInterval(ticker);
      ticker = 0;
    }

    if (match.phase === 'over') later('end', () => endView(room, me, record), match.endReason === 'ended' ? 0 : config ? 800 : END_DELAY_MS);
    else if (half) later('half', () => halftimeView(room, me), Math.max(0, room.leftMs - (config?.halftimeMs ?? 9000)));
    else {
      clearTimeout(endTimer);
      endTimer = 0;
      if (screen) setScreen('', '');
    }
  }

  const mySeat = () => room?.match?.players.find((p) => p.id === me);
  const slipLegs = () => Object.entries(slip.legs).map(([flyId, stake]) => ({ flyId, stake }));
  const slipTotal = () => slipLegs().reduce((t, l) => t + l.stake, 0);

  function syncSlip() {
    const key = `${room.matchNo}:${room.match.round}`;
    if (slip.key === key) return;
    const chips = mySeat()?.chips || [];
    const custom = slip.custom ? Math.min(slip.custom, mySeat()?.cap || 0) : 0;
    slip = { key, size: slip.size, custom: slip.custom, chip: custom || chips[Math.min(slip.size, chips.length - 1)] || 0, legs: {} };
  }

  function paintDock() {
    const key = `${slip.key}:${room.match.phase}`;
    paint(dock, dockView(room, me, slip), dock._key === key && room.match.phase === 'betting');
    dock._key = key;
    // Setting the value attribute doesn't move a control the player has touched.
    for (const input of dock.querySelectorAll('input')) {
      if (input.matches('[data-amount]') && input === document.activeElement) continue;
      if (input.value !== String(slip.chip)) input.value = slip.chip;
    }
  }

  function setAmount(n) {
    const cap = mySeat()?.cap || 0;
    if (!cap || !Number.isFinite(n)) return;
    slip.chip = slip.custom = Math.max(1, Math.min(cap, Math.round(n)));
    paintDock();
    tick();
  }

  function editSlip() {
    transport?.send({ type: MSG.SLIP, round: room.match.round, legs: slipLegs() });
    paintDock();
    tick();
  }

  function startTicker() {
    if (!ticker) ticker = setInterval(tick, 100);
    tick();
  }

  function remember() {
    const next = addMatch(record, room.match, me, `${session}:${me}:${room.matchNo}`);
    if (next !== record) { record = next; saveRecord(record); }
  }

  /** Let the round result land before covering it. */
  function later(name, html, ms) {
    if (screen === name) { setScreen(name, html()); return; }
    if (endTimer) return;
    if (screen) setScreen('', '');
    endTimer = setTimeout(() => {
      endTimer = 0;
      if (!room?.match) return;
      setScreen(name, html());
      tick();
    }, ms);
  }

  function paintSide() {
    for (const b of side.querySelectorAll('[role="tab"]')) {
      const on = b.dataset.pick === tab;
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
    }
    sideBody.setAttribute('aria-labelledby', `pt-tab-${tab}`);
    paint(sideBody, sideView(room, me, tab, record));
    side.querySelector('[data-act="finish"]').hidden = !canFinish(room, me);
    sideClock();
  }

  /** Keeps the betting clock in view while the sidebar is open. */
  function clockText() {
    const { match } = room;
    const mine = match.players.find((p) => p.id === me);
    const secs = Math.ceil(Math.max(0, pausedLeft ?? deadline - performance.now()) / 1000);
    const left = pausedLeft ?? deadline - performance.now();
    const hurry = left <= match.hurryMs ? 'Hurry: ' : '';
    return match.phase !== 'betting' ? '' : mine && !mine.bet ? `${hurry}${secs}s left to bet` : `Deal in ${secs}s`;
  }

  function sideClock() {
    const out = side.querySelector('[data-side-clock]');
    const text = clockText();
    if (out.textContent !== text) out.textContent = text;
  }

  function openSide(from) {
    if (!room?.match || boardOpen) return;
    boardOpen = true;
    sfx('open');
    opener = from || null;
    side.hidden = false;
    paintSide();
    paint(board, standingsView(room, me, true));
    sideBody.scrollTop = 0;
    const mine = sideBody.querySelector('.is-me');
    if (mine && mine.offsetTop > sideBody.clientHeight - 80) sideBody.scrollTop = mine.offsetTop - sideBody.clientHeight / 2;
    side.querySelector('[aria-selected="true"]').focus({ preventScroll: true });
  }

  function closeSide() {
    if (!boardOpen) return;
    boardOpen = false;
    side.hidden = true;
    if (room?.match) paint(board, standingsView(room, me, false));
    const scope = screen ? layer : board;
    const back = opener?.isConnected && scope.contains(opener) ? opener : [...scope.querySelectorAll('[data-act="board"]')].find((b) => b.offsetParent);
    back?.focus({ preventScroll: true });
    opener = null;
  }

  function tick() {
    if (boardOpen && room?.match) sideClock();
    const count = layer.querySelector('[data-left]');
    if (count) {
      const secs = String(Math.ceil(Math.max(0, pausedLeft ?? deadline - performance.now()) / 1000));
      if (count.textContent !== secs) count.textContent = secs;
    }
    const box = dock.querySelector('[data-timer]');
    if (!box || !room?.match || document.hidden) return;
    const left = Math.max(0, pausedLeft ?? deadline - performance.now());
    const secs = String(Math.ceil(left / 1000));
    const hurry = left <= room.match.hurryMs;
    const out = box.querySelector('[data-secs]');
    if (out.textContent !== secs) {
      out.textContent = secs;
      const mine = room.match.players.find((p) => p.id === me);
      if (hurry && mine && !mine.bet) sfx('hurry');
    }
    box.classList.toggle('is-hurry', hurry);
    const word = hurry ? 'Hurry' : 'sec';
    const label = box.querySelector('[data-hurry]');
    if (label.textContent !== word) label.textContent = word;
    dock.querySelector('[data-fuse]').style.transform = `scaleX(${Math.min(1, left / room.match.betMs)})`;
  }

  async function copyLink(button) {
    const link = roomLink(room.code);
    try {
      await navigator.clipboard.writeText(link);
      sfx('copy');
      button.firstElementChild.textContent = 'Copied';
      setTimeout(() => { if (button.isConnected) button.firstElementChild.textContent = 'Copy link'; }, 1600);
    } catch {
      const line = layer.querySelector('[data-link]');
      line.textContent = link;
      line.hidden = false;
    }
  }

  function joinTyped() {
    const input = slot.querySelector('[name="code"]');
    const code = normalizeRoomCode(input.value);
    if (!code) {
      showError('Codes are 4 letters, never I or O.');
      input.focus();
      return;
    }
    connect('room', { code });
  }

  const actions = {
    quick: () => connect('room', { mode }),
    host: () => connect('room', { host: true, mode }),
    again: () => {
      const again = room.match.mode;
      teardown();
      connect('room', { mode: again });
    },
    mode: (el) => {
      mode = el.dataset.pick;
      store(mode, MODE_KEY);
      if (room) { transport?.send({ type: MSG.MODE, mode }); return; }
      // Update in place so a half-typed nickname survives.
      for (const b of slot.querySelectorAll('[data-act="mode"]')) b.setAttribute('aria-pressed', String(b === el));
      slot.querySelector('[data-mode-note]').textContent = modeNote(mode);
    },
    finish: () => { closeSide(); transport?.send({ type: MSG.FINISH }); },
    leave: () => {
      if (room?.match?.mode === 'endless') remember();
      teardown();
    },
    start: (el) => {
      el.classList.add('is-acting');
      el.disabled = true;
      requestAnimationFrame(() => transport?.send({ type: MSG.START }));
    },
    bot: () => transport?.send({ type: MSG.ADD_BOT }),
    chip: (el) => {
      slip.chip = Number(el.dataset.pick);
      slip.custom = 0;
      slip.size = Math.max(0, mySeat().chips.indexOf(slip.chip));
      paintDock();
      tick();
    },
    scale: (el) => {
      const how = el.dataset.pick;
      setAmount(how === 'half' ? (slip.chip > 10 ? Math.round(slip.chip / 10) * 5 : Math.floor(slip.chip / 2)) : how === 'double' ? slip.chip * 2 : mySeat().cap - slipTotal());
    },
    bet: (el) => {
      const add = Math.min(slip.chip, mySeat().cap - slipTotal());
      if (add <= 0) { sfx('error'); return; }
      slip.legs[el.dataset.pick] = (slip.legs[el.dataset.pick] || 0) + add;
      sfx('stake');
      editSlip();
    },
    less: (el) => {
      const id = el.dataset.pick;
      const left = (slip.legs[id] || 0) - slip.chip;
      if (left > 0) slip.legs[id] = left; else delete slip.legs[id];
      sfx('unstake');
      editSlip();
    },
    clear: () => { slip.legs = {}; sfx('unstake'); editSlip(); },
    lockin: () => transport?.send({ type: MSG.BET, round: room.match.round, legs: slipLegs() }),
    copy: copyLink,
    board: (el) => (boardOpen ? closeSide() : openSide(el)),
    close: closeSide,
    tab: (el) => { tab = el.dataset.pick; sideBody.scrollTop = 0; paintSide(); },
    skip: () => transport?.send({ type: MSG.SKIP }),
    guide: (el) => {
      if (!guide) return;
      const { match } = room;
      const picked = match.players.find((p) => p.id === me)?.bet?.flyId || Object.keys(slip.legs)[0];
      const key = el.dataset.pick ? `[data-act="guide"][data-pick="${el.dataset.pick}"]` : '[data-act="guide"]';
      // A match against bots waits while you read.
      if (match.phase !== 'over') hold();
      guide.open(el.dataset.pick || picked, {
        seated: match.odds.map((o) => o.id),
        live: (id) => guideFacts(room, id),
        clock: () => (!room?.match ? '' : pausedLeft !== null ? 'Match paused' : clockText()),
        opener: () => side.querySelector(key) || side.querySelector('[data-act="guide"]'),
        onClose: () => { if (!document.hidden) release(); },
      });
    },
    brain: (el) => { closeSide(); game.scout?.(el.dataset.pick); },
  };

  const onClick = (event) => {
    const el = event.target.closest('[data-act]');
    if (!el || el.disabled) return;
    if (document.activeElement?.matches?.('[data-amount]')) document.activeElement.blur();
    actions[el.dataset.act]?.(el);
  };
  for (const node of [slot, layer, dock, board, side]) node.addEventListener('click', onClick);
  dock.addEventListener('input', (event) => {
    const input = event.target;
    if (input.matches('[data-amount]')) {
      const digits = input.value.replace(/\D/g, '');
      const cap = mySeat()?.cap || 0;
      const shown = Number(digits) > cap ? String(cap) : digits;
      if (input.value !== shown) input.value = shown;
      if (Number(shown) > 0) setAmount(Number(shown));
    } else if (input.matches('[data-amount-range]')) setAmount(Number(input.value));
  });
  dock.addEventListener('focusin', (event) => { if (event.target.matches('[data-amount]')) event.target.select(); });
  dock.addEventListener('focusout', (event) => { if (event.target.matches('[data-amount]')) event.target.value = slip.chip; });
  dock.addEventListener('keydown', (event) => {
    if (!event.target.matches('[data-amount]')) return;
    if (event.key === 'Enter') event.target.blur();
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      setAmount(slip.chip + (event.key === 'ArrowUp' ? 5 : -5));
      event.target.value = slip.chip;
    }
  });
  // On wide screens the dock sits beside the sidebar, so betting leaves it open.
  const wide = window.matchMedia('(min-width: 801px)');
  document.addEventListener('pointerdown', (event) => {
    if (wide.matches && dock.contains(event.target)) return;
    if (boardOpen && !guide?.isOpen && !event.target.closest?.('.fg') && !side.contains(event.target) && !event.target.closest?.('[data-act="board"]')) closeSide();
  });
  document.addEventListener('keydown', (event) => {
    if (!room?.match || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.target.matches?.('input, textarea')) return;
    if (boardOpen && event.key === 'Tab' && dock.contains(event.target)) return;
    if (event.key === 'Escape' && boardOpen) { event.stopPropagation(); closeSide(); }
    else if (event.key === 'Tab' && boardOpen) {
      const stops = [...side.querySelectorAll('button, [tabindex]')].filter((n) => n.tabIndex >= 0);
      const at = stops.indexOf(document.activeElement);
      const to = event.shiftKey ? (at <= 0 ? stops.length - 1 : -1) : (at === stops.length - 1 || at < 0 ? 0 : -1);
      if (to >= 0) { event.preventDefault(); stops[to].focus(); }
    }
    else if (event.key === 'l' || event.key === 'L') {
      if (boardOpen) closeSide();
      else if (!document.querySelector('#brain .is-open, #brain.is-open')) openSide();
    } else if (boardOpen && event.target.matches?.('[role="tab"]') && side.contains(event.target) && /^Arrow(Left|Right)$/.test(event.key)) {
      const i = TABS.findIndex(([k]) => k === tab) + (event.key === 'ArrowRight' ? 1 : -1);
      tab = TABS[(i + TABS.length) % TABS.length][0];
      sideBody.scrollTop = 0;
      paintSide();
      side.querySelector('[aria-selected="true"]').focus();
    }
  }, true);

  slot.addEventListener('submit', (event) => {
    event.preventDefault();
    joinTyped();
  });
  slot.addEventListener('input', (event) => {
    if (event.target.name !== 'code') return;
    event.target.value = event.target.value.toUpperCase().replace(/[^A-Z]/g, '');
    slot.querySelector('[data-act="join"]').disabled = !event.target.value;
  });
  slot.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && event.target.matches('[data-nick]')) {
      slot.querySelector('.pt-btn--go')?.click();
    }
  });

  // Only a bot match can wait for you. A shared room keeps its clock.
  function hold() {
    if (!transport?.pause || pausedLeft !== null) return;
    if (transport.canPause && !transport.canPause()) return;
    pausedLeft = Math.max(0, deadline - performance.now());
    transport.pause();
    playback.pause();
  }
  function release() {
    if (pausedLeft === null || !transport) return;
    pausedLeft = null;
    playback.resume();
    transport.resume();
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      hold();
      if (transport?.kind === 'online') transport.detach?.();
    } else if (!guide?.isOpen) {
      release();
      if (transport?.kind === 'online') transport.reconnect?.();
    }
  });
  window.addEventListener('pagehide', () => {
    if (transport?.kind === 'online') transport.detach?.();
    else transport?.leave();
  });

  const invited = roomFromSearch(location.search);
  showLobby(invited);
  import('./transport/index.js').then(async ({ serverAvailable, loadSession }) => {
    online = await serverAvailable();
    if (!room) showLobby(invited);
    const saved = loadSession();
    if (saved?.token && !transport) {
      connect('resume', { token: saved.token });
      return;
    }
    if (invited && (rooms || online)) {
      requestAnimationFrame(() => {
        slot.scrollIntoView({ block: 'center' });
        (store() ? slot.querySelector('[data-act="join"]') : slot.querySelector('[data-nick]')).focus({ preventScroll: true });
      });
    }
  });

  return { leave: () => teardown(), get room() { return room; } };
}
