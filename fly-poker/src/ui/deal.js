/**
 * Hole cards and the board. Cards arc off the deck at SPOTS.deck, land at
 * their SPOTS, and turn to face the spectator. Folded cards go to the muck.
 */

import * as THREE from 'three';
import { releaseHand, syncStacks } from './chips.js';
import { SEAT_ANGLES } from './stage.js';
import { bindThree } from './textures.js';
import { emit, on } from './world/props/bus.js';
import { createCardBatch, poseQuat } from './world/props/cards.js';
import { createJobPump, easeInOut, easeOut, lerp, reducedMotion, span } from './world/props/clock.js';
import {
  BOARD_FLIP, BOARD_TRAVEL, DECK_H, HOLE_TIME, MUCK_TIME, boardPose, deckPose, holePose, muckPose, planDeal, planLength, tableBare, viewYaw,
} from './world/props/deal-plan.js';

const DOWN = Math.PI;
const turnTo = (a, b, t) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;

function setPose(card, p, flip = 0, lift = 0) {
  card.x = p.x; card.y = p.y + lift; card.z = p.z; card.w = p.w;
  card.yaw = p.yaw; card.tilt = p.tilt; card.fan = p.fan; card.flip = flip;
  poseQuat(card.quat, p.yaw, p.tilt, p.fan, flip);
}

function mix(card, a, b, t, flip, lift, spin = 0) {
  card.x = lerp(a.x, b.x, t); card.y = lerp(a.y, b.y, t) + lift; card.z = lerp(a.z, b.z, t);
  card.w = lerp(a.w, b.w, t);
  card.yaw = turnTo(a.yaw, b.yaw, t);
  card.tilt = lerp(a.tilt, b.tilt, t);
  card.fan = lerp(a.fan, b.fan, t) + spin;
  card.flip = flip;
  poseQuat(card.quat, card.yaw, card.tilt, card.fan, flip);
}

function readView(layer) {
  const cam = layer.deps.camera;
  const top = layer.cardView === 'top';
  if (!cam) return { top, yaw: 0 };
  // When switching to top the camera may still be tweening, so trust the aspect ratio.
  if (top) return { top, yaw: window.innerHeight > window.innerWidth * 1.05 ? Math.PI / 2 : 0 };
  const p = cam.position;
  if (Math.hypot(p.x, p.z) < 2) return { top, yaw: window.innerHeight > window.innerWidth * 1.05 ? Math.PI / 2 : 0 };
  return { top, yaw: viewYaw(p, cam.up, false) };
}

function restOf(layer, card) {
  if (card.mucked) return muckPose(card.seat, card.index);
  return card.kind === 'board' ? boardPose(card.index, layer.view) : holePose(card.seat, card.index, layer.view);
}

function rest(layer, card) {
  setPose(card, restOf(layer, card), card.mucked ? DOWN : 0);
}

const draw = (layer) => layer.batch.write(layer.cards);

function clear(layer) {
  layer.pump.flush();
  layer.cards = [layer.deck];
  layer.batch.clearAtlas();
  layer.plan = null;
  draw(layer);
}

export function createDealLayer(scene, deps = {}) {
  bindThree(THREE);
  if (!scene || typeof scene.add !== 'function') throw new Error('createDealLayer needs a THREE.Scene');
  const batch = createCardBatch();
  batch.group.name = 'deal';
  scene.add(batch.group);
  const deck = { quat: new THREE.Quaternion(), slot: 0, shade: 0.92, visible: true, thick: DECK_H };
  const d = deckPose();
  setPose(deck, { ...d, y: d.y - DECK_H / 2 - 0.01 }, DOWN);
  const layer = { scene, group: batch.group, deps, batch, deck, cards: [deck], plan: null, cardView: 'rail', view: { top: false, yaw: 0 }, pump: createJobPump() };
  layer.view = readView(layer);
  const offReset = on('reset', () => clear(layer));
  const onResize = () => setCardView(layer, layer.cardView);
  window.addEventListener('resize', onResize);
  layer.dispose = () => {
    offReset();
    window.removeEventListener('resize', onResize);
    layer.pump.dispose();
    batch.dispose();
  };
  draw(layer);
  return layer;
}

function addCard(layer, task) {
  const card = {
    kind: task.kind, id: task.id, index: task.index,
    seat: Math.min(SEAT_ANGLES.length - 1, Math.max(0, task.seat ?? 0)),
    quat: new THREE.Quaternion(), slot: layer.batch.slot(task.card.rank, task.card.suit),
    shade: 1, visible: false, mucked: false, moving: true,
  };
  setPose(card, deckPose(), DOWN);
  layer.cards.push(card);
  return card;
}

