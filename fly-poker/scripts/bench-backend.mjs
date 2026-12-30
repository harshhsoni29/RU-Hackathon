#!/usr/bin/env node
/**
 * Isolated backend / engine baselines for a later optimization pass.
 *
 *   node fly-poker/scripts/bench-backend.mjs
 *   node fly-poker/scripts/bench-backend.mjs --json
 *   node fly-poker/scripts/bench-backend.mjs --skip-api
 *
 * Measures poker simulation, local betting, party engine, and (if a Python
 * with FastAPI exists) FastAPI latency against a throwaway SQLite DB in /tmp.
 * Never reads .env files, never opens backend/betting.db, never talks to
 * Supabase, and never binds or stops ports 5173 / 8000.
 */
import { spawn, spawnSync } from "node:child_process";
import {
  copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { performance } from "node:perf_hooks";

const HERE = dirname(fileURLToPath(import.meta.url));
const FLY = resolve(HERE, "..");
const REPO = resolve(FLY, "..");
const BACKEND = join(REPO, "backend");
const NAMES = ["Vera", "Buzz", "Nib", "Callie", "Mani", "Soni"];
const ENGINE_KEY = "dev-engine-key";
const FORBIDDEN_PORTS = new Set([5173, 8000]);

const args = new Set(process.argv.slice(2));
const WANT_JSON = args.has("--json");
const SKIP_API = args.has("--skip-api");

const pct = (xs, p) => {
  if (!xs.length) return null;
  const s = xs.slice().sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * p))];
};
const avg = (xs) => (xs.length ? xs.reduce((s, v) => s + v, 0) / xs.length : null);
const sum = (xs) => xs.reduce((s, v) => s + v, 0);
const f = (n, d = 3) => (n == null || !Number.isFinite(n) ? "n/a" : n.toFixed(d));
const time = (fn) => {
  const t = performance.now();
  const out = fn();
  return [performance.now() - t, out];
};
const stats = (xs) => ({
  n: xs.length,
  avg: avg(xs),
  p50: pct(xs, 0.5),
  p99: pct(xs, 0.99),
  max: xs.length ? Math.max(...xs) : null,
});

function log(line) {
  if (!WANT_JSON) console.log(line);
}

async function importFly(rel) {
  return import(pathToFileURL(join(FLY, rel)).href);
}

function findPython() {
  const candidates = [
    join(REPO, ".venv", "bin", "python"),
    join(REPO, "backend", ".venv", "bin", "python"),
    join(REPO, ".venv", "Scripts", "python.exe"),
    "python3",
    "python",
  ];
  for (const py of candidates) {
    if (py.includes("/") || py.includes("\\")) {
      if (!existsSync(py)) continue;
    }
    const probe = spawnSync(py, ["-c", "import fastapi, uvicorn, pydantic"], {
      encoding: "utf8",
      timeout: 8000,
    });
    if (probe.status === 0) return py;
  }
  return null;
}

function freePort() {
  return new Promise((resolvePort, reject) => {
    const tryListen = (port) => {
      if (FORBIDDEN_PORTS.has(port)) return tryListen(port + 1);
      const srv = createServer();
      srv.once("error", () => tryListen(port + 1));
      srv.listen(port, "127.0.0.1", () => {
        const got = srv.address().port;
        srv.close(() => resolvePort(got));
      });
    };
    tryListen(18080);
    setTimeout(() => reject(new Error("no free bench port")), 4000);
  });
}

function isolatedEnv(extra = {}) {
  const env = { ...process.env, ...extra };
  for (const key of Object.keys(env)) {
    if (/SUPABASE|DATABASE_URL|NEXT_PUBLIC_|VITE_SUPABASE|ENGINE_API_KEY/i.test(key)) {
      delete env[key];
    }
  }
  env.ENGINE_API_KEY = ENGINE_KEY;
  env.DEV_MODE = "1";
  env.NUM_NPCS = extra.NUM_NPCS ?? "100";
  return env;
}

