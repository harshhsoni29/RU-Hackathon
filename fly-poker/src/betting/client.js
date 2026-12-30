/**
 * Transport interface shared by the local house and the remote API. Every method returns a promise.
 *   kind: 'local' | 'remote'
 *   snapshot(roundId?)            -> { balance, round, bets }   (latest round when omitted)
 *   latest()                      -> round | null
 *   openRound({ players, window_seconds }) -> round
 *   lock(id) / cancel(id)         -> round
 *   settle(id, seats)             -> { round }
 *   placeBet({ round_id, seat, amount })   -> { balance, round, bets }
 *   withdraw({ round_id, seat?, amount? }) -> { withdrawn, balance, round, bets }
 *   rebuy() / setBalance(c) / resetBankroll(c) / deposit(c) -> { balance }
 */
import { createLocalHouse } from "./local.js";
import { createRemoteHouse } from "./remote.js";
import { pickTransport } from "./transport.js";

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

export function createBettingClient({ search = "", storage = browserStorage() } = {}) {
  const picked = pickTransport(search);
  if (picked.kind === "remote") {
    let fallback = null;
    return createRemoteHouse({
      apiBase: picked.apiBase,
      getUserId: () => { try { return storage?.getItem("flypoker.userId") || fallback; } catch { return fallback; } },
      setUserId: (id) => { fallback = id; try { storage?.setItem("flypoker.userId", String(id)); } catch { /* memory only */ } },
    });
  }
  return localTransport(createLocalHouse({ storage }));
}
