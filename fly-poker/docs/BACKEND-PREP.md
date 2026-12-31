# Backend prep

> The Python betting API described below has since been removed. Solo betting runs in the browser.

> Party rooms now run on `party-server.mjs` (`/party-api`). The notes below describe the tree as it stood before that server was wired in.

Groundwork for a later optimization pass. No production code was changed for this note. Numbers below come from one isolated run of `node fly-poker/scripts/bench-backend.mjs` on this machine (Node v24.1.0, 2026-12-30). Re-run the script before treating them as a new baseline: later runs on the same laptop moved by roughly 2× when the machine was busy.

## How the pieces fit today

Three different “backends” exist. Only one of them is on the default browser path.

```
Browser tab (default)
  main.js  →  table.js / brains / poker     live Hold'em, client-side
           →  ui/betting.js
                 pickTransport()            local unless ?api=<url>
                 src/betting/local.js       in-page house, localStorage bankroll
                 src/betting/session.js     open / lock / settle
  party    →  host.js in this tab or the hosting tab
                 BroadcastChannel or local bots; no game server

fly-poker/server.mjs                        static files on :5173 only
backend/main.py                             FastAPI play-money API on :8000
  db.py                                     Supabase Postgres (SQLite removed)
start.sh                                    starts both :8000 and :5173
```

**Default solo play never talks to FastAPI.** `src/betting/transport.js` stays local unless the page has `?api=<url>`. The in-browser house in `src/betting/local.js` copies the FastAPI rules (fixed odds, 100 NPCs, 25% cap, integer cents). `start.sh` still launches the API, but the tab ignores it.

**Remote play is opt-in and still client-authoritative.** With `?api=http://127.0.0.1:8000`, `src/betting/remote.js` opens, locks, and settles rounds. The tab still deals the cards and chooses the winner seats (`src/main.js` 189–197, 262–266). The engine key is the literal `dev-engine-key` (`remote.js` 9). User identity is the `X-User-Id` header (`backend/main.py` 159–161).

**Party mode has no server.** `docs/MULTIPLAYER.md` is accurate: Quick play is local bots; hosted rooms use `BroadcastChannel`; the host tab runs `runRound` at lock (`src/party/host.js` 91–107).

**`server.mjs` is not a game server.** It serves static files and rejects non-GET (`server.mjs` 47–56).

## Reproduce

```bash
node fly-poker/scripts/bench-backend.mjs
node fly-poker/scripts/bench-backend.mjs --json
node fly-poker/scripts/bench-backend.mjs --skip-api
```

The script does not read `.env`, does not open `backend/betting.db`, does not bind or stop ports 5173/8000, and does not talk to Supabase. FastAPI numbers come from a `/tmp` copy whose `config.py` / `db.py` are rewritten to a throwaway SQLite file, with Supabase env vars stripped. That isolates the Python endpoint shape. It is **not** production Postgres latency.

If no Python with FastAPI+uvicorn is found, the API section is skipped. This run used `.venv/bin/python`. The whole script finished in 2.4 s.

## Measured baselines

Poker / table, 400 solo hands, stacks reset to the default 1,000 each hand, `sharedStyles`:

| operation | avg | p50 | p99 | max |
| --- | ---: | ---: | ---: | ---: |
| `dealHand` | 0.006 ms | 0.004 | 0.038 | 0.051 |
| `step` (not hand-ending) | 0.026 ms | 0.016 | 0.106 | 5.74 |
| hand-ending `step` | 0.277 ms | 0.216 | 1.45 | 1.84 |
| whole hand (11.29 actions) | 0.635 ms | 0.495 | 2.60 | 6.30 |
| `getPublicState` | 0.006 ms | 0.002 | 0.028 | 1.51 |
| `getFlyInspection` | 0.012 ms | 0.007 | 0.077 | 0.64 |
| `hashTable` | 0.003 ms | 0.002 | 0.016 | 0.098 |
| party `runRound` (11.5 actions) | 0.583 ms | 0.493 | 2.54 | 3.79 |

Where time goes inside a hand: ordinary `step` is cheap; the hand-ending step is about 10× slower because it settles pots and runs `learnFromHand` for every live fly (`table.js` 526–564). Each ordinary `step` also runs a second frozen `decide` for the Insights compare (`table.js` 444, 463–468). `estimateEquity` itself is tiny here (preflop avg 0.0002 ms, flop avg 0.0017 ms) because it is a heuristic, not Monte Carlo (`poker/equity.js` 134–151). A live UI tick that rebuilds public state plus one inspection averaged 0.014 ms.

From 0.635 ms/hand, one core could simulate on the order of 1,500 hands/s. That throughput figure is an **estimate** from the measured average, not a separate saturation test.

Local betting, in-memory house, 100 NPCs, 250 rounds:

| operation | avg | p99 |
| --- | ---: | ---: |
| `openRound` | 0.113 ms | 0.307 |
| `placeBet` | 0.030 ms | 0.179 |
| `latest` poll | 0.0003 ms | 0.004 |
| `lock` | 0.003 ms | 0.013 |
| `settle` | 0.066 ms | 0.209 |
| full local round | 0.213 ms | 0.599 |
| session full round | 0.163 ms | 0.785 |

Party:

| operation | avg | p99 |
| --- | ---: | ---: |
| rules + `runRound` | 0.560 ms | 3.37 |
| full host match, manual clock, 4 seats | 3.07 ms | 4.90 |
| local Quick play `join` (starts the match) | 0.498 ms | 3.39 |

FastAPI on isolated local SQLite, 100 NPCs, HTTP to uvicorn on a throwaway port:

| operation | avg | p50 | p99 |
| --- | ---: | ---: | ---: |
| `POST /rounds` | 2.43 ms | 2.11 | 10.3 |
| `POST /bets` | 2.03 ms | 1.72 | 6.90 |
| `GET` poll (`/rounds/latest` and `/rounds/{id}`) | 1.24 ms | 1.01 | 3.97 |
| `POST /rounds/{id}/lock` | 4.10 ms | 3.75 | 7.35 |
| `POST /rounds/{id}/settle` | 2.54 ms | 2.40 | 4.79 |
| open+bet+2 polls+lock+settle | 13.6 ms | 12.6 | 28.8 |

Sequential `GET /rounds/latest` after the rounds were settled: avg 1.67 ms, 596 req/s. Eight concurrent `POST /bets`: avg 24.3 ms, 200 req/s. Sixteen concurrent polls: avg 14.4 ms, 946 req/s. API boot was 298 ms.

These FastAPI figures include HTTP and a new SQLite connection per request, matching `db.tx()` opening a connection every call (`db.py` 34–44). Production Supabase pooler latency was **not** measured.

## Bottlenecks and risks, ranked

1. **The shared-money path is not authoritative, and it is not the default path.** Default tabs keep bankroll and winners in the page. Remote tabs send winner seats from the client and ship the engine key in JS (`remote.js` 9, `main.js` 189–197). `X-User-Id` is trusted (`main.py` 159–161). Any later “optimize the backend” work that assumes the API already owns the hand will miss the real product path.

2. **Read endpoints write.** `GET /rounds/latest` and `GET /rounds/{id}` call `round_view`, which calls `run_npc_bets` (`main.py` 319–320, 445–457). Polling places due NPC bets. The UI polls every 1.5 s on the remote path (`ui/betting.js` 550). That turns a read fan-out into a write fan-out.

3. **NPC work is per-row and sits on open/lock/poll.** Default `NUM_NPCS` is 100 (`config.py` 72, `house.js` 12). Opening a round inserts up to 100 plans (`main.py` 242–266). Lock places every remaining NPC with a balance read, ledger write, and bet upsert each (`main.py` 269–294, 549–557). Measured lock was the slowest single FastAPI call (avg 4.10 ms on SQLite). README still says twenty NPCs (`README.md` 74) while the table in the same README says 100 (`README.md` 151).

4. **Every API call opens and closes Postgres.** `tx()` connects, commits, and closes (`db.py` 34–44). There is no pool in process, and `change_balance` does not `SELECT … FOR UPDATE` (its single guarded `UPDATE` still prevents a negative balance, but multi-step checks such as the round cap can race) (`main.py` 81–92, comment at 636). Concurrent bets already stretched on SQLite (8-way avg 24 ms). Production pooler behavior is unmeasured and likely worse.

5. **Odds pricing rescans history in Python.** `odds_for` loads the last 200 settled rounds and JSON-parses player lists (`main.py` 131–147). Fine at demo scale; it grows with settled volume and runs on every `POST /rounds`.

6. **Settle is O(bets) with a ledger write per winner.** `settle_round` updates each bet and credits each winner separately (`main.py` 572–584). With 100 NPCs that is already ~100 rows per hand. A shared room with many humans multiplies this.

7. **Remote session budgets can desync the table from the ledger.** Lock waits at most 1.5 s (`main.js` 263, `session.js` 1–4). A timed-out open is cancelled after it lands (`session.js` 140–151). The cards can be in play while the API round is still open or already cancelled.

8. **Party authority is a browser tab.** `host.js` can move to Node as written, but today a sleeping host stalls the room clock, and the deal seed is generated in that tab (`host.js` 91–107, `MULTIPLAYER.md` 127–137). Engine cost is not the blocker: a full match averaged 3.07 ms of CPU.

9. **Hand-ending learning is the poker hot spot, and it is still cheap.** 0.277 ms avg vs 0.026 ms for a normal step. Worth knowing before adding Monte Carlo equity. Not the first scaling problem for betting.

10. **Leftover SQLite file.** `backend/betting.db` is still on disk (8 MiB) and gitignored. Current `config.py` / `db.py` do not use it. Easy to mistake for the live store.

## Suggested order of work

1. Decide the product path: keep the local house as the default, or make `?api=` / a shared Main Room the real game. Optimization without that choice will tune the unused server.
2. If the API stays: stop writing on GET, move NPC placement to a single writer (lock or a ticker), and keep poll read-only.
3. Put the hand on the server: deal, step, and settle from one engine; stop accepting winner seats and the engine key from the browser.
4. Replace `X-User-Id` with a real session; add connection pooling and row locks on wallet updates.
5. Batch NPC and settlement SQL; cache or store odds inputs instead of reparsing 200 JSON blobs.
6. Only then add party/online transport. Reuse `host.js` / `engine.js`; do not start with a worker for `step`.
7. Leave poker micro-opts (skip frozen `decide` in headless party play, cheaper inspection) until the money path is honest. Measure again with this script after each change.

## Open questions

- Should default play stay local-only, with FastAPI reserved for a later shared room?
- Is the target one public Main Room (`scripts/results/prod-scale-ideas.md`) or many party codes (`docs/MULTIPLAYER.md`)?
- What Postgres latency is acceptable for lock/settle on the real Supabase pooler? This prep run could not measure that without leaving isolation.
- Should NPC count stay 100, and should README, local house, and API stay locked together?
- Is play-money rebuy (`POST /users/{id}/rebuy`) staying unlimited?
- Who is allowed to call engine routes in production, and where does that key live if the browser is no longer the engine?
- Should `backend/betting.db` be deleted so nobody benches or migrates the wrong store?
