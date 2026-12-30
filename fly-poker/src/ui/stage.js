/** Where the table and seats sit. Room, flies, cards, and cameras all build around these numbers. */

/** Enclosed den. The spectator camera often sits outside; walls hide when the camera is beyond them. */
export const ROOM = { halfW: 10.6, halfD: 9.4, height: 20 };

/** `top` is the felt surface. Wide oval, matching the original table. */
export const TABLE = {
  x: 0,
  z: 0,
  top: 0.8,
  feltRx: 4.9,
  feltRz: 3.6,
  apronRx: 5.15,
  apronRz: 3.82,
};

export const SEAT = { rx: 6.3, rz: 5.0 };

const rad = (d) => (d * Math.PI) / 180;
/** Dealer at the left end (180°). Six seats spread around the oval; the near rail stays open for the camera. */
export const DEALER_ANGLE = Math.PI;
export const SEAT_ANGLES = Object.freeze([225, 270, 315, 0, 45, 135].map(rad));
/** @deprecated Prefer SEAT_ANGLES + lineup order. Kept for older call sites. */
export const SEATS = SEAT_ANGLES.map((angle, index) => ({ index, angle }));

export function ovalPoint(angle, rx, rz, origin = TABLE) {
  return {
    x: origin.x + Math.cos(angle) * rx,
    y: 0,
    z: origin.z + Math.sin(angle) * rz,
  };
}

const on = (angle, k) => ({ ...ovalPoint(angle, TABLE.feltRx * k, TABLE.feltRz * k), y: TABLE.top });

/** Fixed spots on the felt. Cards, bets, and stacks stay clear of each other and the rail. */
export const SPOTS = {
  deck: on(DEALER_ANGLE, 0.72),
  board: { x: 0, y: TABLE.top, z: -0.22 },
  pot: { x: 0, y: TABLE.top, z: 0.92 },
  cards: (i) => on(SEAT_ANGLES[i], 0.76),
  bet: (i) => on(SEAT_ANGLES[i], 0.5),
  stack: (i) => on(SEAT_ANGLES[i] + rad(14), 0.84),
};
