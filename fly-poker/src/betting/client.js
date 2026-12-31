/**
 * Transport interface shared by the solo house and the public table wallet. Every method returns a promise.
 *   kind: 'local'
 *   snapshot(roundId?)            -> { balance, round, bets }   (latest round when omitted)
 *   latest()                      -> round | null
 *   openRound({ players, window_seconds }) -> round
 *   lock(id) / cancel(id)         -> round
 *   settle(id, seats)             -> { round }
 *   setAside() / restore(ticket) / drop(ticket) -> solo only: ticket | null / round / nothing
 *   placeBet({ round_id, seat, amount })   -> { balance, round, bets }
 *   withdraw({ round_id, seat?, amount? }) -> { withdrawn, balance, round, bets }
 *   rebuy() / setBalance(c) / resetBankroll(c) / deposit(c) -> { balance }
 */
import { createLocalHouse } from "./local.js";

export function localTransport(house) {
  const withBets = (r) => ({ ...r, bets: house.myBets() });
  return {
    kind: "local",
    snapshot: async () => ({ balance: house.balance, round: house.latest(), bets: house.myBets() }),
    latest: async () => house.latest(),
    openRound: async (body) => house.openRound(body),
    lock: async (id) => house.lock(id),
    settle: async (id, seats) => house.settle(seats, id),
    cancel: async (id) => house.cancel(id),
    setAside: async () => house.setAside(),
    drop: async (ticket) => house.drop(ticket),
    restore: async (ticket) => house.restore(ticket),
    placeBet: async (body) => withBets(house.placeBet(body)),
    withdraw: async (body) => withBets(house.withdraw(body)),
    rebuy: async () => house.rebuy(),
    setBalance: async (c) => house.setBalance(c),
    resetBankroll: async (c) => house.resetBankroll(c),
    deposit: async (c) => house.deposit(c),
  };
}

function browserStorage() {
  try { return globalThis.localStorage || null; } catch { return null; }
}

export function createBettingClient({ storage = browserStorage() } = {}) {
  return localTransport(createLocalHouse({ storage }));
}
