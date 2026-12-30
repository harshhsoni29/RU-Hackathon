/** UI overlay colors. 3D materials use WORLD below. */
export const PALETTE = {
  void: 0x070506,
  black: 0x0f0b0c,
  charcoal: 0x1a1315,
  smoke: 0x2e2225,
  ash: 0x7d6c6f,
  bone: 0xf7f1f1,
  redDeep: 0x5c0a12,
  red: 0xd0142a,
  redHot: 0xff3b4a,
  blush: 0xffb3b8,
};
export const FONT = {
  display: '"Dela Gothic One", "Arial Black", sans-serif',
  accent: 'italic 800 100px "Bodoni Moda", Didot, serif',
  text: '"Barlow", "Segoe UI", sans-serif',
};
/** Resolves once canvas text can use the real faces, or after a short wait. */
export const fontsReady = Promise.race([
  Promise.all(['40px "Dela Gothic One"', 'italic 800 40px "Bodoni Moda"', '700 40px "Barlow"'].map((f) => document.fonts.load(f))).catch(() => {}),
  new Promise((r) => setTimeout(r, 2500)),
]);

/** Full-color palette for the 3D world. The red/black PALETTE above is for UI-like overlays only. */
export const WORLD = {
  felt: 0x1d6b45,
  feltDeep: 0x124a30,
  wood: 0x5a3420,
  woodDark: 0x2e1a10,
  leather: 0x4a2a1c,
  brass: 0xc9a04e,
  carpet: 0x6e1f2a,
  wall: 0x2f3b36,
  panel: 0x4a2e1c,
  bar: 0x3a2418,
  ceiling: 0x2a221c,
  carpetDeep: 0x4a141c,
  lamp: 0xffd9a8,
  fill: 0x8fa6c8,
  ambient: 0x1c1512,
  cardWhite: 0xfbf8f0,
  cardRed: 0xc8282e,
  cardBlack: 0x1c1c22,
  chips: [0xf2efe6, 0xc8282e, 0x2a5caa, 0x2e8b57, 0x222226, 0x7a4aa8],
};
