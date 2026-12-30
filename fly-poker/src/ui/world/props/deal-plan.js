/**
 * Pure card layout and deal planning.
 * A pose is { x, y, z, w, h, yaw, tilt, fan }. `yaw` turns the card so its top
 * points away from the viewer; `tilt` lifts that top edge off the felt.
 */

import { SEAT_ANGLES, SPOTS, TABLE } from '../../stage.js';

export const CARD_ASPECT = 1.4;
export const HOLE_STAGGER = 0.075;
export const HOLE_TIME = 0.62;
export const BOARD_TRAVEL = 0.42;
export const BOARD_FLIP = 0.36;
export const MUCK_TIME = 0.5;
const LIFT = 0.012;

export function rankSuit(card) {
  if (!card) return null;
  if (typeof card === 'string' && card.length >= 2) return { rank: card[0], suit: card[1] };
  if (card.rank && card.suit) return { rank: card.rank, suit: card.suit };
  return null;
}

export function cardCode(card) {
  const rs = rankSuit(card);
  return rs ? rs.rank + rs.suit : '';
}

export function holeSignature(state) {
  const body = (state?.seats || []).map((s) => `${s.id}:${(s.holeCards || []).map(cardCode).join('')}`).join('|');
  return `${state?.seed ?? ''}:${state?.handNumber ?? 0}#${body}`;
}

/** No live hand, board, or hole cards — table should look empty (party antes, etc.). */
export function tableBare(state) {
  if (state?.handLive) return false;
  if ((state?.board || []).length) return false;
  return !(state?.seats || []).some((s) => (s.holeCards || []).some(rankSuit));
}

/** Yaw that faces cards to the viewer, snapped to quarter turns so orbiting stays calm. */
export function viewYaw(position, up, top) {
  const dx = top ? -up.x : position.x - TABLE.x;
  const dz = top ? -up.z : position.z - TABLE.z;
  const yaw = Math.round(Math.atan2(dx, dz) / (Math.PI / 2)) * (Math.PI / 2);
  return yaw === 0 ? 0 : yaw;
}

const sideways = (yaw) => Math.abs(Math.sin(yaw)) > 0.5;

function pose(x, z, w, view, tilt, fan = 0, layer = 0) {
  const h = w * CARD_ASPECT;
  const t = view.top ? 0 : tilt;
  return {
    x, z, w, h, fan, yaw: view.yaw, tilt: t,
    y: TABLE.top + LIFT + layer * 0.012 + (h / 2) * Math.sin(t),
  };
}

/** Axis-aligned half extents of a card on the felt. */
export function cardFootprint(p) {
  const depth = p.h * Math.cos(p.tilt || 0);
  const c = Math.abs(Math.cos(p.yaw));
  const s = Math.abs(Math.sin(p.yaw));
  return { x: p.x, z: p.z, hx: (p.w * c + depth * s) / 2, hz: (p.w * s + depth * c) / 2 };
}

export function boardPose(index, view) {
  const side = sideways(view.yaw);
  const w = side ? 0.52 : view.top ? 0.64 : 0.62;
  const gap = side ? w * CARD_ASPECT + 0.04 : w + 0.06;
  return pose(SPOTS.board.x + (index - 2) * gap, SPOTS.board.z, w, view, 0.5);
}

function holeSize(view) {
  // Rail cards lie nearly flat so a seat-aligned pair stays readable from the camera.
  return view.top ? { w: 0.48, tilt: 0 } : { w: 0.48, tilt: 0.18 };
}

const SPREAD = 0.78; // rail: second card's offset as a share of card width (a slight fan)
const TOP_SPREAD = 1.12; // top: gap so both ranks stay fully readable

/** Outward (toward the fly) and tangent axes for a seat. */
export function seatAxes(seat) {
  const spot = SPOTS.cards(seat);
  const len = Math.hypot(spot.x - TABLE.x, spot.z - TABLE.z) || 1;
  const out = { x: (spot.x - TABLE.x) / len, z: (spot.z - TABLE.z) / len };
  return { spot, out, tan: { x: -out.z, z: out.x } };
}

function feltK(x, z) {
  return Math.hypot((x - TABLE.x) / TABLE.feltRx, (z - TABLE.z) / TABLE.feltRz);
}

