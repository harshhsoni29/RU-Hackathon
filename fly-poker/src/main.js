import * as THREE from 'three';
import {
  createTable,
  dealHand,
  getFlyInspection,
  getPublicState,
  pickLineup,
  refillStacks,
  step,
} from './contract.js';

import { mountParty } from './party/index.js';
import { createPartyGame } from './party/bridge.js';
import { castLabelAt, placeCast, setCastHover, setFlyEmote } from './ui/flies.js';
import { mountHud } from './ui/hud.js';
import { TABLE, createRailView } from './ui/room.js';
import { fontsReady } from './ui/world/palette.js';
import { mountTitle } from './ui/title.js';
import { mountSound, sfx, watchPanel } from './ui/sound.js';
import { actionCue } from './ui/sound-cues.js';
import { mountFlyGuide } from './ui/flyguide.js';
import { mountBetView } from './ui/betview.js';
import { initBetting } from './ui/betting.js';
import { createBettingClient } from './betting/client.js';
import { mountHouse } from './house/client.js';
import { morphBusy, mountUx } from './ui/ux.js';
import { mountType } from './ui/type/index.js';
import { money } from './betting/words.js';
import { sessionRecap } from './ui/hud-model.js';

/** Solo sessions last this many hands, with fresh stacks each hand. */
const SOLO_HANDS = 12;

const boot = document.getElementById('boot');
const canvas = document.getElementById('view');

function fail(error) {
  console.error(error);
  boot.hidden = false;
  const label = boot.querySelector('[data-boot-label]');
  if (label) label.textContent = error?.message || String(error);
  else boot.textContent = error?.message || String(error);
}

async function loadOptional(path, load) {
  try {
    return await load();
  } catch (error) {
    console.warn(`Optional module ${path} is not available.`, error);
    return null;
  }
}

/** A browser may still hold an index.html cached by the old static server. Swap it for the current one once. */
async function refreshStalePage() {
  if (document.querySelector('link[href$="brain.css"]')) return;
  try {
    if (sessionStorage.getItem('fly-refreshed')) return;
    sessionStorage.setItem('fly-refreshed', '1');
    await fetch(location.href, { cache: 'reload' });
    location.reload();
    await new Promise(() => {});
  } catch { /* carry on with the page we have */ }
}

function isPromise(value) {
  return Boolean(value && typeof value.then === 'function');
}

/** Changes whenever getFlyInspection would say something new, so callers can skip rebuilding it. */
function inspectionKey(table, flyId) {
  const fly = table.flies.find((item) => item.id === flyId);
  if (!fly) return '';
  const acting = table.phase === 'betting' && table.hand?.actor === fly.seat;
  return [table.seed, flyId, fly.policyCompare.decisions, fly.stats.handsPlayed, table.handNumber, acting ? table.hand.actionCount : '-'].join('|');
}

function liveSeed() {
  const words = new Uint32Array(1);
  crypto.getRandomValues(words);
  return words[0];
}

