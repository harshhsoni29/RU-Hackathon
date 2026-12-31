/**
 * Party pricing data. WIN_RATE is each fly's share of pots over 120,000 hands in 10-round matches,
 * and CONTEXT[a][b] is how a's share shifts when b is also at the table.
 * After changing how flies play, run `node scripts/rates.mjs party` and paste its output over the tables below.
 */
export const WIN_RATE = Object.freeze({
  buzz: 0.1837,
  callie: 0.2299,
  clock: 0.1035,
  hex: 0.1045,
  mani: 0.3493,
  moss: 0.2135,
  nib: 0.0485,
  pip: 0.1902,
  rook: 0.0420,
  soni: 0.1541,
  vera: 0.1028,
  zig: 0.2306,
});

export const CONTEXT = Object.freeze({
  buzz: Object.freeze({ callie: 0.971, clock: 1.034, hex: 1.066, mani: 0.843, moss: 1.004, nib: 1.038, pip: 1.008, rook: 1.046, soni: 1, vera: 1.024 }),
  callie: Object.freeze({ buzz: 1.009, clock: 1.03, hex: 1.043, mani: 0.927, nib: 1.01, pip: 0.987, rook: 1.038, soni: 1, vera: 1.003, zig: 0.971 }),
  clock: Object.freeze({ buzz: 1.048, callie: 1.008, hex: 1.096, mani: 0.845, moss: 1.001, nib: 1.064, pip: 0.993, rook: 1.026, soni: 1, zig: 0.952 }),
  hex: Object.freeze({ buzz: 1.008, callie: 0.991, clock: 1.049, mani: 0.859, moss: 1.003, nib: 1.033, pip: 1.015, rook: 1.066, soni: 1, vera: 1.017, zig: 0.995 }),
  mani: Object.freeze({ buzz: 1.019, callie: 0.941, clock: 1.012, hex: 1.035, moss: 0.988, nib: 1.023, pip: 0.973, rook: 1.033, soni: 1, vera: 1.017, zig: 0.959 }),
  moss: Object.freeze({ buzz: 1.015, clock: 1.005, hex: 1.048, mani: 0.92, nib: 1.012, pip: 0.984, rook: 1.035, soni: 1, vera: 1.025, zig: 0.977 }),
  nib: Object.freeze({ buzz: 1.121, callie: 1, clock: 1.032, hex: 1.22, mani: 0.682, moss: 1.084, pip: 0.976, soni: 1, vera: 1.079, zig: 0.851 }),
  pip: Object.freeze({ buzz: 1.044, callie: 0.982, clock: 1.019, hex: 1.05, mani: 0.836, moss: 1.009, nib: 1.04, rook: 1.063, soni: 1, vera: 1.05, zig: 0.943 }),
  rook: Object.freeze({ buzz: 1.056, callie: 1, clock: 1.114, hex: 1.2, mani: 0.672, moss: 1.036, pip: 1.034, soni: 1, vera: 1.019, zig: 0.916 }),
  soni: Object.freeze({ buzz: 1.006, callie: 1.01, clock: 0.997, hex: 0.985, mani: 1.001, moss: 1, nib: 1.009, pip: 1.007, rook: 1, vera: 0.992, zig: 0.996 }),
  vera: Object.freeze({ buzz: 1.043, callie: 1.007, hex: 1.11, mani: 0.824, moss: 1.004, nib: 1.043, pip: 1.004, rook: 1.039, soni: 1, zig: 0.954 }),
  zig: Object.freeze({ callie: 0.974, clock: 1.008, hex: 1.076, mani: 0.838, moss: 0.993, nib: 1.056, pip: 1.003, rook: 1.04, soni: 1, vera: 1.049 }),
});
