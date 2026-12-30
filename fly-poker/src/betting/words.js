/** Player-facing words for the betting UI. Pure, so they can be unit tested. */

import { HOUSE, payoutFor } from "./house.js";

const MINUS = "\u2212";

/** $1,000 · $28.55 · −$5 */
export function money(cents) {
  const sign = cents < 0 ? MINUS : "";
  const abs = Math.abs(cents);
  const dollars = Math.floor(abs / 100).toLocaleString("en-US");
  const rest = abs % 100;
  return sign + "$" + dollars + (rest ? "." + String(rest).padStart(2, "0") : "");
}

export const signed = (cents) => (cents > 0 ? "+" : "") + money(cents);

const namesOf = (round) => (round?.winner_seats || [])
  .map((s) => round.players?.[s - 1]?.name)
  .filter(Boolean);

/** One clear result: a title, the net amount, and who took the pot. */
export function describeResult({ staked, returned, round }) {
  const names = namesOf(round);
  const who = names.join(" & ");
  const split = names.length > 1;
  if (round?.status === "cancelled") {
    return { kind: "refund", title: "Called off", amount: money(staked), line: "Your stake is back.", who, split };
  }
  const net = returned - staked;
  const tail = split ? who + " split the pot." : names.length ? names[0] + " took the pot." : "";
  const paid = returned > 0 ? " " + money(returned) + " paid out." : "";
  if (net > 0) return { kind: "win", title: "You won", amount: signed(net), line: tail + paid, who, split };
  if (net === 0) return { kind: "even", title: "Broke even", amount: money(0), line: tail + paid, who, split };
  return { kind: "loss", title: returned > 0 ? "Down on the hand" : "Not this time", amount: signed(net), line: tail + paid, who, split };
}

/** Multiplier form, e.g. 5.71×. The times sign is U+00D7 so Source Sans 3 can draw it. */
export function oddsText(odds) {
  return odds ? Number(odds).toFixed(2) + "\u00d7" : "–";
}

/** Labelled payout for a bet card, e.g. "Pays $28.55". */
export function paysText(cents) {
  return "Pays " + money(cents);
}

export function payoutOf(stake, odds, winners = 1) {
  if (!odds || !stake) return 0;
  return payoutFor(stake, Math.round(odds * 100), winners);
}

/** What the slip says: total staked, the best single payout, how many flies are backed. */
export function slipSummary(bets, round) {
  const live = (bets || []).filter((b) => b.status === "active" || b.status == null);
  let staked = 0;
  let best = 0;
  for (const b of live) {
    staked += b.amount;
    const odds = round?.players?.[b.seat - 1]?.odds;
    if (odds) best = Math.max(best, payoutFor(b.amount, Math.round(odds * 100), 1));
  }
  const name = live.length === 1 ? (round?.players?.[live[0].seat - 1]?.name || "") : "";
  return { staked, best, count: live.length, name };
}

/** Keep the chosen chip while it fits the room left; otherwise the largest chip that does. */
export function fitChip(chips, current, room) {
  if (current <= room) return current;
  const fits = chips.filter((c) => c <= room);
  return fits.length ? Math.max(...fits) : current;
}

/** A typed or scaled stake in whole dollars, held between the minimum and the room left. */
export function fitStake(cents, room, min = HOUSE.MIN_BET) {
  const top = Math.floor(room / 100) * 100;
  if (top < min) return min;
  return Math.max(min, Math.min(top, Math.round(cents / 100) * 100));
}

/** Split a stake into clicks the house accepts (at most MAX_BET each). */
export function splitStake(amount, max = HOUSE.MAX_BET, min = HOUSE.MIN_BET) {
  const parts = [];
  let left = amount;
  while (left >= min) {
    const take = Math.min(left, max);
    if (left - take > 0 && left - take < min) {
      parts.push(take - min, min);
      break;
    }
    parts.push(take);
    left -= take;
  }
  return parts;
}
