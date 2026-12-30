/** Canvas art for playing cards: jumbo indices, vector suits, engraved ornament. */

export const ART_W = 256;
export const ART_H = 358;
const PAPER = '#fbf8f0';
const INK = '#1c1c22';
const RED = '#c8282e';
const DEEP = '#1d4f8a';
const DISPLAY = '700 100px Georgia, "Times New Roman", serif';
const SERIF = '700 100px Georgia, "Times New Roman", serif';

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

function scroll(g, x, y, s, dir = 1) {
  g.save();
  g.translate(x, y);
  g.scale(s * dir, s);
  g.beginPath();
  g.moveTo(0, 0);
  g.bezierCurveTo(10, -14, 30, -12, 30, 2);
  g.bezierCurveTo(30, 12, 16, 12, 16, 4);
  g.bezierCurveTo(16, -1, 22, -1, 22, 3);
  g.stroke();
  g.beginPath();
  g.moveTo(4, -5);
  g.bezierCurveTo(2, -18, 10, -24, 16, -24);
  g.bezierCurveTo(14, -16, 10, -10, 4, -5);
  g.fill();
  g.restore();
}

/** A large suit filled with engraved hatching and filigree. */
function engraved(g, suit, x, y, size, ink, paper) {
  g.save();
  g.translate(x, y);
  g.scale(size / 100, size / 100);
  suitPath(g, suit);
  g.fillStyle = ink;
  g.fill();
  g.save();
  g.scale(0.8, 0.8);
  suitPath(g, suit);
  g.clip();
  g.fillStyle = paper;
  g.fillRect(-60, -60, 120, 120);
  g.strokeStyle = ink;
  g.lineWidth = 1.6;
  g.beginPath();
  for (let i = -100; i < 100; i += 6) { g.moveTo(i, -60); g.lineTo(i + 60, 60); }
  g.stroke();
  g.restore();
  g.save();
  g.scale(0.8, 0.8);
  g.fillStyle = ink;
  g.strokeStyle = ink;
  g.beginPath(); g.ellipse(0, 2, 26, 24, 0, 0, Math.PI * 2); g.fillStyle = paper; g.fill();
  g.fillStyle = ink;
  g.lineWidth = 3;
  scroll(g, 1, 8, 0.8, 1);
  scroll(g, -1, 8, 0.8, -1);
  g.restore();
  g.scale(0.26, 0.26);
  g.translate(0, 20);
  suitPath(g, suit);
  g.fillStyle = ink;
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

function court(g, rank, suit, ink) {
  g.save();
  g.strokeStyle = ink;
  g.lineWidth = 3;
  g.strokeRect(128, 128, 100, 196);
  g.fillStyle = ink;
  g.font = '700 92px Georgia, serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(rank, 178, 226);
  pip(g, suit, 178, 156, 42, ink);
  pip(g, suit, 178, 296, 42, ink, Math.PI);
  g.restore();
}

/** Draw one face into a 256x358 box at the origin. */
export function drawFace(g, rank, suit) {
  const ink = isRed(suit) ? RED : INK;
  g.fillStyle = PAPER;
  g.fillRect(0, 0, ART_W, ART_H);
  g.strokeStyle = 'rgba(18,12,14,0.18)';
  g.lineWidth = 3;
  g.strokeRect(9, 9, ART_W - 18, ART_H - 18);

  const label = rank === 'T' ? '10' : String(rank);
  g.fillStyle = ink;
  g.font = `700 132px Georgia, serif`;
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  fitText(g, label, 72, 160, 112);
  pip(g, suit, 70, 222, 92, ink);

  if (rank === 'J' || rank === 'Q' || rank === 'K') court(g, rank, suit, ink);
  else if (rank === 'A') engraved(g, suit, 178, 262, 128, ink, PAPER);
  else pip(g, suit, 184, 276, 108, ink);

  // Small mirrored index in the top right keeps the card reading as a card.
  if (rank !== 'J' && rank !== 'Q' && rank !== 'K') {
    g.fillStyle = ink;
    g.font = SERIF.replace('100px', '64px');
    fitText(g, label, 196, 92, 80);
    g.fillRect(160, 108, 72, 4);
  }
}

/** Ornate engraved back, symmetric under a half turn. */
export function drawBack(g) {
  const W = ART_W, H = ART_H;
  g.fillStyle = PAPER;
  g.fillRect(0, 0, W, H);
  g.fillStyle = '#1d4f8a';
  g.fillRect(12, 12, W - 24, H - 24);
  g.save();
  g.beginPath(); g.rect(24, 24, W - 48, H - 48); g.clip();
  g.fillStyle = DEEP;
  g.fillRect(0, 0, W, H);
  g.strokeStyle = 'rgba(244,236,234,0.28)';
  g.lineWidth = 1.5;
  g.beginPath();
  for (let i = -H; i < W + H; i += 16) {
    g.moveTo(i, 0); g.lineTo(i + H, H);
    g.moveTo(i, 0); g.lineTo(i - H, H);
  }
  g.stroke();
  g.fillStyle = 'rgba(244,236,234,0.5)';
  for (let y = 32; y < H; y += 16) for (let x = (y / 16) % 2 ? 8 : 0; x < W; x += 16) g.fillRect(x + 7, y - 1, 2.5, 2.5);
  g.restore();
  g.strokeStyle = PAPER;
  g.lineWidth = 3;
  g.strokeRect(22, 22, W - 44, H - 44);
  g.lineWidth = 1.2;
  g.strokeRect(30, 30, W - 60, H - 60);

  for (const half of [0, 1]) {
    g.save();
    g.translate(W / 2, H / 2);
    if (half) g.rotate(Math.PI);
    g.strokeStyle = PAPER; g.fillStyle = PAPER; g.lineWidth = 2.4;
    for (const d of [-1, 1]) {
      scroll(g, d * 50, -118, 1.3, d);
      scroll(g, d * 6, -112, 1.1, d);
      g.save(); g.translate(d * 84, -60); g.rotate(d * Math.PI / 2); scroll(g, 0, 0, 1, d); g.restore();
      pip(g, 'd', d * 84, -136, 14, PAPER);
    }
    pip(g, 's', 0, -128, 22, PAPER);
    g.restore();
  }
  // Medallion.
  g.save();
  g.translate(W / 2, H / 2);
  g.fillStyle = INK;
  g.beginPath(); g.ellipse(0, 0, 66, 92, 0, 0, Math.PI * 2); g.fill();
  g.strokeStyle = PAPER; g.lineWidth = 4; g.stroke();
  g.lineWidth = 1.5;
  g.beginPath(); g.ellipse(0, 0, 58, 84, 0, 0, Math.PI * 2); g.stroke();
  g.beginPath();
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    g.moveTo(Math.cos(a) * 30, Math.sin(a) * 40);
    g.lineTo(Math.cos(a) * 56, Math.sin(a) * 82);
  }
  g.strokeStyle = 'rgba(29,79,138,0.9)';
  g.lineWidth = 2;
  g.stroke();
  g.restore();
  engraved(g, 's', W / 2, H / 2, 84, PAPER, INK);
}
