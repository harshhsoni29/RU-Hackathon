/** A fanned full house, aces over fives, drawn for the title screen. */

const INK = '#0f0b0c';
const RED = '#d0142a';
const PAPER = '#f7f1f1';

// Each suit fits a 100×100 box centred on the origin.
const SUITS = {
  s: '<path d="M0-50C12-30 48-12 48 12c0 20-24 28-38 14 2 12 7 19 16 24h-52c9-5 14-12 16-24-14 14-38 6-38-14 0-24 36-42 48-62z"/>',
  h: '<path d="M0 46C-14 30-48 10-48-18c0-30 38-36 48-10 10-26 48-20 48 10 0 28-34 48-48 64z"/>',
  d: '<path d="M0-50C12-30 24-14 38 0 24 14 12 30 0 50-12 30-24 14-38 0-24-14-12-30 0-50z"/>',
  c: '<circle cy="-24" r="22"/><circle cx="-25" cy="8" r="22"/><circle cx="25" cy="8" r="22"/><path d="M-12-10h24l10 20H-22zM-5 10c0 20-6 32-18 40h46C11 42 5 30 5 10z"/>',
};

const HAND = [['A', 'c'], ['A', 'd'], ['A', 'h'], ['5', 'h'], ['5', 's']];
const W = 180;
const H = 260;

const suit = (k, x, y, size) => `<use href="#fh-${k}" transform="translate(${x} ${y}) scale(${size / 100})"/>`;

function corner(rank, k) {
  return `<text x="25" y="44" text-anchor="middle" font-size="38" style="font-family:var(--font-display)">${rank}</text>${suit(k, 25, 64, 24)}`;
}

const FIVE = [[68, 84], [112, 84], [90, 130], [68, 176], [112, 176]];

function face(rank, k) {
  if (rank === 'A') return suit(k, W / 2 - 8, H / 2, 84);
  return FIVE.map(([x, y]) => suit(k, x, y, 34)).join('');
}

function card([rank, k], i) {
  const ink = k === 'h' || k === 'd' ? RED : INK;
  const angle = (i - 2) * 10;
  const c = corner(rank, k);
  return `<g transform="rotate(${angle} 90 500)">
    <rect x="5" y="6" width="${W}" height="${H}" rx="12" fill="#000" opacity="0.35"/>
    <rect width="${W}" height="${H}" rx="12" fill="${PAPER}" stroke="${INK}" stroke-width="3"/>
    <g fill="${ink}">${c}<g transform="rotate(180 90 130)">${c}</g>${face(rank, k)}</g>
  </g>`;
}

export const FULL_HOUSE = `
<svg class="title-ace" viewBox="-100 -25 390 340" role="img" aria-label="A full house: three aces and two fives">
  <defs>${Object.entries(SUITS).map(([k, d]) => `<g id="fh-${k}">${d}</g>`).join('')}</defs>
  <g transform="rotate(-8 90 160)">${HAND.map(card).join('')}</g>
</svg>`;
