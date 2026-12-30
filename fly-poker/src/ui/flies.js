/** The seated cast, Chip the dealer, and their labels. */

import * as THREE from 'three';
import { DEALER_ANGLE, SEAT, SEAT_ANGLES, SPOTS, TABLE, ovalPoint } from './stage.js';
import { amountFor, emoteKind, eventFor, isOut, lastEvent, reactionFor } from './world/cast/labels.js';
import { createOverlay } from './world/cast/overlay.js';
import { animateBeetle, animateFly, createBeetle, createBeetleRig, createFly, createFlyRig, disposeRig, queueThrow, react } from './world/cast/classic.js';
import { emit, on, shared } from './world/props/bus.js';
import { reducedMotion } from './world/props/clock.js';

const clock = () => performance.now() / 1000;
const hex = (n) => `#${n.toString(16).padStart(6, '0')}`;

export { createBeetle, createFly };

let markerGeo = null;
let shadowTex = null;
let shadowGeo = null;
let shadowMat = null;
let pickGeo = null;
let pickMat = null;

function sharedBits() {
  if (markerGeo) return;
  markerGeo = new THREE.RingGeometry(0.5, 0.62, 40).rotateX(-Math.PI / 2);

  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d');
  const grad = x.createRadialGradient(32, 32, 4, 32, 32, 32);
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    grad.addColorStop(t, `rgba(40,4,10,${(0.85 * (1 - t * t * (3 - 2 * t))).toFixed(3)})`);
  }
  x.fillStyle = grad;
  x.fillRect(0, 0, 64, 64);
  shadowTex = new THREE.CanvasTexture(c);
  shadowMat = new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, fog: false });
  shadowGeo = new THREE.PlaneGeometry(1.7, 1.7).rotateX(-Math.PI / 2);
  pickGeo = new THREE.CylinderGeometry(0.55, 0.55, 1.9, 10).translate(0, 0.95, 0);
  pickMat = new THREE.MeshBasicMaterial({ visible: false });
}

const facing = (p) => Math.atan2(TABLE.x - p.x, TABLE.z - p.z);

let activeCast = null;
let topView = false;

