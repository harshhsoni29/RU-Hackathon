/**
 * Solo pricing data. WIN_RATE is each fly's share of pots in 12-hand sessions with fresh stacks,
 * and CONTEXT[a][b] is how a's share shifts when b is also at the table (Mani, for one, takes
 * a big bite out of everyone else). Measured over 120,000 seeded hands.
 * After changing how flies play, run `node scripts/rates.mjs` and paste its output over the tables below.
 */
export const WIN_RATE = Object.freeze({
  vera: 0.1027,
  buzz: 0.1884,
  nib: 0.0480,
  callie: 0.2321,
  mani: 0.3465,
  soni: 0.1565,
  clock: 0.1041,
  hex: 0.1033,
  pip: 0.1875,
  rook: 0.0452,
  zig: 0.2288,
  moss: 0.2094,
});

export const CONTEXT = Object.freeze({
  vera: Object.freeze({ buzz: 1.014, nib: 1.003, callie: 0.96, mani: 0.856, soni: 1, hex: 1.137, pip: 0.971, rook: 1.073, zig: 0.969, moss: 1.029 }),
  buzz: Object.freeze({ vera: 1.027, nib: 1.027, callie: 0.991, mani: 0.814, soni: 1, clock: 1.026, hex: 1.062, pip: 1.021, rook: 1.055, moss: 1.013 }),
  nib: Object.freeze({ vera: 1.101, buzz: 1.096, callie: 1.009, mani: 0.664, soni: 1, clock: 1.043, hex: 1.202, pip: 0.989, zig: 0.876, moss: 1.077 }),
  callie: Object.freeze({ vera: 1.024, buzz: 1.007, nib: 0.996, mani: 0.91, soni: 1, clock: 1.015, hex: 1.047, pip: 0.994, rook: 1.054, zig: 0.973 }),
  mani: Object.freeze({ vera: 1.003, buzz: 1.05, nib: 1.049, callie: 0.95, soni: 1, clock: 1.018, hex: 1.024, pip: 0.977, rook: 1.016, zig: 0.946, moss: 0.972 }),
  soni: Object.freeze({ vera: 0.991, buzz: 0.997, nib: 1.008, callie: 1.012, mani: 1.014, clock: 1.005, hex: 0.985, pip: 0.991, rook: 0.993, zig: 1.012, moss: 0.995 }),
  clock: Object.freeze({ buzz: 1.021, nib: 1.032, callie: 0.986, mani: 0.827, soni: 1, hex: 1.073, pip: 1.005, rook: 1.055, zig: 0.993, moss: 1.055 }),
  hex: Object.freeze({ vera: 1.036, buzz: 1.02, nib: 1.048, callie: 0.954, mani: 0.861, soni: 1, clock: 1.02, pip: 1.019, rook: 1.056, zig: 0.967, moss: 1.059 }),
  pip: Object.freeze({ vera: 1.043, buzz: 0.997, nib: 1.057, callie: 0.957, mani: 0.835, soni: 1, clock: 1.022, hex: 1.074, rook: 1.057, zig: 0.973, moss: 1.023 }),
  rook: Object.freeze({ vera: 1.036, buzz: 1.201, callie: 0.958, mani: 0.684, soni: 1, clock: 1.104, hex: 1.168, pip: 1.047, zig: 0.814, moss: 1.042 }),
  zig: Object.freeze({ vera: 1.048, nib: 1.049, callie: 0.986, mani: 0.845, soni: 1, clock: 1.001, hex: 1.071, pip: 1.001, rook: 1.027, moss: 1.005 }),
  moss: Object.freeze({ vera: 1.024, buzz: 1.003, nib: 1.022, mani: 0.929, soni: 1, clock: 1.004, hex: 1.039, pip: 0.988, rook: 1.037, zig: 0.968 }),
});