/** Find the nearest spot to SPOTS.cards where the pair clears stacks, bets, the board, and the rail. */
const centerCache = new Map();
function pairCenter(seat, view) {
  const yaw = holeYaw(seat, view);
  const key = `${seat}|${view.top ? 1 : 0}|${yaw.toFixed(3)}|${view.yaw.toFixed(3)}`;
  if (centerCache.has(key)) return centerCache.get(key);
  const { spot } = seatAxes(seat);
  const { w, tilt } = holeSize(view);
  const axis = pairAxis(seat, view);
  const one = cardFootprint(pose(0, 0, w, { ...view, yaw }, tilt));
  const extra = (w * pairSpread(view)) / 2;
  const hx = one.hx + Math.abs(axis.x) * extra;
  const hz = one.hz + Math.abs(axis.z) * extra;
  const blockers = [];
  SEAT_ANGLES.forEach((_, i) => {
    blockers.push({ ...SPOTS.stack(i), r: 0.2 });
    blockers.push({ ...SPOTS.bet(i), r: 0.13 });
    if (i !== seat) blockers.push({ ...SPOTS.cards(i), r: 0.34 });
  });
  blockers.push({ ...SPOTS.deck, r: 0.3 });
  const b0 = cardFootprint(boardPose(0, view));
  const b4 = cardFootprint(boardPose(4, view));
  const board = { x: 0, z: b0.z, hx: b4.x + b4.hx, hz: b0.hz };

  const cost = (x, z) => {
    let c = Math.hypot(x - spot.x, z - spot.z);
    for (const b of blockers) {
      const ox = hx + b.r - Math.abs(x - b.x);
      const oz = hz + b.r - Math.abs(z - b.z);
      if (ox > 0 && oz > 0) c += 20 * Math.min(ox, oz) + 1;
    }
    const ox = hx + board.hx + 0.05 - Math.abs(x - board.x);
    const oz = hz + board.hz + 0.05 - Math.abs(z - board.z);
    if (ox > 0 && oz > 0) c += 20 * Math.min(ox, oz) + 1;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const k = feltK(x + sx * hx, z + sz * hz);
        if (k > 0.98) c += 30 * (k - 0.98) + 0.5;
      }
    }
    return c;
  };
  let best = { x: spot.x, z: spot.z, c: cost(spot.x, spot.z) };
  for (let r = 0.04; r <= 0.42; r += 0.04) {
    for (let a = 0; a < 24; a++) {
      const x = spot.x + Math.cos((a / 24) * Math.PI * 2) * r;
      const z = spot.z + Math.sin((a / 24) * Math.PI * 2) * r;
      const c = cost(x, z);
      if (c < best.c) best = { x, z, c };
    }
  }
  centerCache.set(key, best);
  return best;
}

function faceAwayFromCamera(yaw, view) {
  const topX = -Math.sin(yaw);
  const topZ = -Math.cos(yaw);
  const camX = Math.sin(view.yaw);
  const camZ = Math.cos(view.yaw);
  return topX * camX + topZ * camZ > 0 ? yaw + Math.PI : yaw;
}

function pairSpread(view) {
  return view.top ? TOP_SPREAD : SPREAD;
}

/** Screen-horizontal axis so a camera-facing top-view pair sits side by side. */
function pairAxis(seat, view) {
  if (view.top) return { x: Math.cos(view.yaw), z: -Math.sin(view.yaw) };
  return seatAxes(seat).tan;
}

/**
 * Hole-card yaw. Top view faces the lens so ranks stay upright on screen.
 * Rail view lines the long axis up with the seat, then turns toward the camera
 * when that would leave the face edge-on so the spectator can still read the ranks.
 */
export function holeYaw(seat, view) {
  if (view.top) return view.yaw;
  const { out } = seatAxes(seat);
  let yaw = faceAwayFromCamera(Math.atan2(out.x, out.z), view);
  const edge = Math.abs(Math.sin(yaw - view.yaw));
  if (edge > 0.62) {
    const toward = Math.atan2(Math.sin(view.yaw - yaw), Math.cos(view.yaw - yaw));
    yaw = faceAwayFromCamera(yaw + toward * Math.min(1, (edge - 0.62) / 0.38) * 0.78, view);
  }
  return yaw;
}