const SQLITE_CONFIG = `"""Isolated bench config. Does not load .env. Does not talk to Supabase."""
from __future__ import annotations
import os

SUPABASE_URL = None
SUPABASE_PUBLISHABLE_KEY = None
SUPABASE_SECRET_KEY = None
SUPABASE_JWKS_URL = None
DATABASE_URL = None
ENGINE_API_KEY = os.getenv("ENGINE_API_KEY", "dev-engine-key")
MARGIN_BPS = int(os.getenv("MARGIN_BPS", "500"))
NUM_PLAYERS = int(os.getenv("NUM_PLAYERS", "6"))
STARTING_BALANCE = int(os.getenv("STARTING_BALANCE", "100000"))
NUM_NPCS = int(os.getenv("NUM_NPCS", "100"))
NPC_BANKROLL = int(os.getenv("NPC_BANKROLL", "100000"))
NPC_WINDOW = float(os.getenv("NPC_WINDOW", "10"))
DEV_MODE = os.getenv("DEV_MODE", "1") == "1"
CORS_ORIGINS = ["http://127.0.0.1"]

def missing_required():
    return []

def require_runtime_config():
    return None

def server_key():
    return None
`;

const SQLITE_DB = `"""Throwaway SQLite stand-in for db.py. Used only by the isolated bench copy."""
from __future__ import annotations
import os, sqlite3
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Iterator, Optional

DB_PATH = os.environ["BENCH_SQLITE_PATH"]
_MIGRATIONS = Path(__file__).resolve().parent / "migrations"

def _adapt(sql: str) -> str:
    return sql.replace("%s", "?")

class _Cur:
    def __init__(self, cur):
        self._cur = cur
        self.rowcount = cur.rowcount
    def fetchone(self):
        row = self._cur.fetchone()
        return dict(row) if row is not None else None
    def fetchall(self):
        return [dict(r) for r in self._cur.fetchall()]

class _Conn:
    def __init__(self, path: str):
        self._c = sqlite3.connect(path, timeout=30)
        self._c.row_factory = sqlite3.Row
        self._c.execute("PRAGMA foreign_keys=ON")
        self._c.execute("PRAGMA journal_mode=WAL")
        self._c.execute("PRAGMA busy_timeout=5000")
    def execute(self, sql, params=None):
        return _Cur(self._c.execute(_adapt(sql), params or ()))
    def commit(self):
        self._c.commit()
    def rollback(self):
        self._c.rollback()
    def close(self):
        self._c.close()
    def __enter__(self):
        return self
    def __exit__(self, exc_type, exc, tb):
        if exc_type:
            self.rollback()
        else:
            self.commit()
        self.close()

def connect():
    return _Conn(DB_PATH)

@contextmanager
def tx() -> Iterator[_Conn]:
    conn = connect()
    try:
        yield conn
        conn.commit()
    except BaseException:
        conn.rollback()
        raise
    finally:
        conn.close()

def execute(conn, sql: str, params: Optional[tuple] = None):
    return conn.execute(sql, params or ())

def fetchone(conn, sql: str, params: Optional[tuple] = None) -> Any:
    return conn.execute(sql, params or ()).fetchone()

def fetchall(conn, sql: str, params: Optional[tuple] = None) -> list:
    return list(conn.execute(sql, params or ()).fetchall())

def insert_id(conn, sql: str, params: tuple) -> int:
    if "returning" not in sql.lower():
        sql = sql.rstrip().rstrip(";") + " RETURNING id"
    row = conn.execute(sql, params).fetchone()
    if not row:
        raise RuntimeError("INSERT did not return id")
    return int(row["id"])

def _sql_statements(script: str) -> list[str]:
    lines = []
    for line in script.splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("--"):
            continue
        code, _, _ = line.partition("--")
        if code.strip():
            lines.append(code)
    text = "\\n".join(lines)
    return [part.strip() for part in text.split(";") if part.strip()]

def init_db() -> None:
    sql_files = sorted(_MIGRATIONS.glob("*.sql"))
    if not sql_files:
        raise RuntimeError(f"No migrations found in {_MIGRATIONS}")
    with connect() as conn:
        for path in sql_files:
            for stmt in _sql_statements(path.read_text(encoding="utf-8")):
                conn.execute(stmt)
        conn.commit()

def ping() -> dict:
    with connect() as conn:
        row = conn.execute("SELECT 1 AS ok").fetchone()
        return {"ok": bool(row and row["ok"] == 1), "database": "sqlite-bench", "core_tables": 4}
`;