function run(layer, card, delay, duration, step) {
  card.moving = true;
  const still = reducedMotion();
  return layer.pump.run({
    delay: still ? 0 : delay,
    duration: still ? 0 : duration,
    apply(u) {
      if (u >= 1) {
        card.visible = true;
        card.moving = false;
        rest(layer, card);
      } else step(u);
      draw(layer);
    },
  });
}

function dealHole(layer, task) {
  const card = addCard(layer, task);
  const from = deckPose();
  return run(layer, card, task.delay, HOLE_TIME, (u) => {
    if (u <= 0) return;
    card.visible = true;
    const to = restOf(layer, card);
    const t = easeOut(span(u, 0, 0.85));
    const f = easeInOut(span(u, 0.45, 1));
    const lift = Math.sin(Math.PI * span(u, 0, 0.85)) * 0.55 + Math.sin(Math.PI * f) * 0.12;
    mix(card, from, { ...to, tilt: to.tilt * f }, t, DOWN * (1 - f), lift, (1 - t) * 2.4);
  });
}

function dealBoard(layer, task) {
  const card = addCard(layer, task);
  const from = deckPose();
  const wait = task.flipAt - task.delay;
  return run(layer, card, task.delay, task.duration, (u) => {
    if (u <= 0) return;
    card.visible = true;
    const s = u * task.duration;
    const to = restOf(layer, card);
    const flat = { ...to, tilt: 0, y: to.y - (to.h / 2) * Math.sin(to.tilt) };
    const t = easeOut(span(s, 0, BOARD_TRAVEL));
    const f = easeInOut(span(s, wait, wait + BOARD_FLIP));
    if (f <= 0) mix(card, from, flat, t, DOWN, Math.sin(Math.PI * t) * 0.4, (1 - t) * 1.6);
    else mix(card, flat, to, f, DOWN * (1 - f), Math.sin(Math.PI * f) * to.w * 0.6);
  });
}

function muck(layer, card, delay) {
  const from = { x: card.x, y: card.y, z: card.z, w: card.w, yaw: card.yaw, tilt: card.tilt, fan: card.fan };
  card.mucked = true;
  card.shade = 0.8;
  return run(layer, card, delay + card.index * 0.06, MUCK_TIME, (u) => {
    const t = easeInOut(u);
    mix(card, from, restOf(layer, card), t, DOWN * easeInOut(span(u, 0, 0.6)), Math.sin(Math.PI * t) * 0.35, Math.sin(Math.PI * t) * 1.2);
  });
}

export function playDealAnimation(layer, publicState) {
  if (!layer) return Promise.resolve();
  const state = publicState || {};
  layer.pump.flush();
  layer.view = readView(layer);
  if (tableBare(state)) {
    clear(layer);
    layer.plan = null;
    syncStacks(state);
  }
  const plan = planDeal(layer.plan, state);
  if (plan.holeChanged) {
    clear(layer);
    releaseHand(state.handNumber ?? plan.holeKey);
    syncStacks(state);
  } else if (!plan.keepBoard) {
    layer.cards = layer.cards.filter((c) => c.kind !== 'board');
  }
  layer.plan = plan;

  const jobs = [];
  const throws = [];
  for (const task of plan.tasks) {
    jobs.push(task.kind === 'hole' ? dealHole(layer, task) : dealBoard(layer, task));
    throws.push({ delay: task.delay, target: restOf(layer, layer.cards[layer.cards.length - 1]) });
  }
  const length = planLength(plan);
  const after = plan.holeChanged ? length : 0;
  for (const card of layer.cards) {
    if (card.kind === 'hole' && plan.mucks.includes(card.id)) {
      if (after > 0 && card.moving) {
        // Caught mid-deal on a catch-up: land it straight in the muck.
        card.mucked = true;
        card.shade = 0.8;
      } else jobs.push(muck(layer, card, after));
    }
  }
  if (throws.length && !reducedMotion() && !document.hidden) {
    const runout = state.handLive === false && plan.tasks.some((t) => t.kind === 'board');
    emit('deal', { throws, hold: runout ? length + 0.35 : 0 });
  }
  draw(layer);
  return Promise.all(jobs).then(() => undefined);
}

/** 'top' lays every card flat; 'rail' tilts them up toward the spectator. */
export function setCardView(layer, mode) {
  if (!layer?.batch) return;
  layer.cardView = mode === 'top' ? 'top' : 'rail';
  layer.view = readView(layer);
  for (const card of layer.cards) if (card !== layer.deck && !card.moving) rest(layer, card);
  draw(layer);
}
