/**
 * In-browser house. Synchronous, no network.
 * Only the bankroll, the stake in play and recent winners are saved. The crowd lives in memory.
 */
import { HOUSE, computePayouts, npcBetTime, npcPickSeat, priceField, priceOdds, roundCap } from "./house.js";
import { CONTEXT, WIN_RATE } from "./rates.js";
import { FLY_CATALOG } from "../brains/styles.js";

function fail(message, status = 400) {
  const err = new Error(message);
  err.status = status;
  throw err;
}

const isCents = (n) => Number.isSafeInteger(n) && n >= 0;
const lineupKey = (players) => [...players].sort().join("|");

function readSaved(store, fallback) {
  const fresh = { balance: fallback, nextRoundId: 1, history: [] };
  let saved;
  try { saved = JSON.parse(store?.getItem(HOUSE.STORE_KEY) || "null"); } catch { return fresh; }
  if (!saved || !isCents(saved.balance)) return fresh;
  // A hand interrupted by a reload can never finish, so its stake comes back.
  const held = isCents(saved.held) ? saved.held : 0;
  const history = (Array.isArray(saved.history) ? saved.history : [])
    .filter((h) => Array.isArray(h?.p) && Array.isArray(h?.w) && h.w.length)
    .slice(-HOUSE.ODDS_HISTORY);
  return {
    balance: saved.balance + held,
    nextRoundId: Number.isSafeInteger(saved.nextRoundId) ? saved.nextRoundId : 1,
    history,
    refunded: held,
  };
}