try {
  await refreshStalePage();
  const [dealMod, chipMod, brainMod] = await Promise.all([
    loadOptional('./ui/deal.js', () => import('./ui/deal.js')),
    loadOptional('./ui/chips.js', () => import('./ui/chips.js')),
    loadOptional('./ui/brain.js', () => import('./ui/brain.js')),
  ]);

  await Promise.all([fontsReady, mountType()]);
  const view = createRailView(canvas);
  let lineup = pickLineup(() => Math.random());
  let cast = placeCast(view.scene, lineup);
  const brainRoot = document.createElement('div');
  brainRoot.id = 'brain';
  document.body.appendChild(brainRoot);

  let dealLayer = null;
  let chipLayer = null;
  let brain = null;
  const layerDeps = {
    THREE,
    camera: view.camera,
    scene: view.scene,
    table: TABLE,
    seats: [],
    dealer: { position: { x: 0, y: 0, z: 0 } },
    deck: view.anchors.deck,
    boardAnchor: view.anchors.board,
    potAnchor: view.anchors.pot,
  };

  function syncSeatDeps() {
    layerDeps.seats = cast.seats.map((seat) => ({
      index: seat.index ?? cast.seats.indexOf(seat),
      id: seat.id,
      name: seat.name,
      color: seat.color,
      angle: seat.angle,
      position: seat.position,
      // Hole-card faces point along outward, toward that fly. Backs point inward.
      outward: seat.outward,
      cardAnchor: seat.cardAnchor,
    }));
    layerDeps.dealer = {
      position: {
        x: cast.dealer.pivot.position.x,
        y: cast.dealer.pivot.position.y,
        z: cast.dealer.pivot.position.z,
      },
    };
  }
  syncSeatDeps();
  if (dealMod?.createDealLayer) {
    try {
      dealLayer = dealMod.createDealLayer(view.scene, layerDeps);
    } catch (error) {
      console.warn('createDealLayer failed', error);
    }
  }
  if (chipMod?.createChipLayer) {
    try {
      chipLayer = chipMod.createChipLayer(view.scene, layerDeps);
    } catch (error) {
      console.warn('createChipLayer failed', error);
    }
  }
  if (brainMod?.createBrainPanel) {
    try {
      brain = brainMod.createBrainPanel(brainRoot);
    } catch (error) {
      console.warn('createBrainPanel failed', error);
    }
  }

  const hud = mountHud();
  mountUx();
  mountBetView(view, {
    getDealModule: () => dealMod,
    getDealLayer: () => dealLayer,
  });

  // Backend seat N is the Nth fly. betting.js needs the HUD's dock and header mounted first.
  let anteClear = false;
  function clearAnteTable() {
    if (partyGame?.active || table.phase === 'betting') return;
    anteClear = true;
    winners.clear();
    const state = refresh();
    runDealAnimation(state);
  }
  const soloTransport = createBettingClient();
  const gate = { solo: soloTransport, current: soloTransport };
  const bettingTransport = {
    get kind() { return gate.current.kind; },
    snapshot: (...args) => gate.current.snapshot(...args),
    latest: (...args) => gate.current.latest(...args),
    openRound: (...args) => gate.current.openRound(...args),
    lock: (...args) => gate.current.lock(...args),
    settle: (...args) => gate.current.settle(...args),
    cancel: (...args) => gate.current.cancel(...args),
    // Only solo hands wait for the player.
    setAside: () => soloTransport.setAside(),
    drop: (ticket) => soloTransport.drop(ticket),
    restore: (ticket) => soloTransport.restore(ticket),
    placeBet: (...args) => gate.current.placeBet(...args),
    withdraw: (...args) => gate.current.withdraw(...args),
    rebuy: (...args) => gate.current.rebuy(...args),
    setBalance: (...args) => gate.current.setBalance(...args),
    resetBankroll: (...args) => gate.current.resetBankroll(...args),
    deposit: (...args) => gate.current.deposit(...args),
  };
  const betting = initBetting({
    transport: bettingTransport,
    playerNames: lineup.map((fly) => fly.name),
    onDeal: function dealSoon() {   // auto-play deals by itself
      if (auto) return;
      if (busy) setTimeout(dealSoon, 60);
      else hud.dealButton?.click();
    },
    onWindowOpen: () => clearAnteTable(),
  });
  let seatOf = (flyId) => lineup.findIndex((fly) => fly.id === flyId) + 1;
  /** Auto-play: how long a finished hand stays on screen before the "!" bet prompt. */
  const HOLD_MS = 2500;
  let wasLive = false;
  let betDeadline = 0;

  const guide = mountFlyGuide();
  const openGuide = (id, opener) => guide.open(id, { seated: lineup.map((fly) => fly.id), opener });
  const guideTab = hud.root.querySelector('[data-guide-open]');
  guideTab.addEventListener('click', () => openGuide(selectedId, guideTab));

  const title = mountTitle(() => {
    entered = true;
    view.controls.autoRotate = false;
    view.controls.reset();
    hud.show();
    if (paused) {
      paused = false;
      const state = getPublicState(table);
      // A finished session has nothing to go back to, so it starts a new one.
      seatTable(state.handLive || state.canDeal ? { lineup, table, tally, bets: pausedBets } : freshTable());
      pausedBets = null;
      return;
    }
    readyNextHand();
    betting.openWindow({ stillWanted: () => !wasLive });
  }, lineup, openGuide, () => betting.drop(pausedBets));
  /** The player left a solo table that is still waiting for them. */
  let paused = false;
  /** The bets riding on that table's unfinished hand. */
  let pausedBets = null;
  watchPanel(brain);
  view.controls.autoRotate = true;
  view.controls.autoRotateSpeed = 0.6;

  let table = createTable({ seed: liveSeed(), flies: lineup, handLimit: SOLO_HANDS, resetStacks: true });
  /** Fresh stacks for the next hand, and odds priced only on flies who can win it. */
  function readyNextHand() {
    if (partyGame?.active || table.phase === 'betting' || !getPublicState(table).canDeal) return;
    refillStacks(table);
    betting.setLive(table.flies.map((fly) => fly.stack > 0));
  }
  let entered = false;
  let partyGame = null;
  /** The player's bets this session, shown when it ends. */
  let tally = { bets: 0, paid: 0, net: 0 };
  hud.setRecap(sessionRecap(tally));
  betting.onSettle(({ staked, returned }) => {
    if (!staked || partyGame?.active) return;
    tally = { bets: tally.bets + 1, paid: tally.paid + (returned > 0 ? 1 : 0), net: tally.net + returned - staked };
    hud.setRecap(sessionRecap(tally));
  });
  let auto = false;
  let busy = false;
  let timer = 0;
  let selectedId = null;
  let shownKey = '';
  const winners = new Set();
  let boardShown = 0;

  /** A hand just ended: settle bets on the winning seats, then reopen betting when playing by hand. */
  function settleBets(state) {
    if (partyGame?.active) {
      wasLive = state.handLive;
      return;
    }
    if (wasLive && !state.handLive) {
      const seats = (state.lastSettlement?.winners || []).map((w) => seatOf(w.id)).filter(Boolean);
      betting.settle([...new Set(seats)]).then(async () => {
        while (busy) await new Promise((resolve) => setTimeout(resolve, 40));
        if (entered && !wasLive && !auto) {
          readyNextHand();
          refresh();
          betting.openWindow({ holdResult: true, stillWanted: () => entered && !wasLive && !auto });
        }
      });
    }
    wasLive = state.handLive;
  }

  function refresh(visual = null) {
    const overlay = visual
      || (anteClear && !partyGame?.active && table.phase !== 'betting'
        ? { showcase: null, lastSettlement: null }
        : null);
    const state = getPublicState(overlay ? { ...table, ...overlay } : table);
    cast.updateTags(state, anteClear && !partyGame?.active ? [] : winners);
    hud.render(state, { busy, selectedId });
    settleBets(state);
    if (selectedId && brain && !brain.hidden && brain.classList.contains('is-open') && brainMod?.showBrain) {
      try {
        const key = inspectionKey(table, selectedId);
        if (key !== shownKey) {
          shownKey = key;
          brainMod.showBrain(brain, getFlyInspection(table, selectedId));
        }
      } catch (error) {
        console.warn('showBrain failed', error);
      }
    }
    if (!busy && chipMod?.syncStacks && chipLayer) {
      try {
        chipMod.syncStacks(state);
      } catch (error) {
        console.warn('syncStacks failed', error);
      }
    }
    return state;
  }

  async function runDealAnimation(state) {
    if (!dealMod?.playDealAnimation || !dealLayer) return;
    try {
      const pending = dealMod.playDealAnimation(dealLayer, state);
      if (isPromise(pending)) await pending;
    } catch (error) {
      console.warn('playDealAnimation failed', error);
    }
  }

  async function runChipAnimation(action, state) {
    if (!chipMod?.playChipAnimation || !chipLayer) return;
    try {
      const pending = chipMod.playChipAnimation(chipLayer, action, state);
      if (isPromise(pending)) await pending;
    } catch (error) {
      console.warn('playChipAnimation failed', error);
    }
  }

  function stopAuto() {
    auto = false;
    clearTimeout(timer);
    betting.cancelOffer();
    hud.setAuto(false);
  }

  function rememberWinners(action) {
    if (!action?.handEnded) return;
    winners.clear();
    for (const winner of action.winners || []) winners.add(winner.id);
  }

  async function playDeal() {
    hud.hideUndo();   // going back now would undo this hand's bet too
    await betting.lock();   // waits at most 1.5s on a slow betting server
    anteClear = false;
    winners.clear();
    dealHand(table);
    boardShown = 0;
    const state = refresh();
    sfx('deal');
    await runDealAnimation(state);
  }

  async function playStep(action = step(table)) {
    rememberWinners(action);
    const state = refresh();
    sfx(actionCue(action));
    const shown = state.board?.length || 0;
    if (shown > boardShown) setTimeout(() => sfx('card'), 120);
    boardShown = shown;
    if (action?.handEnded && !partyGame?.active) sfx('pot');
    const kind = action?.action;
    if (action?.flyId && (kind === 'fold' || kind === 'check' || kind === 'call' || kind === 'bet' || kind === 'raise')) {
      setFlyEmote(action.flyId, action.allIn ? 'allin' : kind);
    }
    for (const winner of action?.winners || []) {
      if (winner?.id) setFlyEmote(winner.id, 'win');
    }
    for (const seat of state.seats) {
      if (seat.stack === 0 && !(state.handLive && seat.allIn)) setFlyEmote(seat.id, 'bust');
    }
    await Promise.all([
      runChipAnimation(action, state),
      runDealAnimation(state),
    ]);
    return action;
  }

  /**
   * Between hands in auto-play: finish any open window, otherwise hold on the winner, then offer the "!".
   * Returns false when auto-play stopped or the loop should poll again later.
   */
  async function betBeforeDeal() {
    if (betting.windowOpen) {
      await betting.waitWindow();
      return auto;
    }
    if (betting.readyToDeal) return true;
    if (!betDeadline) betDeadline = Date.now() + (betting.online ? HOLD_MS : 0);
    if (Date.now() < betDeadline) {
      timer = setTimeout(tick, 250);
      return false;
    }
    betDeadline = 0;
    const wantsToBet = betting.online && await betting.offer();
    if (!auto) return false;
    if (wantsToBet) {
      readyNextHand();
      refresh();
      await betting.openWindow({ stillWanted: () => auto });
    } else {
      readyNextHand();
      refresh();
      await betting.ensureOpen();
      await betting.rebet();
    }
    return auto;
  }

  async function tick() {
    if (!auto || !entered) return;
    if (busy) {
      timer = setTimeout(tick, 40);
      return;
    }
    const state = getPublicState(table);
    if (!state.handLive && state.canDeal && !(await betBeforeDeal())) return;
    busy = true;
    hud.render(getPublicState(table), { busy, selectedId });
    try {
      const now = getPublicState(table);
      if (now.handLive) await playStep();
      else if (now.canDeal) await playDeal();
      else {
        stopAuto();
        refresh();
        return;
      }
    } catch (error) {
      stopAuto();
      hud.setError(error.message);
      refresh();
      return;
    } finally {
      busy = false;
    }
    refresh();
    if (auto) timer = setTimeout(tick, hud.delayMs());
  }

  function openBrain(id, source) {
    if (!entered || !id) return;
    selectedId = id;
    refresh();
    if (!brain || !brainMod?.showBrain) return;
    try {
      const plate = source || document.querySelector(`button[data-fly="${id}"]`);
      if (plate && brain && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        const ghost = plate.cloneNode(true);
        const from = plate.getBoundingClientRect();
        ghost.style.cssText = `position:fixed;left:${from.left}px;top:${from.top}px;width:${from.width}px;height:${from.height}px;z-index:45;pointer-events:none;transition:transform 260ms cubic-bezier(0.22,1,0.36,1),opacity 260ms;`;
        document.body.append(ghost);
        requestAnimationFrame(() => {
          ghost.style.transform = 'translateY(-28svh) scale(1.08)';
          ghost.style.opacity = '0';
        });
        setTimeout(() => ghost.remove(), 280);
      }
      shownKey = inspectionKey(table, id);
      brainMod.showBrain(brain, getFlyInspection(table, id));
    } catch (error) {
      hud.setError(error.message);
    }
  }

  hud.onDeal(async () => {
    if (!entered || busy || partyGame?.active) return;
    stopAuto();
    hud.setError('');
    if (!getPublicState(table).canDeal) return;
    busy = true;
    hud.dealButton?.classList.add('is-acting');
    refresh();
    try {
      await morphBusy(hud.dealButton, () => playDeal());
    } catch (error) {
      hud.setError(error.message);
    } finally {
      busy = false;
      refresh();
    }
  });

  hud.onNext(async () => {
    if (!entered || busy || partyGame?.active) return;
    stopAuto();
    hud.setError('');
    if (!getPublicState(table).handLive) return;
    busy = true;
    refresh();
    try {
      await playStep();
    } catch (error) {
      hud.setError(error.message);
    } finally {
      busy = false;
      refresh();
    }
  });

  hud.onAuto(() => {
    if (!entered || partyGame?.active) return;
    if (auto) {
      sfx('pause');
      stopAuto();
      return;
    }
    hud.setError('');
    auto = true;
    sfx('play');
    hud.setAuto(true);
    tick();
  });

  function seatLineup(next) {
    lineup = next;
    cast = placeCast(view.scene, lineup);
    syncSeatDeps();
    seatOf = (flyId) => lineup.findIndex((fly) => fly.id === flyId) + 1;
    betting.setPlayers(lineup.map((fly) => fly.name));
  }

  /** Swap in a solo table, new or put back with the bets on its hand. A bet on a hand not dealt yet is returned. */
  function seatTable(next) {
    stopAuto();
    hud.setError('');
    seatLineup(next.lineup);
    table = next.table;
    tally = next.tally;
    hud.setRecap(sessionRecap(tally));
    anteClear = false;
    winners.clear();
    wasLive = table.phase === 'betting';
    betDeadline = 0;
    betting.forget();
    selectedId = null;
    if (brain && brainMod?.hideBrain) brainMod.hideBrain(brain);
    const state = refresh();
    const live = wasLive;
    if (live) runDealAnimation(state);
    return betting.cancel().then(() => {
      if (table !== next.table || partyGame?.active) return;
      if (live) return next.bets ? betting.restore(next.bets) : betting.lock();
      if (!getPublicState(table).canDeal) return;
      readyNextHand();
      betting.openWindow({ stillWanted: () => !wasLive });
    });
  }

  function freshTable() {
    const flies = pickLineup(() => Math.random());
    return {
      lineup: flies,
      table: createTable({ seed: liveSeed(), flies, handLimit: SOLO_HANDS, resetStacks: true }),
      tally: { bets: 0, paid: 0, net: 0 },
    };
  }

  let resetting = false;
  /** Wait out a move that is still animating, so a press is never ignored. */
  async function settled() {
    while (busy) await new Promise((resolve) => setTimeout(resolve, 40));
  }
  hud.onReset(async () => {
    if (!entered || resetting || partyGame?.active) return null;
    resetting = true;
    stopAuto();
    await settled();
    resetting = false;
    if (partyGame?.active) return null;
    // Walking out on a running hand loses the bet, or New table would be a way to dodge it.
    const bets = await betting.setAside();
    if (bets) await betting.drop(bets);
    const before = { lineup, table, tally, bets };
    const bank = betting.balance;
    await seatTable(freshTable());
    return {
      message: bets?.staked ? `New table. You lost your ${money(bets.staked)} bet`
        : betting.balance > bank ? 'New table. Your bet was returned' : 'New table',
      async undo() {
        stopAuto();
        await settled();
        if (!partyGame?.active) seatTable(before);
      },
    };
  });

  /** Back to the title. The table waits as it was, with any bet on a running hand still in play. */
  hud.onLeave(async () => {
    if (!entered || resetting || partyGame?.active) return;
    resetting = true;
    stopAuto();
    await settled();
    resetting = false;
    entered = false;
    paused = true;
    selectedId = null;
    if (brain && brainMod?.hideBrain) brainMod.hideBrain(brain);
    pausedBets = await betting.setAside();
    await betting.cancel();   // a hand not dealt yet: the bet goes back
    const topView = document.querySelector('#bet-view.on');
    topView?.click();
    hud.setError('');
    hud.root.hidden = true;
    hud.root.classList.remove('is-in');
    view.controls.reset();
    view.controls.autoRotate = true;
    const state = getPublicState(table);
    title.reopen({ lineup, resume: state.handLive || state.canDeal, riding: pausedBets?.staked ? money(pausedBets.staked) : '' });
    view.resize();
  });

  hud.onSelect(openBrain);

  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      if (!brain || !brainMod?.hideBrain) return;
      brainMod.hideBrain(brain);
      selectedId = null;
      refresh();
      return;
    }
    if (!entered || partyGame?.active || event.target.closest('input, textarea, select')) return;
    if (event.key === 'd' || event.key === 'D') hud.root.querySelector('[data-new-table]:not([hidden]), [data-deal]:not([hidden])')?.click();
    if (event.key === 'n' || event.key === 'N') hud.root.querySelector('[data-next]')?.click();
    if (event.key === 'a' || event.key === 'A') hud.root.querySelector('[data-auto]')?.click();
  });

  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  let pointer = null;

  function pickFly(clientX, clientY) {
    const tagged = castLabelAt(clientX, clientY);
    if (tagged) return tagged;
    const rect = canvas.getBoundingClientRect();
    ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(ndc, view.camera);
    const hits = raycaster.intersectObjects(cast.pickables(), true);
    for (const hit of hits) {
      let node = hit.object;
      while (node) {
        if (node.userData?.flyId) return node.userData.flyId;
        node = node.parent;
      }
    }
    return null;
  }

  canvas.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || title.isOpen()) return;
    pointer = { x: event.clientX, y: event.clientY };
  });
  canvas.addEventListener('pointerup', (event) => {
    if (!pointer || event.button !== 0 || title.isOpen()) return;
    const dx = event.clientX - pointer.x;
    const dy = event.clientY - pointer.y;
    pointer = null;
    if (dx * dx + dy * dy > 36) return;
    const id = pickFly(event.clientX, event.clientY);
    if (id) openBrain(id);
  });
  canvas.addEventListener('pointermove', (event) => {
    if (title.isOpen() || event.pointerType === 'touch' || event.buttons) return;
    const id = pickFly(event.clientX, event.clientY);
    canvas.style.cursor = id ? 'pointer' : '';
    setCastHover(id);
  });
  canvas.addEventListener('pointerleave', () => {
    canvas.style.cursor = '';
    setCastHover(null);
  });
  canvas.addEventListener('contextmenu', (event) => event.preventDefault());

  let redraw = true;
  window.addEventListener('resize', () => {
    redraw = true;
    view.resize();
    cast.faceTable();
  });

  function frame(time) {
    requestAnimationFrame(frame);
    // The brain panel covers the table, so hold the last frame until it closes.
    if ((brain?.classList.contains('is-open') || guide.isOpen) && !redraw) return;
    redraw = false;
    view.controls.update();
    cast.tick(time, view.camera);
    view.backdrop.tick(time);
    view.render(time);
  }

  partyGame = createPartyGame({
    title, hud, view, betting, winners, stopAuto, refresh,
    getTable: () => table,
    setTable: (next) => { table = next; },
    getLineup: () => lineup,
    setLineup: seatLineup,
    setEntered: (on) => { entered = on; },
    closeBrain() {
      selectedId = null;
      if (brain && brainMod?.hideBrain) brainMod.hideBrain(brain);
    },
    openBrain: (id) => openBrain(id),
    animateDeal: (state, { silent = false } = {}) => {
      boardShown = 0;
      if (!silent) sfx('deal');
      return runDealAnimation(state);
    },
    animateStep: playStep,
  });
  mountParty({ title, hud, game: partyGame, guide });
  mountHouse({ title, hud, game: partyGame, betting, gate });
  mountSound();

  if (new URLSearchParams(location.search).has('audit')) {
    window.__flyAudit = () => {
      const state = getPublicState(table);
      const holes = dealLayer?.cards?.filter((c) => c !== dealLayer.deck && c.kind === 'hole') ?? [];
      return {
        partyPhase: document.documentElement.dataset.party || 'solo',
        handLive: state.handLive,
        handNumber: state.handNumber,
        cards3d: {
          holes: holes.filter((c) => c.visible).length,
          board: dealLayer?.cards?.filter((c) => c.visible && c.kind === 'board').length ?? 0,
          total: dealLayer?.cards?.filter((c) => c.visible && c !== dealLayer.deck).length ?? 0,
        },
        plates: [...document.querySelectorAll('.plate .hand .pcard')].length,
        statsDisplay: getComputedStyle(document.querySelector('.stats') || document.body).display,
        errors: [],
      };
    };
  }

  view.resize();
  refresh();
  try { view.renderer.compile(view.scene, view.camera); } catch { /* first frame will compile */ }
  requestAnimationFrame(frame);
  boot.remove();
} catch (error) {
  fail(error);
}