/** Tonight's lineup and Chip. Seats are positional; fly identity comes from `flies` order. */
export function placeCast(scene, flies) {
  activeCast?.dispose();
  sharedBits();
  const root = new THREE.Group();
  root.name = 'cast';
  scene.add(root);
  const overlay = createOverlay();

  const count = Math.min(flies.length, SEAT_ANGLES.length);
  const spots = SEAT_ANGLES.slice(0, count).map((a) => {
    const p = ovalPoint(a, SEAT.rx, SEAT.rz);
    return { ...p, yaw: facing(p) };
  });
  const dp = ovalPoint(DEALER_ANGLE, SEAT.rx + 0.1, SEAT.rz);
  const dealerSpot = { ...dp, yaw: facing(dp) };

  const shadows = new THREE.InstancedMesh(shadowGeo, shadowMat, count + 1);
  const m4 = new THREE.Matrix4();
  [...spots, dealerSpot].forEach((p, i) => shadows.setMatrixAt(i, m4.makeTranslation(p.x, 0.03, p.z)));
  shadows.raycast = () => {};
  root.add(shadows);

  const marker = new THREE.Mesh(markerGeo, new THREE.MeshBasicMaterial({ color: 0xc9a04e, toneMapped: false, fog: false, side: THREE.DoubleSide }));
  marker.visible = false;
  marker.raycast = () => {};
  root.add(marker);

  const seats = spots.map((p, i) => {
    const meta = flies[i];
    const pivot = new THREE.Group();
    pivot.name = meta.id;
    pivot.userData.flyId = meta.id;
    pivot.position.set(p.x, 0, p.z);
    const pick = new THREE.Mesh(pickGeo, pickMat);
    pick.userData.flyId = meta.id;
    pivot.add(pick);
    root.add(pivot);
    const fly = createFlyRig(meta, p);
    root.add(fly.group);
    const out = new THREE.Vector3(p.x - TABLE.x, 0, p.z - TABLE.z).normalize();
    return {
      index: i, id: meta.id, name: meta.name, color: meta.color, angle: SEAT_ANGLES[i],
      pivot, pick, fly,
      label: overlay.add({ id: meta.id, name: meta.name, accent: hex(fly.accent) }),
      position: { x: p.x, y: 0, z: p.z },
      outward: { x: out.x, y: 0, z: out.z },
      cardAnchor: SPOTS.cards(i),
      seen: '',
    };
  });
  const byId = new Map(seats.map((s) => [s.id, s]));

  const dealerPivot = new THREE.Group();
  dealerPivot.position.set(dp.x, 0, dp.z);
  root.add(dealerPivot);
  const beetle = createBeetleRig(dealerSpot);
  root.add(beetle.group);
  const dealerLabel = overlay.add({ id: 'chip', name: 'Chip', dealer: true });
  overlay.set(dealerLabel, { stack: 'Dealer' });

  const manual = new Map();
  let state = null;
  let winners = new Set();
  let hand = null;
  let hoverId = null;
  let last = 0;
  let holdTimer = 0;

  function updateTags(next, winnerIds) {
    state = next || null;
    winners = new Set(winnerIds || []);
    const partyAnte = document.documentElement.classList.contains('party-on')
      && document.documentElement.dataset.party === 'betting';
    const soloAnte = !document.documentElement.classList.contains('party-on')
      && document.documentElement.dataset.bet === 'open'
      && state && !state.handLive;
    if (partyAnte || soloAnte) {
      winners.clear();
      if (partyAnte) manual.clear();
      else for (const [id, kind] of [...manual]) if (kind === 'win') manual.delete(id);
    } else if (state && !state.handLive) {
      for (const w of state.lastSettlement?.winners || []) if (w?.id) winners.add(w.id);
    }
    const now = clock();
    const handKey = `${state?.seed}:${state?.handNumber}`;
    if (handKey !== hand) { manual.clear(); hand = handKey; }
    const ev = lastEvent(state);

    const actor = seats.find((s) => s.id === state?.actorId) || null;
    marker.visible = Boolean(actor);
    if (actor) {
      marker.position.set(actor.position.x, 0.05, actor.position.z);
      marker.material.color.setHex(actor.color || 0xc9a04e);
    }

    // During an all-in runout, hold the result until the board has landed.
    const hold = Math.max(0, (shared.holdUntil || 0) - now);
    clearTimeout(holdTimer);
    if (hold > 0) holdTimer = setTimeout(() => updateTags(state, winners), hold * 1000 + 20);

    for (const seat of seats) {
      const row = state?.seats?.find((r) => r.id === seat.id);
      let kind = reactionFor(seat.id, row, winners, state, manual.get(seat.id) || '');
      let out = isOut(row, Boolean(state?.handLive));
      let stack = row ? row.stack : '';
      if (hold > 0 && !row?.folded && !row?.sittingOut) {
        kind = row?.allIn ? 'allin' : '';
        out = false;
        stack = seat.heldStack ?? stack;
      } else if (state?.handLive) seat.heldStack = stack;
      const mine = eventFor(state, seat.id);
      const key = kind === 'win' || kind === 'bust' || kind === 'fold' || kind === 'allin' ? `${handKey}:${kind}` : `${handKey}:${mine?.seq ?? ''}:${kind}`;
      if (key !== seat.seen) {
        seat.seen = key;
        if (kind && !(kind === 'bust' && row?.sittingOut)) react(seat.fly, kind, now, kind === 'win' ? 0.25 : 0);
      }
      const st = seat.fly.state;
      st.out = out;
      overlay.set(seat.label, {
        stack, kind, key, amount: amountFor(seat.id, kind, state),
        acting: Boolean(row?.isActor), out, fresh: Boolean(ev && ev.flyId === seat.id && state.handLive) || kind === 'win',
      });
    }
  }

  function setEmote(id, kind) {
    const k = emoteKind(kind);
    if (k) manual.set(id, k);
    else manual.delete(id);
    if (!state?.lastActions) updateTags(state, winners);
  }

  function setHover(id) {
    const next = byId.has(id) ? id : null;
    if (next === hoverId) return;
    hoverId = next;
    for (const s of seats) {
      s.fly.state.hover = s.id === next;
      overlay.hover(s.label, s.id === next);
    }
  }

  function placeAnchors() {
    for (const s of seats) {
      if (topView) s.label.anchor.set(s.position.x + s.outward.x * 0.35, 1.0, s.position.z + s.outward.z * 0.35);
      else s.label.anchor.set(s.position.x, s.fly.top + 0.06, s.position.z);
    }
    if (topView) dealerLabel.anchor.set(dp.x - 0.3, 1.0, dp.z);
    else dealerLabel.anchor.set(dp.x, beetle.top + 0.08, dp.z);
    overlay.touch();
  }

  function tick(time, camera) {
    const now = clock();
    const dt = last ? Math.min(0.1, Math.max(0, now - last)) : 0.016;
    last = now;
    const still = reducedMotion();
    for (const s of seats) animateFly(s.fly, now, dt, still);
    animateBeetle(beetle, now, dt, still);
    if (camera) {
      overlay.update(camera, topView, time);
    }
  }

  const offDeal = on('deal', ({ throws, hold }) => {
    const now = clock();
    for (const t of throws) queueThrow(beetle, now, t.delay);
    if (hold > 0) {
      shared.holdUntil = now + hold;
      updateTags(state, winners);
    }
  });

  placeAnchors();
  emit('reset');

  const cast = {
    seats,
    root,
    dealer: { pivot: dealerPivot, group: beetle.group },
    faceTable() { overlay.invalidate(); },
    updateTags,
    setFlyEmote: setEmote,
    setTopView() { placeAnchors(); },
    setHover,
    tick,
    pickables: () => seats.map((s) => s.pick),
    labelAt: (x, y) => overlay.hit(x, y),
    dispose() {
      offDeal();
      clearTimeout(holdTimer);
      shared.holdUntil = 0;
      for (const s of seats) disposeRig(s.fly);
      disposeRig(beetle);
      shadows.dispose();
      marker.material.dispose();
      overlay.dispose();
      root.removeFromParent();
      if (activeCast === cast) activeCast = null;
    },
  };
  activeCast = cast;
  return cast;
}

/** Top view on/off: labels move outside each fly. */
export function setCastTopView(on) {
  topView = Boolean(on);
  activeCast?.setTopView(topView);
}

/** Force a word for states that carry no action history. */
export function setFlyEmote(id, kind) {
  activeCast?.setFlyEmote(id, kind);
}

export function setCastHover(id) {
  activeCast?.setHover(id);
}

/** The fly whose name tag is under this screen point. */
export function castLabelAt(x, y) {
  return activeCast?.labelAt(x, y) || null;
}