export function createLocalHouse({
  storage = null,
  now = () => Date.now() / 1000,
  random = Math.random,
  npcCount = HOUSE.NUM_NPCS,
  startingBalance = HOUSE.STARTING_BALANCE,
  marginBps = HOUSE.MARGIN_BPS,
} = {}) {
  const saved = readSaved(storage, startingBalance);
  let balance = saved.balance;
  let nextRoundId = saved.nextRoundId;
  let history = saved.history;
  let nextBetId = 1;
  let round = null;
  let bets = [];      // the player's bets this round
  let crowd = [];     // crowd bets this round: { npc, seat, amount }
  let plans = [];     // crowd bets still to come, latest first
  let parked = 0;     // stakes on hands set aside, still in play
  const npcs = Array.from({ length: Math.max(0, npcCount) }, (_, i) => ({
    strategy: i % 2 === 0 ? "random" : "odds",
    balance: HOUSE.NPC_BANKROLL,
  }));

  const live = () => !!round && (round.status === "open" || round.status === "locked");
  const held = () => (live() ? bets.reduce((s, b) => s + b.amount, 0) : 0);

  function save() {
    try {
      storage?.setItem(HOUSE.STORE_KEY, JSON.stringify({ v: 2, balance, held: held() + parked, nextRoundId, history }));
    } catch { /* storage full or blocked: keep playing in memory */ }
  }
  if (saved.refunded) save();

  const idOf = (name) => FLY_CATALOG.find((fly) => fly.name === name)?.id || null;

  /** Known flies are priced from measured win rates; any other lineup falls back to its own history. */
  function priceFor(players, live) {
    const ids = players.map(idOf);
    if (ids.every(Boolean)) return priceField(ids, live, WIN_RATE, CONTEXT, marginBps);
    const key = lineupKey(players);
    const wins = new Map(players.map((name) => [name, 0]));
    let hands = 0;
    for (const h of history) {
      if (lineupKey(h.p) !== key) continue;
      hands += 1;
      for (const s of h.w) {
        const name = h.p[s - 1];
        if (wins.has(name)) wins.set(name, wins.get(name) + 1 / h.w.length);
      }
    }
    return priceOdds(players.map((name) => wins.get(name)), hands, marginBps);
  }

  function planCrowd(window) {
    const t = now();
    plans = [];
    npcs.forEach((npc, i) => {
      if (npc.balance < HOUSE.MIN_BET) npc.balance = HOUSE.NPC_BANKROLL;
      if (random() > HOUSE.NPC_BET_CHANCE) return;
      const amount = Math.min(HOUSE.NPC_STAKES[Math.floor(random() * HOUSE.NPC_STAKES.length)], npc.balance);
      if (amount < HOUSE.MIN_BET) return;
      plans.push({ npc: i, seat: npcPickSeat(npc.strategy, round.odds, random), amount, due: t + npcBetTime(window, random) });
    });
    plans.sort((a, b) => b.due - a.due);
  }

  function runCrowd(everything = false) {
    if (!round || round.status !== "open") return;
    const t = now();
    while (plans.length && (everything || plans[plans.length - 1].due <= t)) {
      const { npc, seat, amount } = plans.pop();
      if (npcs[npc].balance < amount) continue;
      npcs[npc].balance -= amount;
      crowd.push({ npc, seat, amount });
    }
  }

  function view() {
    if (!round) return null;
    runCrowd();
    const active = live();
    const players = round.players.map((name, i) => ({
      seat: i + 1, name, pool: 0, npcs: 0, humans: 0, odds: round.odds[i] / 100,
    }));
    let total = 0;
    if (active) {
      for (const b of crowd) { const p = players[b.seat - 1]; p.pool += b.amount; p.npcs += 1; total += b.amount; }
      for (const b of bets) { const p = players[b.seat - 1]; p.pool += b.amount; p.humans += 1; total += b.amount; }
    }
    return {
      id: round.id, status: round.status, closes_at: round.closes_at, winner_seats: round.winner_seats,
      total_pool: total, human_bettors: active && bets.length ? 1 : 0, room: "main", players,
    };
  }

  function find(id) {
    if (!round || (id != null && id !== round.id)) fail("Round not found", 404);
    return round;
  }
  function requireOpen(id) {
    const r = find(id);
    if (r.status !== "open") fail(`Betting closed (round is ${r.status})`, 409);
    if (r.closes_at && now() >= r.closes_at) fail("Betting window has ended", 409);
    return r;
  }
  const validSeat = (s) => Number.isInteger(s) && s >= 1 && s <= round.players.length;

  function refund() {
    for (const b of bets) { balance += b.amount; b.payout = b.amount; b.status = "refunded"; }
    for (const b of crowd) npcs[b.npc].balance += b.amount;
    plans = [];
    round.status = "cancelled";
  }

  const wallet = () => ({ user_id: 1, balance });

  return {
    get balance() { return balance; },
    latest: view,
    user: () => ({ id: 1, username: "guest", balance }),
    myBets: () => bets.map((b) => ({ ...b })),

    openRound({ players, window_seconds, closes_at = null, live: canWin = null } = {}) {
      if (!players?.length) fail("Need player names", 422);
      if (live()) refund();
      const flags = Array.isArray(canWin) && canWin.length === players.length ? canWin.map(Boolean) : null;
      round = { id: nextRoundId++, status: "open", players: players.slice(), odds: priceFor(players, flags), closes_at, winner_seats: null };
      bets = [];
      crowd = [];
      planCrowd(window_seconds ?? HOUSE.NPC_WINDOW);
      save();
      return view();
    },

    placeBet({ seat, amount, round_id } = {}) {
      const r = requireOpen(round_id);
      if (!validSeat(seat)) fail("Unknown seat", 422);
      if (!Number.isInteger(amount) || amount < HOUSE.MIN_BET || amount > HOUSE.MAX_BET) fail("Stake out of range", 422);
      const staked = held();
      const cap = roundCap(balance, staked);
      if (staked + amount > cap) {
        fail(`Round cap is ${(cap / 100).toFixed(2)} (25% of your bankroll). You already have ${(staked / 100).toFixed(2)} in play.`);
      }
      if (amount > balance) fail("Insufficient funds");
      balance -= amount;
      let bet = bets.find((b) => b.seat === seat);
      if (bet) bet.amount += amount;
      else bets.push((bet = { id: nextBetId++, round_id: r.id, seat, amount, payout: 0, status: "active" }));
      save();
      return { bet_id: bet.id, balance, round: view() };
    },

    withdraw({ round_id, seat, amount } = {}) {
      requireOpen(round_id);
      const picked = bets.filter((b) => seat == null || b.seat === seat).reverse();
      const staked = picked.reduce((s, b) => s + b.amount, 0);
      if (!staked) fail("No bets to take back", 404);
      const want = amount ?? staked;
      if (!Number.isInteger(want) || want <= 0) fail("Bad amount", 422);
      if (want > staked) fail("That is more than you have on it");
      let left = want;
      for (const b of picked) {
        const take = Math.min(left, b.amount);
        b.amount -= take;
        left -= take;
      }
      bets = bets.filter((b) => b.amount > 0);
      balance += want;
      save();
      return { withdrawn: want, balance, round: view() };
    },

    lock(id) {
      const r = find(id);
      if (r.status !== "open") fail(`Round is ${r.status}`, 409);
      runCrowd(true);
      r.status = "locked";
      return view();
    },

    settle(winnerSeats, id) {
      const r = find(id);
      if (!live()) fail(`Round already ${r.status}`, 409);
      if (!winnerSeats?.length || !winnerSeats.every(validSeat)) fail(`Seats must be 1-${r.players.length}`, 422);
      const winners = [...new Set(winnerSeats)].sort((a, b) => a - b);
      const all = [...bets, ...crowd.map((b, i) => ({ id: "c" + i, ...b }))];
      const { payouts, houseTake } = computePayouts(all, winners, r.odds);
      for (const b of bets) {
        b.payout = payouts[b.id];
        b.status = winners.includes(b.seat) ? "won" : "lost";
        balance += b.payout;
      }
      crowd.forEach((b, i) => { npcs[b.npc].balance += payouts["c" + i]; });
      plans = [];
      r.status = "settled";
      r.winner_seats = winners;
      history = [...history, { p: r.players, w: winners }].slice(-HOUSE.ODDS_HISTORY);
      save();
      return { outcome: "settled", house_take: houseTake, round: view() };
    },

    /**
     * Take a locked round off the table with its bets still in play, so another round can run meanwhile.
     * Returns a ticket for restore() or drop(), or null when no hand is running.
     */
    setAside() {
      if (round?.status !== "locked") return null;
      const ticket = { round, bets, crowd, staked: held(), parked: true };
      parked += ticket.staked;
      round = null;
      bets = [];
      crowd = [];
      plans = [];
      save();
      return ticket;
    },
    /** Give up a set-aside hand: its stake is lost, unless restore() brings the hand back. */
    drop(ticket) {
      if (!ticket?.parked) return;
      ticket.parked = false;
      parked -= ticket.staked;
      save();
    },
    /** Put a set-aside hand back in play. Works once per ticket. */
    restore(ticket) {
      if (!ticket || ticket.used) return null;
      if (live()) refund();
      ticket.used = true;
      if (ticket.parked) parked -= ticket.staked;
      ticket.parked = false;
      ({ round, bets, crowd } = ticket);
      save();
      return view();
    },

    cancel(id) {
      const r = find(id);
      if (!live()) fail(`Round already ${r.status}`, 409);
      refund();
      save();
      return view();
    },

    rebuy() {
      if (balance >= HOUSE.MIN_BET) fail("You still have chips to bet", 409);
      if (held()) fail("Wait for your bets to finish first", 409);
      balance = startingBalance;
      save();
      return wallet();
    },
    setBalance(amount) {
      if (!isCents(amount)) fail("Bad amount", 422);
      balance = amount;
      save();
      return wallet();
    },
    /** Start over with exactly `cents`: bets in play are dropped. */
    resetBankroll(cents = startingBalance) {
      if (!isCents(cents)) fail("Bad amount", 422);
      bets = [];
      balance = cents;
      save();
      return wallet();
    },
    deposit(amount) {
      if (!isCents(amount) || !amount) fail("Bad amount", 422);
      balance += amount;
      save();
      return wallet();
    },
  };
}