const SQLITE_MIGRATION = `-- Isolated SQLite schema for bench-backend.mjs. Not applied to any real database.
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    balance INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0),
    npc TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS rounds (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    status TEXT NOT NULL DEFAULT 'open'
        CHECK (status IN ('open', 'locked', 'settled', 'cancelled')),
    players TEXT NOT NULL,
    rake_bps INTEGER NOT NULL,
    odds TEXT,
    closes_at REAL,
    winner_seats TEXT,
    house_take INTEGER NOT NULL DEFAULT 0,
    created_at REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS npc_plans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    round_id INTEGER NOT NULL REFERENCES rounds(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id),
    seat INTEGER NOT NULL CHECK (seat >= 1),
    amount INTEGER NOT NULL CHECK (amount > 0),
    due REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_npc_plans_round_due ON npc_plans(round_id, due);
CREATE TABLE IF NOT EXISTS bets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    round_id INTEGER NOT NULL REFERENCES rounds(id),
    user_id INTEGER NOT NULL REFERENCES users(id),
    seat INTEGER NOT NULL CHECK (seat >= 1),
    amount INTEGER NOT NULL CHECK (amount > 0),
    payout INTEGER,
    status TEXT NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'won', 'lost', 'refunded')),
    created_at REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_bets_round ON bets(round_id);
CREATE INDEX IF NOT EXISTS idx_bets_user ON bets(user_id);
CREATE INDEX IF NOT EXISTS idx_bets_round_user_seat ON bets(round_id, user_id, seat);
CREATE TABLE IF NOT EXISTS ledger (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    delta INTEGER NOT NULL,
    kind TEXT NOT NULL,
    ref TEXT,
    created_at REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ledger_user ON ledger(user_id);
`;

function prepareIsolatedBackend(tmpRoot) {
  const dest = join(tmpRoot, "backend");
  mkdirSync(join(dest, "migrations"), { recursive: true });
  const mainSrc = readFileSync(join(BACKEND, "main.py"), "utf8");
  const patched = mainSrc.replace(
    "from psycopg.errors import UniqueViolation",
    "from sqlite3 import IntegrityError as UniqueViolation",
  );
  if (patched === mainSrc) throw new Error("could not patch UniqueViolation import for SQLite bench");
  writeFileSync(join(dest, "main.py"), patched);
  writeFileSync(join(dest, "config.py"), SQLITE_CONFIG);
  writeFileSync(join(dest, "db.py"), SQLITE_DB);
  writeFileSync(join(dest, "migrations", "001_sqlite.sql"), SQLITE_MIGRATION);
  copyFileSync(join(BACKEND, "supabase_client.py"), join(dest, "supabase_client.py"));
  if (existsSync(join(dest, ".env"))) throw new Error("isolated copy must not contain .env");
  const sqlitePath = join(tmpRoot, "bench.sqlite");
  if (resolve(sqlitePath) === resolve(join(BACKEND, "betting.db"))) {
    throw new Error("refusing to use backend/betting.db");
  }
  return { dest, sqlitePath };
}

