/** Canvas art for playing cards: jumbo indices, vector suits, and slanted blocks like the UI. */

export const ART_W = 256;
export const ART_H = 358;
const PAPER = '#fbf7f5';
const INK = '#0f0b0c';
const RED = '#d0142a';
const display = (px) => `400 ${px}px "Dela Gothic One", "Arial Black", sans-serif`;

export const isRed = (suit) => suit === 'h' || suit === 'd';

/** Suit outline in a 100x100 box centered on the origin. */
export function suitPath(g, suit) {
  g.beginPath();
  if (suit === 'h') {
    g.moveTo(0, 46);
    g.bezierCurveTo(-14, 30, -50, 8, -50, -18);
    g.bezierCurveTo(-50, -50, -10, -54, 0, -26);
    g.bezierCurveTo(10, -54, 50, -50, 50, -18);
    g.bezierCurveTo(50, 8, 14, 30, 0, 46);
  } else if (suit === 'd') {
    g.moveTo(0, -50);
    g.quadraticCurveTo(14, -20, 40, 0);
    g.quadraticCurveTo(14, 20, 0, 50);
    g.quadraticCurveTo(-14, 20, -40, 0);
    g.quadraticCurveTo(-14, -20, 0, -50);
  } else if (suit === 's') {
    g.moveTo(0, -50);
    g.bezierCurveTo(12, -30, 50, -12, 50, 12);
    g.bezierCurveTo(50, 36, 20, 42, 6, 24);
    g.quadraticCurveTo(8, 40, 20, 50);
    g.lineTo(-20, 50);
    g.quadraticCurveTo(-8, 40, -6, 24);
    g.bezierCurveTo(-20, 42, -50, 36, -50, 12);
    g.bezierCurveTo(-50, -12, -12, -30, 0, -50);
  } else {
    const lobe = (x, y) => { g.moveTo(x + 22, y); g.arc(x, y, 22, 0, Math.PI * 2); };
    lobe(0, -26); lobe(-26, 8); lobe(26, 8);
    g.moveTo(14, 0); g.arc(0, 0, 14, 0, Math.PI * 2);
    g.moveTo(-5, 6);
    g.quadraticCurveTo(-6, 38, -20, 50);
    g.lineTo(20, 50);
    g.quadraticCurveTo(6, 38, 5, 6);
  }
  g.closePath();
}

function pip(g, suit, x, y, size, color, turn = 0) {
  g.save();
  g.translate(x, y);
  g.rotate(turn);
  g.scale(size / 100, size / 100);
  suitPath(g, suit);
  g.fillStyle = color;
  g.fill();
  g.restore();
}

function fitText(g, text, x, y, maxW) {
  const w = g.measureText(text).width;
  g.save();
  g.translate(x, y);
  if (w > maxW) g.scale(maxW / w, 1);
  g.fillText(text, 0, 0);
  g.restore();
}

function slab(g, pts, fill) {
  g.beginPath();
  pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.closePath();
  g.fillStyle = fill;
  g.fill();
}

/** A big suit with a hard offset shadow. */
function bold(g, suit, x, y, size, ink) {
  pip(g, suit, x + 7, y + 7, size, ink === RED ? INK : RED);
  pip(g, suit, x, y, size, ink);
}

function court(g, rank, suit, ink) {
  const other = ink === RED ? INK : RED;
  slab(g, [[142, 34], [246, 18], [238, 336], [136, 344]], other);
  slab(g, [[136, 26], [240, 10], [232, 328], [130, 336]], ink);
  g.fillStyle = PAPER;
  g.font = display(84);
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  fitText(g, rank, 185, 214, 84);
  pip(g, suit, 187, 92, 52, PAPER);
  pip(g, suit, 182, 272, 52, PAPER, Math.PI);
}

/** Draw one face into a 256x358 box at the origin. */
export function drawFace(g, rank, suit) {
  const ink = isRed(suit) ? RED : INK;
  g.fillStyle = PAPER;
  g.fillRect(0, 0, ART_W, ART_H);
  g.strokeStyle = INK;
  g.lineWidth = 6;
  g.strokeRect(3, 3, ART_W - 6, ART_H - 6);

  const label = rank === 'T' ? '10' : String(rank);
  const royal = rank === 'J' || rank === 'Q' || rank === 'K';
  g.fillStyle = ink;
  g.font = display(128);
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  fitText(g, label, royal ? 66 : 70, 156, royal ? 98 : 108);
  pip(g, suit, 68, 222, 88, ink);

  if (royal) { court(g, rank, suit, ink); return; }
  if (rank === 'A') bold(g, suit, 178, 262, 124, ink);
  else pip(g, suit, 184, 276, 108, ink);

  // Small index in the top right keeps the card reading as a card.
  g.fillStyle = ink;
  g.font = display(62);
  fitText(g, label, 192, 92, 84);
  slab(g, [[154, 108], [234, 104], [230, 112], [150, 116]], ink);
}

/** Red and black back, symmetric under a half turn. */
export function drawBack(g) {
  const W = ART_W, H = ART_H;
  g.fillStyle = PAPER;
  g.fillRect(0, 0, W, H);
  g.save();
  g.beginPath(); g.rect(14, 14, W - 28, H - 28); g.clip();
  g.fillStyle = RED;
  g.fillRect(0, 0, W, H);
  g.fillStyle = '#9c0e20';
  for (let y = 14, r = 0; y < H; y += 16, r++) {
    for (let x = 14 + (r % 2) * 8; x < W; x += 16) { g.beginPath(); g.arc(x, y, 4.5, 0, Math.PI * 2); g.fill(); }
  }
  g.translate(W / 2, H / 2);
  for (const half of [0, 1]) {
    g.save();
    if (half) g.rotate(Math.PI);
    slab(g, [[-140, -170], [140, -170], [140, -150], [-140, -70]], INK);
    slab(g, [[-140, -58], [140, -138], [140, -130], [-140, -50]], PAPER);
    pip(g, 's', -70, -128, 34, PAPER);
    g.restore();
  }
  slab(g, [[0, -92], [84, 0], [0, 92], [-84, 0]], INK);
  slab(g, [[0, -80], [72, 0], [0, 80], [-72, 0]], PAPER);
  slab(g, [[0, -70], [62, 0], [0, 70], [-62, 0]], INK);
  pip(g, 'd', 0, 0, 70, RED);
  g.restore();
}