export function holePose(seat, index, view) {
  const { w, tilt } = holeSize(view);
  const c = pairCenter(seat, view);
  const yaw = holeYaw(seat, view);
  const axis = pairAxis(seat, view);
  const s = index === 0 ? -1 : 1;
  const off = (s * w * pairSpread(view)) / 2;
  return pose(c.x + axis.x * off, c.z + axis.z * off, w, { ...view, yaw }, tilt, -s * 0.05, index);
}

export const DECK_W = 0.4;
export const DECK_H = 0.1;

export function deckPose() {
  return { x: SPOTS.deck.x, y: TABLE.top + DECK_H + 0.01, z: SPOTS.deck.z, w: DECK_W, h: DECK_W * CARD_ASPECT, yaw: Math.PI / 2, tilt: 0, fan: 0 };
}

/** Muck pile on the open side of the deck. */
export function muckPose(seat, index) {
  const k = seat * 2 + index;
  return {
    x: SPOTS.deck.x + 0.2 + index * 0.018,
    y: TABLE.top + LIFT + k * 0.003,
    z: SPOTS.deck.z + 0.56 + seat * 0.022,
    w: DECK_W, h: DECK_W * CARD_ASPECT, yaw: Math.PI / 2, tilt: 0, fan: (index - 0.5) * 0.03,
  };
}

export function dealOrder(seats, buttonId) {
  const list = seats || [];
  const live = (s) => (s.holeCards || []).some(rankSuit);
  const at = list.findIndex((s) => s.id === buttonId);
  if (at < 0) return list.filter(live);
  return list.slice(at + 1).concat(list.slice(0, at + 1)).filter(live);
}

const BOARD_STEP = 0.1;
const FLIP_STEP = 0.24;

/**
 * What has to move to go from `prev` (an earlier plan) to `state`.
 * Board tasks carry `flipAt`, the absolute second the flip begins.
 */
export function planDeal(prev, state) {
  const seats = state?.seats || [];
  const holeKey = holeSignature(state);
  const boardCodes = (state?.board || []).map(cardCode);
  const holeChanged = !prev || prev.holeKey !== holeKey;
  const tasks = [];

  let clock = 0;
  if (holeChanged) {
    const order = dealOrder(seats, state?.buttonId);
    for (let round = 0; round < 2; round++) {
      for (const seat of order) {
        const card = rankSuit(seat.holeCards[round]);
        if (!card) continue;
        const delay = tasks.length * HOLE_STAGGER;
        tasks.push({ kind: 'hole', id: seat.id, seat: seat.seat ?? seats.indexOf(seat), index: round, card, delay, duration: HOLE_TIME });
        clock = delay + HOLE_TIME;
      }
    }
  }

  const old = holeChanged ? [] : prev.boardCodes;
  const keep = old.length <= boardCodes.length && old.every((c, i) => c === boardCodes[i]);
  const from = keep ? old.length : 0;
  const count = boardCodes.length - from;
  // A full runout from preflop moves a little quicker.
  const flipStep = count > 3 ? 0.2 : FLIP_STEP;
  const lead = count && !holeChanged ? 0.18 : 0;
  for (let i = from; i < boardCodes.length; i++) {
    const card = rankSuit(state.board[i]);
    if (!card) continue;
    const k = i - from;
    const delay = clock + lead + k * BOARD_STEP;
    const flipAt = clock + lead + BOARD_TRAVEL + k * flipStep;
    tasks.push({ kind: 'board', index: i, card, delay, flipAt, duration: flipAt - delay + BOARD_FLIP });
  }

  const before = holeChanged ? [] : prev.folded;
  const folded = seats.filter((s) => s.folded && (s.holeCards || []).length).map((s) => s.id);
  const mucks = folded.filter((id) => !before.includes(id));
  return { holeKey, holeChanged, keepBoard: keep, boardCodes, folded, mucks, tasks };
}

export function planLength(plan) {
  return plan.tasks.reduce((m, t) => Math.max(m, t.delay + t.duration), 0);
}