async function waitForHttp(url, ms = 8000) {
  const start = Date.now();
  let last = "";
  while (Date.now() - start < ms) {
    try {
      const res = await fetch(url);
      if (res.ok || res.status === 404) return;
      last = String(res.status);
    } catch (err) {
      last = err.message;
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`API did not start: ${last}`);
}

async function httpJson(base, path, { method = "GET", body, headers = {} } = {}) {
  const t = performance.now();
  const res = await fetch(base + path, {
    method,
    headers: { "Content-Type": "application/json", ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  const ms = performance.now() - t;
  if (!res.ok) {
    const detail = data && data.detail;
    throw new Error(`${method} ${path} -> ${res.status} ${typeof detail === "string" ? detail : ""}`.trim());
  }
  return { ms, data };
}

function createManualClock() {
  let t = 0;
  let nextId = 1;
  const timers = new Map();
  return {
    now: () => t,
    after(ms, fn) {
      const id = nextId++;
      timers.set(id, { at: t + Math.max(0, ms), fn });
      return id;
    },
    cancel(id) { timers.delete(id); },
    clear() { timers.clear(); },
    pause() {},
    resume() {},
    drain(limit = 20000) {
      let n = 0;
      while (timers.size) {
        if (++n > limit) throw new Error("manual clock drain limit");
        let pick = null;
        let soon = Infinity;
        for (const [id, timer] of timers) {
          if (timer.at < soon) { soon = timer.at; pick = id; }
        }
        t = Math.max(t, soon);
        const timer = timers.get(pick);
        timers.delete(pick);
        timer.fn();
      }
    },
  };
}

async function benchPoker() {
  const {
    createTable, dealHand, step, getPublicState, getFlyInspection, hashTable, sharedStyles, FLIES,
  } = await importFly("src/contract.js");
  const { estimateEquity } = await importFly("src/poker/equity.js");
  const { evaluate } = await importFly("src/poker/evaluator.js");
  const { lineupFor, fliesFor, roundTable, runRound, mixSeed } = await importFly("src/party/engine.js");

  const flies = FLIES;
  for (let i = 0; i < 40; i++) {
    const table = createTable({ seed: 1000 + i, flies, styles: sharedStyles(flies) });
    dealHand(table);
    while (table.phase === "betting") step(table);
  }

  const dealMs = [];
  const stepMs = [];
  const endMs = [];
  const handMs = [];
  const publicMs = [];
  const inspectMs = [];
  const hashMs = [];
  const tickMs = [];
  let actions = 0;
  let hands = 0;
  const HANDS = 400;
  const table = createTable({ seed: 42, flies, styles: sharedStyles(flies) });
  for (let h = 0; h < HANDS; h++) {
    const [d] = time(() => dealHand(table));
    dealMs.push(d);
    const tHand = performance.now();
    while (table.phase === "betting") {
      const actorId = table.flies[table.hand.actor].id;
      const t0 = performance.now();
      const action = step(table);
      const stepCost = performance.now() - t0;
      (action?.handEnded ? endMs : stepMs).push(stepCost);
      actions += 1;
      if (h < 80) {
        publicMs.push(time(() => getPublicState(table))[0]);
        inspectMs.push(time(() => getFlyInspection(table, actorId))[0]);
        hashMs.push(time(() => hashTable(table))[0]);
        tickMs.push(time(() => {
          getPublicState(table);
          getFlyInspection(table, actorId);
        })[0]);
      }
    }
    handMs.push(performance.now() - tHand + d);
    hands += 1;
    // Keep a full six-max table: the live game starts at 1,000 and later hands
    // otherwise shrink as seats bust, which understates per-hand cost.
    table.flies.forEach((fly) => { fly.stack = table.startingStack; });
  }

  const partyHands = [];
  let partyActions = 0;
  for (let i = 0; i < 300; i++) {
    const ids = lineupFor(i);
    const seed = mixSeed(7, i);
    const [ms, result] = time(() => runRound(ids, seed, 1));
    partyHands.push(ms);
    partyActions += result.actions;
  }

  const hole = [0, 13];
  const flop = [1, 14, 27];
  const eqPre = [];
  const eqFlop = [];
  const evalMs = [];
  for (let i = 0; i < 2000; i++) {
    eqPre.push(time(() => estimateEquity(hole, [], 5))[0]);
    eqFlop.push(time(() => estimateEquity(hole, flop, 3))[0]);
    evalMs.push(time(() => evaluate(hole.concat(flop)))[0]);
  }

  const createMs = [];
  for (let i = 0; i < 80; i++) {
    createMs.push(time(() => createTable({ seed: i + 1, flies: fliesFor(lineupFor(i)), styles: sharedStyles(flies) }))[0]);
  }
  const partyCreate = [];
  for (let i = 0; i < 80; i++) {
    partyCreate.push(time(() => roundTable(lineupFor(i), mixSeed(3, i), 1))[0]);
  }

  return {
    solo: {
      hands,
      actions,
      actionsPerHand: actions / hands,
      deal: stats(dealMs),
      step: stats(stepMs),
      handEndingStep: stats(endMs),
      wholeHand: stats(handMs),
      getPublicState: stats(publicMs),
      getFlyInspection: stats(inspectMs),
      hashTable: stats(hashMs),
      browserTickPublicPlusInspect: stats(tickMs),
      createTableSharedStyles: stats(createMs),
    },
    partyHand: {
      n: partyHands.length,
      actionsPerHand: partyActions / partyHands.length,
      wholeHand: stats(partyHands),
      createRoundTable: stats(partyCreate),
    },
    micro: {
      estimateEquityPreflop: stats(eqPre),
      estimateEquityFlop: stats(eqFlop),
      evaluate7: stats(evalMs),
    },
  };
}

async function benchLocalBetting() {
  const { createLocalHouse } = await importFly("src/betting/local.js");
  const { memoryStore } = await importFly("src/betting/house.js");
  const { localTransport } = await importFly("src/betting/client.js");
  const { createSession } = await importFly("src/betting/session.js");

  const house = createLocalHouse({ storage: memoryStore(), npcCount: 100 });
  for (let i = 0; i < 20; i++) {
    const r = house.openRound({ players: NAMES, window_seconds: 10 });
    house.placeBet({ round_id: r.id, seat: 1, amount: 500 });
    house.lock(r.id);
    house.settle([1], r.id);
  }

  const open = [], bet = [], poll = [], lock = [], settle = [], round = [];
  const ROUNDS = 250;
  for (let i = 0; i < ROUNDS; i++) {
    const t0 = performance.now();
    const [o, opened] = time(() => house.openRound({ players: NAMES, window_seconds: 10 }));
    open.push(o);
    bet.push(time(() => house.placeBet({ round_id: opened.id, seat: (i % 6) + 1, amount: 500 }))[0]);
    poll.push(time(() => house.latest())[0]);
    lock.push(time(() => house.lock(opened.id))[0]);
    settle.push(time(() => house.settle([(i % 6) + 1], opened.id))[0]);
    round.push(performance.now() - t0);
  }

  const sessionHouse = createLocalHouse({ storage: memoryStore(), npcCount: 100 });
  const session = createSession(localTransport(sessionHouse), { players: NAMES });
  const sessionRound = [];
  for (let i = 0; i < 80; i++) {
    const t0 = performance.now();
    await session.open(10);
    await session.placeBet((i % 6) + 1, 500);
    await session.lock();
    await session.settle([(i % 6) + 1]);
    sessionRound.push(performance.now() - t0);
  }

  return {
    npcCount: 100,
    rounds: ROUNDS,
    open: stats(open),
    placeBet: stats(bet),
    pollLatest: stats(poll),
    lock: stats(lock),
    settle: stats(settle),
    fullRound: stats(round),
    sessionFullRound: stats(sessionRound),
  };
}

async function benchParty() {
  const { createRoomHost } = await importFly("src/party/host.js");
  const { createMatch, lockRound, settleRound, placeBet } = await importFly("src/party/rules.js");
  const { FLIES } = await importFly("src/contract.js");
  const { runRound, lineupFor, mixSeed, fliesFor } = await importFly("src/party/engine.js");
  const { createLocalTransport } = await importFly("src/party/transport/local.js");

  const rulesMs = [];
  for (let i = 0; i < 400; i++) {
    const ids = lineupFor(i + 20);
    const flies = fliesFor(ids);
    const players = [
      { id: "a", name: "Ada" }, { id: "b", name: "Bea" },
      { id: "c", name: "Cyd" }, { id: "d", name: "Dee" },
    ];
    rulesMs.push(time(() => {
      let match = createMatch({ players, flies });
      match = placeBet(match, "a", ids[0]);
      match = placeBet(match, "b", ids[1]);
      match = placeBet(match, "c", ids[2]);
      match = placeBet(match, "d", ids[3]);
      match = lockRound(match, () => 0);
      const result = runRound(ids, mixSeed(11, i), 1);
      settleRound(match, result.winners);
    })[0]);
  }

  const hostRound = [];
  const hostMatch = [];
  for (let m = 0; m < 12; m++) {
    const clock = createManualClock();
    const host = createRoomHost({
      code: "TEST",
      seed: 50 + m,
      clock,
      send: () => {},
      config: { betMs: 20, dealMs: 1, stepMs: 1, handMaxMs: 20, tailMs: 1, holdMs: 1, botMs: [1, 2] },
    });
    host.join("human", "You");
    host.addBot();
    host.addBot();
    host.addBot();
    const tMatch = performance.now();
    host.start();
    let guard = 0;
    while (guard++ < 40) {
      const t0 = performance.now();
      try { host.receive("human", { type: "bet", round: guard, flyId: "vera" }); } catch { /* phase moved */ }
      clock.drain();
      hostRound.push(performance.now() - t0);
      if (!host) break;
    }
    host.close();
    hostMatch.push(performance.now() - tMatch);
  }

  const localJoin = [];
  for (let i = 0; i < 8; i++) {
    const t0 = performance.now();
    const transport = createLocalTransport({
      seed: 90 + i,
      config: { betMs: 5, dealMs: 1, stepMs: 1, handMaxMs: 8, tailMs: 1, holdMs: 1, botMs: [1, 2] },
    });
    await transport.join({ nickname: "Bench" });
    localJoin.push(performance.now() - t0);
    transport.leave();
  }

  return {
    rulesPlusHand: stats(rulesMs),
    hostDrainSlice: stats(hostRound),
    hostMatchManualClock: stats(hostMatch),
    localQuickPlayJoin: stats(localJoin),
  };
}

async function benchFastapi(python) {
  if (!python) {
    return { skipped: true, reason: "No Python interpreter with fastapi+uvicorn was found (venv checked first)." };
  }
  const tmpRoot = mkdtempSync(join(tmpdir(), "fhf-bench-"));
  let child = null;
  try {
    const { dest, sqlitePath } = prepareIsolatedBackend(tmpRoot);
    const port = await freePort();
    if (FORBIDDEN_PORTS.has(port)) throw new Error("refusing to bind a reserved port");
    const env = isolatedEnv({
      BENCH_SQLITE_PATH: sqlitePath,
      NUM_NPCS: "100",
      PYTHONPATH: dest,
    });
    if (env.SUPABASE_URL || env.DATABASE_URL || env.SUPABASE_DB_URL) {
      throw new Error("isolation failed: Supabase/Postgres env still present");
    }
    child = spawn(python, ["-m", "uvicorn", "main:app", "--host", "127.0.0.1", "--port", String(port)], {
      cwd: dest,
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let bootErr = "";
    child.stderr.on("data", (buf) => { bootErr += buf.toString(); });
    child.stdout.on("data", () => {});
    const base = `http://127.0.0.1:${port}`;
    const tBoot = performance.now();
    try {
      await waitForHttp(base + "/rounds/latest");
    } catch (err) {
      return {
        skipped: true,
        reason: `Isolated FastAPI failed to start: ${err.message}. ${bootErr.slice(-400)}`,
        python,
      };
    }
    const bootMs = performance.now() - tBoot;

    const engine = { "X-API-Key": ENGINE_KEY };
    const user = (await httpJson(base, "/users", { method: "POST", body: { username: "bench-human" } })).data;
    const userHeaders = { "X-User-Id": String(user.id) };

    const open = [], bet = [], poll = [], lock = [], settle = [], full = [];
    const ROUNDS = 40;
    for (let i = 0; i < ROUNDS; i++) {
      const t0 = performance.now();
      const opened = await httpJson(base, "/rounds", {
        method: "POST",
        headers: engine,
        body: { players: NAMES, window_seconds: 10 },
      });
      open.push(opened.ms);
      const placed = await httpJson(base, "/bets", {
        method: "POST",
        headers: userHeaders,
        body: { round_id: opened.data.id, seat: (i % 6) + 1, amount: 500 },
      });
      bet.push(placed.ms);
      poll.push((await httpJson(base, "/rounds/latest")).ms);
      poll.push((await httpJson(base, `/rounds/${opened.data.id}`)).ms);
      lock.push((await httpJson(base, `/rounds/${opened.data.id}/lock`, { method: "POST", headers: engine })).ms);
      settle.push((await httpJson(base, `/rounds/${opened.data.id}/settle`, {
        method: "POST",
        headers: engine,
        body: { winner_seats: [(i % 6) + 1] },
      })).ms);
      full.push(performance.now() - t0);
    }

    const pollBurst = [];
    const POLLS = 80;
    const tPoll = performance.now();
    for (let i = 0; i < POLLS; i++) pollBurst.push((await httpJson(base, "/rounds/latest")).ms);
    const pollSeqMs = performance.now() - tPoll;

    const opened = await httpJson(base, "/rounds", {
      method: "POST",
      headers: engine,
      body: { players: NAMES, window_seconds: 30 },
    });
    const users = [];
    for (let i = 0; i < 8; i++) {
      users.push((await httpJson(base, "/users", { method: "POST", body: { username: `bench-u${i}` } })).data);
    }
    const concBet = [];
    const tBet = performance.now();
    await Promise.all(users.map(async (u, i) => {
      const r = await httpJson(base, "/bets", {
        method: "POST",
        headers: { "X-User-Id": String(u.id) },
        body: { round_id: opened.data.id, seat: (i % 6) + 1, amount: 200 },
      });
      concBet.push(r.ms);
    }));
    const concBetWall = performance.now() - tBet;

    const concPoll = [];
    const tConcPoll = performance.now();
    await Promise.all(Array.from({ length: 16 }, async () => {
      concPoll.push((await httpJson(base, "/rounds/latest")).ms);
    }));
    const concPollWall = performance.now() - tConcPoll;

    await httpJson(base, `/rounds/${opened.data.id}/lock`, { method: "POST", headers: engine });
    await httpJson(base, `/rounds/${opened.data.id}/settle`, {
      method: "POST",
      headers: engine,
      body: { winner_seats: [1] },
    });

    return {
      skipped: false,
      python,
      isolation: {
        sqlitePath,
        copiedBackend: dest,
        supabaseDisabled: true,
        port,
        npcCount: 100,
        note: "SQLite stand-in of FastAPI money path. Not production Postgres latency.",
      },
      bootMs,
      openRound: stats(open),
      placeBet: stats(bet),
      poll: stats(poll),
      lock: stats(lock),
      settle: stats(settle),
      fullRoundHttp: stats(full),
      sequentialPollLatest: {
        ...stats(pollBurst),
        throughputPerSec: POLLS / (pollSeqMs / 1000),
      },
      concurrentBets8: {
        ...stats(concBet),
        wallMs: concBetWall,
        throughputPerSec: 8 / (concBetWall / 1000),
      },
      concurrentPoll16: {
        ...stats(concPoll),
        wallMs: concPollWall,
        throughputPerSec: 16 / (concPollWall / 1000),
      },
    };
  } catch (err) {
    return { skipped: true, reason: String(err && err.message ? err.message : err), python };
  } finally {
    if (child && !child.killed) {
      child.kill("SIGTERM");
      await new Promise((r) => setTimeout(r, 150));
      if (!child.killed) child.kill("SIGKILL");
    }
    rmSync(tmpRoot, { recursive: true, force: true });
  }
}

function printStats(label, s, unit = "ms") {
  if (!s) return;
  log(`  ${label.padEnd(28)} avg ${f(s.avg)}  p50 ${f(s.p50)}  p99 ${f(s.p99)}  max ${f(s.max)} ${unit}  n=${s.n}`);
}

async function main() {
  const started = performance.now();
  const python = SKIP_API ? null : findPython();
  log("Full Houseflies backend prep bench");
  log(`node ${process.version}  python ${python || "(skipped)"}`);
  log("isolation: no .env reads, no betting.db, no Supabase, ports 5173/8000 untouched");
  log("");

  log("poker / table");
  const poker = await benchPoker();
  printStats("dealHand", poker.solo.deal);
  printStats("step", poker.solo.step);
  printStats("hand-ending step", poker.solo.handEndingStep);
  printStats("whole hand", poker.solo.wholeHand);
  printStats("getPublicState", poker.solo.getPublicState);
  printStats("getFlyInspection", poker.solo.getFlyInspection);
  printStats("hashTable", poker.solo.hashTable);
  printStats("public+inspect tick", poker.solo.browserTickPublicPlusInspect);
  log(`  actions/hand ${f(poker.solo.actionsPerHand, 2)}`);
  printStats("party runRound", poker.partyHand.wholeHand);
  printStats("estimateEquity pre", poker.micro.estimateEquityPreflop);
  printStats("estimateEquity flop", poker.micro.estimateEquityFlop);
  log("");

  log("local betting (100 NPCs, in-memory)");
  const betting = await benchLocalBetting();
  printStats("openRound", betting.open);
  printStats("placeBet", betting.placeBet);
  printStats("latest/poll", betting.pollLatest);
  printStats("lock", betting.lock);
  printStats("settle", betting.settle);
  printStats("full local round", betting.fullRound);
  printStats("session full round", betting.sessionFullRound);
  log("");

  log("party engine / host");
  const party = await benchParty();
  printStats("rules+runRound", party.rulesPlusHand);
  printStats("host match (manual clock)", party.hostMatchManualClock);
  printStats("local quick-play join", party.localQuickPlayJoin);
  log("");

  log("FastAPI isolated SQLite");
  const api = SKIP_API
    ? { skipped: true, reason: "--skip-api" }
    : await benchFastapi(python);
  if (api.skipped) {
    log(`  skipped: ${api.reason}`);
  } else {
    log(`  boot ${f(api.bootMs)} ms  port ${api.isolation.port}  sqlite ${api.isolation.sqlitePath}`);
    printStats("POST /rounds", api.openRound);
    printStats("POST /bets", api.placeBet);
    printStats("GET poll", api.poll);
    printStats("POST lock", api.lock);
    printStats("POST settle", api.settle);
    printStats("full HTTP round", api.fullRoundHttp);
    printStats("seq GET /rounds/latest", api.sequentialPollLatest);
    log(`  seq poll throughput ${f(api.sequentialPollLatest.throughputPerSec, 1)} req/s`);
    printStats("8 concurrent bets", api.concurrentBets8);
    log(`  concurrent bet throughput ${f(api.concurrentBets8.throughputPerSec, 1)} req/s`);
    printStats("16 concurrent polls", api.concurrentPoll16);
    log(`  concurrent poll throughput ${f(api.concurrentPoll16.throughputPerSec, 1)} req/s`);
  }

  const elapsedMs = performance.now() - started;
  log("");
  log(`elapsed ${f(elapsedMs, 1)} ms`);

  const report = {
    measuredAt: new Date().toISOString(),
    elapsedMs,
    runtime: { node: process.version, python: python || null },
    poker,
    betting,
    party,
    fastapi: api,
  };
  if (WANT_JSON) console.log(JSON.stringify(report, null, 2));
  if (elapsedMs > 30000) {
    console.error(`warning: bench ran ${f(elapsedMs, 0)} ms (target < 30000)`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
