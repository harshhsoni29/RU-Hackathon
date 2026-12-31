/**
 * Round flow over any transport. The UI never waits longer than the budget on the remote path:
 * a call that misses its deadline keeps running, and its result is applied when it lands.
 * Local calls are instant and always awaited.
 */

import { HOUSE } from "./house.js";
import { splitStake } from "./words.js";

const TIMEOUT = Symbol("timeout");

export function withDeadline(promise, ms) {
  if (!(ms >= 0) || ms === Infinity) return promise;
  let timer = 0;
  const late = new Promise((resolve) => { timer = setTimeout(() => resolve(TIMEOUT), ms); });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

export function createSession(transport, { players = [], budgetMs = 1500, now = () => Date.now(), onChange } = {}) {
  const local = transport.kind === "local";
  const state = {
    balance: 0,
    round: null,
    bets: [],
    lastBets: [],
    online: local,
    error: "",
    players: players.slice(),
    live: null,
  };
  const settleFns = [];
  const changeFns = [];
  const pending = new Set();
  const settledIds = new Set();
  let waveStart = 0;
  let chain = Promise.resolve();

  const budget = () => (local ? Infinity : budgetMs);
  const changed = () => {
    changeFns.forEach((fn) => fn(state));
    onChange?.(state);
  };

  /** Seats that can still win, so the price leaves out anyone who is out. */
  function withLive(body) {
    return state.live && state.live.length === state.players.length ? { ...body, live: state.live.slice() } : body;
  }

  /** Remote engine calls run one after another so lock never overtakes open. */
  function enqueue(fn) {
    const run = chain.then(fn, fn);
    chain = run.catch(() => {});
    pending.add(run);
    run.finally(() => pending.delete(run)).catch(() => {});
    return run;
  }

  /** Start a fresh budget for one player action (a deal is lock, then later settle). */
  function beginWave() { waveStart = now(); }
  function waveLeft() {
    if (local) return Infinity;
    if (!waveStart) return budgetMs;
    return Math.max(0, budgetMs - (now() - waveStart));
  }

  function apply(snap) {
    if (!snap) return;
    state.balance = snap.balance;
    state.round = snap.round;
    state.bets = snap.bets || [];
    state.online = true;
    state.error = "";
    noteSettled(state.round);
    changed();
  }

  function noteSettled(round) {
    if (!round || round.status !== "settled" || settledIds.has(round.id)) return;
    settledIds.add(round.id);
    const mine = state.bets.filter((b) => b.round_id == null || b.round_id === round.id);
    const staked = mine.reduce((s, b) => s + b.amount, 0);
    const returned = mine.reduce((s, b) => s + (b.payout || 0), 0);
    state.lastBets = mine.map((b) => ({ seat: b.seat, amount: b.amount }));
    const event = { staked, returned, balance: state.balance, round };
    settleFns.slice().forEach((fn) => fn(event));
  }

  async function refresh(roundId) {
    try {
      apply(await transport.snapshot(roundId));
    } catch (err) {
      state.online = local;
      state.error = err.message;
      changed();
    }
    return state;
  }

  /** Run an engine step; resolves when it lands or when `ms` runs out, whichever is first. */
  async function step(fn, ms, after) {
    const run = enqueue(async () => {
      const out = await fn();
      if (after) await after(out);
      return out;
    });
    const got = await withDeadline(run.then(() => true, (err) => { state.error = err.message; return false; }), ms);
    if (got === TIMEOUT) {
      run.then(() => refresh(state.round?.id)).catch(() => {});
      return false;
    }
    return got;
  }

  const stale = (r) => r && (
    r.status === "locked"
    || (r.status === "open" && r.closes_at && Date.now() / 1000 >= r.closes_at)
    || (r.status === "open" && (r.players || []).map((p) => p.name).join("|") !== state.players.join("|"))
  );

  async function openRound(seconds) {
    const r = await transport.latest();
    if (r && (r.status === "open" || r.status === "locked")) await transport.cancel(r.id);
    const opened = await transport.openRound(withLive({ players: state.players, window_seconds: seconds }));
    await refresh(opened?.id);
    return opened;
  }

  const session = {
    state,
    get budgetMs() { return budgetMs; },
    set budgetMs(v) { budgetMs = v; },
    beginWave,
    refresh,
    onSettle(fn) {
      settleFns.push(fn);
      return () => { const i = settleFns.indexOf(fn); if (i >= 0) settleFns.splice(i, 1); };
    },
    onChange: (fn) => changeFns.push(fn),
    setPlayers(names) { state.players = names.slice(); state.live = null; },
    setLive(flags) { state.live = Array.isArray(flags) ? flags.map(Boolean) : null; },
    forget() { state.lastBets = []; },

    /** Open a fresh round. Resolves false when the deadline passed first. */
    async open(seconds = HOUSE.NPC_WINDOW, ms = budget()) {
      const run = enqueue(() => openRound(seconds));
      const got = await withDeadline(run.then(() => true, (err) => { state.error = err.message; return false; }), ms);
      if (got === TIMEOUT) {
        // Whatever this open creates is already unwanted: cancel it once it lands.
        const cleanup = run.then(async (opened) => {
          const latest = await transport.latest();
          if (opened && latest && latest.id === opened.id && latest.status === "open") {
            await enqueue(() => transport.cancel(opened.id));
          }
          await refresh();
        }).catch(() => {});
        pending.add(cleanup);
        cleanup.finally(() => pending.delete(cleanup));
        return false;
      }
      return got;
    },

    /** Make sure a round for this lineup is open. */
    async ensureOpen(ms = budget()) {
      return step(async () => {
        const r = await transport.latest();
        if (r && r.status === "open" && !stale(r)) { await refresh(r.id); return r; }
        return openRound(HOUSE.NPC_WINDOW);
      }, ms);
    },

    async lock(ms = waveLeft()) {
      const id = state.round?.id;
      if (!id || state.round.status !== "open") return true;
      return step(() => transport.lock(id), ms, () => refresh(id));
    },

    async settle(seats, ms = waveLeft()) {
      const id = state.round?.id;
      if (!id) return true;
      return step(async () => {
        const r = await transport.snapshot(id);
        if (r.round?.status === "open") await transport.lock(id);
        if (seats.length) await transport.settle(id, seats);
        else await transport.cancel(id);
      }, ms, () => refresh(id));
    },

    async cancel(ms = budget()) {
      const id = state.round?.id;
      if (!id) return true;
      return step(async () => {
        const r = await transport.latest();
        if (r && (r.status === "open" || r.status === "locked")) await transport.cancel(r.id);
      }, ms, () => refresh());
    },

    /** Set the running hand's bets aside, still in play. Resolves a ticket, or null when no hand is running. */
    async setAside() {
      const ticket = await enqueue(() => transport.setAside());
      await refresh();
      return ticket;
    },
    drop: (ticket) => enqueue(() => transport.drop(ticket)),
    async restore(ticket) {
      const round = await enqueue(() => transport.restore(ticket));
      await refresh();
      return round;
    },

    async placeBet(seat, amount) {
      const out = await transport.placeBet({ round_id: state.round.id, seat, amount });
      state.balance = out.balance;
      state.round = out.round;
      state.bets = out.bets || state.bets;
      changed();
      return out;
    },

    async withdraw(seat, amount) {
      const out = await transport.withdraw({ round_id: state.round.id, seat, amount });
      state.balance = out.balance;
      state.round = out.round;
      state.bets = out.bets || state.bets;
      changed();
      return out;
    },

    /** Repeat the last round's bets. Resolves the cents placed. */
    async rebet(ms = budget()) {
      if (!state.lastBets.length) return 0;
      let placed = 0;
      const run = (async () => {
        for (const b of state.lastBets) {
          for (const part of splitStake(b.amount)) {
            if (part > state.balance) return;
            try {
              await session.placeBet(b.seat, part);
              placed += part;
            } catch { return; }
          }
        }
      })();
      pending.add(run);
      run.finally(() => pending.delete(run));
      await withDeadline(run, ms);
      return placed;
    },

    async rebuy() {
      const out = await transport.rebuy();
      state.balance = out.balance;
      changed();
      return out;
    },
    async setBalance(cents) {
      const out = await transport.setBalance(cents);
      state.balance = out.balance;
      changed();
      return out;
    },
    async resetBankroll(cents = HOUSE.STARTING_BALANCE) {
      const out = await transport.resetBankroll(cents);
      state.balance = out.balance;
      state.bets = [];
      changed();
      return out;
    },
    async deposit(cents) {
      const out = await transport.deposit(cents);
      state.balance = out.balance;
      changed();
      return out;
    },

    /** Wait for every call still in flight. */
    async idle() {
      while (pending.size) await Promise.allSettled([...pending]);
    },
  };
  return session;
}

/** Runs `fn` on an interval, never overlapping, and never while the tab is hidden. */
export function createPoller(fn, ms, { hidden, paused } = {}) {
  const skip = paused || hidden || (() => typeof document !== "undefined" && document.hidden);
  let timer = 0;
  let running = false;
  let again = false;
  let stopped = true;

  async function run() {
    if (running) { again = true; return; }
    if (skip()) return;
    running = true;
    try { await fn(); } catch { /* reported by the session */ }
    running = false;
    if (again && !stopped) { again = false; run(); }
  }

  return {
    start() {
      if (!stopped) return;
      stopped = false;
      run();
      timer = setInterval(run, ms);
    },
    stop() {
      stopped = true;
      clearInterval(timer);
    },
    now: run,
  };
}
