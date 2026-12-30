/** Per-visit wallet for the public table. Nothing is kept after the tab closes. */
import { HOUSE, computePayouts, roundCap } from '../betting/house.js';

const KEY = 'fly-table-visit';
const CACHE_MS = 1800;

function load() {
  try { return JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch { return null; }
}
function save(value) {
  try { sessionStorage.setItem(KEY, JSON.stringify(value)); } catch { /* private mode */ }
}

export function createVisitHouse({ fetchImpl = (...args) => fetch(...args), fast = false } = {}) {
  const saved = load() || {};
  let balance = Number.isSafeInteger(saved.balance) ? saved.balance : HOUSE.STARTING_BALANCE;
  let token = saved.token || Math.random().toString(36).slice(2) + Date.now().toString(36);
  let bets = Array.isArray(saved.bets) ? saved.bets : [];
  let nextBet = saved.nextBet || 1;
  let betRound = Number.isSafeInteger(saved.betRound) ? saved.betRound : 0;
  let done = saved.done || null;   // the last paid-out round, kept so the result can be shown
  let snap = null;
  let pulledAt = 0;
  let inflight = null;
  const q = fast ? '?fast=1' : '';

  const persist = () => save({ balance, token, bets, nextBet, betRound, done });
  persist();

  async function fetchNow() {
    const res = await fetchImpl(`/table-api/now${q}`, { signal: AbortSignal.timeout(4000) });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || 'The table is unavailable');
    snap = body;
    pulledAt = Date.now();
    catchUp();
    return body;
  }

  async function pull({ fresh = false } = {}) {
    if (!fresh && snap && Date.now() - pulledAt < CACHE_MS) return snap;
    inflight ||= fetchNow().finally(() => { inflight = null; });
    return inflight;
  }

  function winnersFor(roundId) {
    if (snap?.round === roundId && snap.winnerSeats) return snap.winnerSeats;
    if (snap?.prev?.round === roundId) return snap.prev.winnerSeats;
    return null;
  }

  function roundView(id) {
    if (!snap) return null;
    const players = snap.odds.map((row, i) => ({
      seat: i + 1, name: row.name, odds: row.odds, humans: snap.crowd?.[i + 1] || 0, npcs: 0, pool: 0, shared: true,
    }));
    if (done && done.round === id && (id !== snap.round || snap.phase !== 'betting')) {
      return { id, status: done.status, winner_seats: done.seats, players };
    }
    const status = snap.phase === 'betting' ? 'open' : 'locked';
    return { id: snap.round, status, winner_seats: null, players };
  }

  function viewBets(id) {
    if (done && done.round === id && id !== betRound) return done.bets.map((b) => ({ ...b, round_id: id }));
    return bets.map((b) => ({ ...b, round_id: betRound || snap?.round }));
  }

  function applyPayout(seats) {
    const odds = (snap?.odds || []).map((row) => Math.round(row.odds * 100));
    const { payouts } = computePayouts(bets, seats, odds);
    for (const b of bets) {
      b.payout = payouts[b.id] || 0;
      b.status = seats.includes(b.seat) ? 'won' : 'lost';
      balance += b.payout;
    }
    done = { round: betRound, status: 'settled', seats, bets };
    bets = [];
    betRound = 0;
    persist();
  }

  /** Pay out a bet whose round ended while this tab was away. */
  function catchUp() {
    if (!bets.length || !betRound || betRound === snap.round) return;
    const seats = winnersFor(betRound);
    if (seats) { applyPayout(seats); return; }
    for (const b of bets) { balance += b.amount; b.payout = b.amount; b.status = 'refunded'; }
    done = { round: betRound, status: 'cancelled', seats: [], bets };
    bets = [];
    betRound = 0;
    persist();
  }

  return {
    kind: 'local',
    token: () => token,
    snap: () => snap,
    pendingRound: () => betRound,
    pull,
    async snapshot(id) {
      await pull();
      const round = roundView(id);
      return { balance, round, bets: viewBets(round.id) };
    },
    latest: async () => { await pull(); return roundView(); },
    async openRound() { await pull(); return roundView(); },
    async lock(id) { await pull(); return roundView(id); },
    async cancel() { return roundView(); },
    /** The hand has finished on screen, so pay out now. */
    async settle(id, seats) {
      if (bets.length && betRound === id && seats?.length) applyPayout(seats);
      return { round: roundView(id) };
    },
    async placeBet({ seat, amount }) {
      if (!snap || snap.phase !== 'betting') throw new Error('Betting is closed');
      if (!Number.isInteger(amount) || amount < HOUSE.MIN_BET) throw new Error('That stake is not valid');
      const staked = bets.reduce((s, b) => s + b.amount, 0);
      if (amount > balance) throw new Error('Not enough chips');
      if (staked + amount > roundCap(balance, staked)) throw new Error('That is over the limit for this hand');
      balance -= amount;
      betRound = snap.round;
      const existing = bets.find((b) => b.seat === seat);
      if (existing) existing.amount += amount;
      else bets.push({ id: nextBet++, seat, amount, status: 'active', payout: 0 });
      persist();
      const seats = [...new Set(bets.map((b) => b.seat))];
      const round = snap.round;
      // The crowd count is best-effort; the visit wallet stands either way.
      Promise.resolve().then(() => fetchImpl(`/table-api/bet${q}`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ round, seats, token }),
      })).then((res) => (res.ok ? res.json() : null)).then((body) => {
        if (body?.crowd && snap?.round === round) snap = { ...snap, crowd: body.crowd };
      }).catch(() => {});
      return { balance, round: roundView(), bets: viewBets(snap.round) };
    },
    async withdraw({ seat, amount }) {
      if (!snap || snap.phase !== 'betting' || betRound !== snap.round) throw new Error('Betting is closed');
      const mine = bets.filter((b) => seat == null || b.seat === seat);
      let left = amount == null ? mine.reduce((s, b) => s + b.amount, 0) : amount;
      for (const b of [...mine].reverse()) {
        const take = Math.min(left, b.amount);
        b.amount -= take;
        balance += take;
        left -= take;
      }
      bets = bets.filter((b) => b.amount > 0);
      if (!bets.length) betRound = 0;
      persist();
      return { withdrawn: (amount || 0) - left, balance, round: roundView(), bets: viewBets(snap?.round) };
    },
    async rebuy() {
      if (balance >= HOUSE.MIN_BET) throw new Error('You still have chips to bet');
      balance = HOUSE.STARTING_BALANCE;
      persist();
      return { balance };
    },
    async setBalance(amount) { balance = amount; persist(); return { balance }; },
    async resetBankroll(amount = HOUSE.STARTING_BALANCE) {
      balance = amount; bets = []; betRound = 0; done = null; persist(); return { balance };
    },
    async deposit() { return { balance }; },
    clearRound() { bets = []; betRound = 0; persist(); },
  };
}
