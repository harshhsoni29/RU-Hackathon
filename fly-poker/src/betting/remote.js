/** The FastAPI house behind the shared transport interface. Opt in with ?api=<url>. */

export function createRemoteHouse({
  apiBase,
  fetchImpl = (...args) => fetch(...args),
  timeoutMs = 20_000,   // callers stop waiting much sooner; slow settlements still land
  getUserId = () => null,
  setUserId = () => {},
  engineKey = "dev-engine-key",
} = {}) {
  let userId = null;
  let joining = null;

  async function request(path, { method = "GET", body, engine = false } = {}) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetchImpl(apiBase + path, {
        method,
        headers: {
          "Content-Type": "application/json",
          ...(userId ? { "X-User-Id": String(userId) } : {}),
          ...(engine ? { "X-API-Key": engineKey } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: ctrl.signal,
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        const d = data && data.detail;
        const err = new Error(typeof d === "string" ? d : `Request failed (${res.status})`);
        err.status = res.status;
        throw err;
      }
      return data;
    } catch (err) {
      if (err?.name === "AbortError") throw new Error("Betting server timed out");
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }
  const post = (path, body) => request(path, { method: "POST", body });
  const engine = (path, body) => request(path, { method: "POST", body, engine: true });

  async function join() {
    const saved = Number(getUserId());
    if (saved) {
      try {
        const u = await request("/users/" + saved);
        userId = u.id;
        return u;
      } catch (err) {
        if (err.status !== 404) throw err;   // only replace a user the server says is gone
      }
    }
    const u = await post("/users", { username: "guest-" + Math.random().toString(36).slice(2, 8) });
    userId = u.id;
    setUserId(u.id);
    return u;
  }
  const ensureUser = () => (userId ? Promise.resolve(null) : (joining ||= join().finally(() => { joining = null; })));
  const betsFor = async (roundId) => (await request(`/users/${userId}/bets`)).filter((b) => b.round_id === roundId);
  const wallet = async (path, body) => { await ensureUser(); return post(`/users/${userId}/${path}`, body); };

  return {
    kind: "remote",
    async snapshot(roundId) {
      const joined = await ensureUser();
      const [round, user] = await Promise.all([
        request(roundId == null ? "/rounds/latest" : "/rounds/" + roundId),
        joined || request("/users/" + userId),
      ]);
      return { balance: user.balance, round, bets: round ? await betsFor(round.id) : [] };
    },
    latest: () => request("/rounds/latest"),
    bets: betsFor,
    openRound: (body) => engine("/rounds", body),
    lock: (id) => engine(`/rounds/${id}/lock`),
    settle: (id, seats) => engine(`/rounds/${id}/settle`, { winner_seats: seats }),
    cancel: (id) => engine(`/rounds/${id}/cancel`),
    async placeBet({ round_id, seat, amount }) {
      await ensureUser();
      const r = await post("/bets", { round_id, seat, amount });
      return { ...r, bets: await betsFor(round_id) };
    },
    async withdraw({ round_id, seat, amount }) {
      const r = await post(`/rounds/${round_id}/withdraw`, { seat, amount });
      return { ...r, bets: await betsFor(round_id) };
    },
    rebuy: () => wallet("rebuy"),
    setBalance: (amount) => wallet("set-balance", { amount }),
    resetBankroll: (amount) => wallet("set-balance", { amount }),
    deposit: (amount) => wallet("deposit", { amount }),
  };
}
