"""
Poker betting backend (FastAPI + Supabase Postgres)

Fixed-odds "who wins the hand" betting on the poker players (NUM_PLAYERS seats, default 6),
the way a sportsbook prices a poker broadcast:
  - When a round opens, the house posts decimal odds for every seat. They are priced from each
    player's smoothed win rate in past settled rounds, with a house margin (MARGIN_BPS) built in.
  - Odds are fixed for the whole round, so every bet knows its payout up front.
  - A winning bet pays stake x odds. A losing bet loses the stake.
  - Split pots use the dead-heat rule: with k winners, a winning bet pays stake x odds / k.
  - While betting is open, a bettor can take money off any bet or clear all of their bets.
  - NUM_NPCS computer bettors share the table. When a round opens each one plans a bet for a moment
    inside the betting window: "random" NPCs pick any fly, "odds" NPCs back the favourites. The bets
    land gradually, build up late, and every remaining one is placed when betting locks. NPCs are
    ordinary accounts, so their bets are settled like anyone else's, and the UI shows how many NPCs
    are on each fly. They never change anyone's odds or payout.

All money is stored as integer cents and odds as integer hundredths. Never use floats for money.

Round lifecycle:   open  ->  locked  ->  settled
                     \\________________->  cancelled (refunds everyone)

Requires Supabase env (see config.py / backend/.env.example). No local SQLite.

Run:  uvicorn main:app --reload
Docs: http://localhost:8000/docs
"""

import json
import random
import time
from typing import Dict, List, Optional

from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from psycopg.errors import UniqueViolation
from pydantic import BaseModel, Field

from config import (
    CORS_ORIGINS,
    DEV_MODE,
    ENGINE_API_KEY,
    MARGIN_BPS,
    NPC_BANKROLL,
    NPC_WINDOW,
    NUM_NPCS,
    NUM_PLAYERS,
    STARTING_BALANCE,
    require_runtime_config,
)
from db import fetchall, fetchone, init_db, insert_id, tx

# --------------------------------------------------------------------------- #
# Config (tunables not pulled from env)
# --------------------------------------------------------------------------- #
ODDS_PRIOR = 3                                                  # pseudo-wins per seat before history counts
ODDS_HISTORY = 200                                              # settled rounds used to price the odds
MIN_BET = 100                                                   # $1.00
MAX_BET = 25_000                                                # $250.00 — hard stake cap per click
MAX_ODDS = 800                                                  # 8.00 decimal; long shots stay fun, not lottery tickets
MAX_EXPOSURE_BPS = 2500                                         # at most 25% of bankroll (cash+in-play) per round
NPC_BET_CHANCE = 1.0                                            # chance an NPC bets in a given round
NPC_LAST_SECOND = 0.3                                           # share of NPCs that wait for the final second
NPC_STAKES = [100, 100, 500, 500, 500, 2500, 2500, 10000]       # what an NPC might stake, cents

app = FastAPI(title="Poker Betting API")
app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_methods=["*"],
    allow_headers=["*"],                 # X-User-Id, X-API-Key
)


@app.on_event("startup")
def _startup() -> None:
    require_runtime_config()
    init_db()


def change_balance(conn, user_id: int, delta: int, kind: str, ref: str = "") -> None:
    """Move money in/out of a wallet and record it in the ledger."""
    cur = conn.execute(
        "UPDATE users SET balance = balance + %s WHERE id = %s AND balance + %s >= 0",
        (delta, user_id, delta),
    )
    if cur.rowcount == 0:
        raise HTTPException(400, "Insufficient funds or unknown user")
    conn.execute(
        "INSERT INTO ledger (user_id, delta, kind, ref, created_at) VALUES (%s,%s,%s,%s,%s)",
        (user_id, delta, kind, ref, time.time()),
    )


# --------------------------------------------------------------------------- #
# Payout logic (pure functions -> easy to unit test)
# --------------------------------------------------------------------------- #
def pool_totals(bets: List[dict]) -> Dict[int, int]:
    totals = {seat: 0 for seat in range(1, NUM_PLAYERS + 1)}
    for b in bets:
        totals[b["seat"]] = totals.get(b["seat"], 0) + b["amount"]
    return totals


def price_odds(wins: List[float], hands: int, margin_bps: int, max_odds: int = MAX_ODDS) -> List[int]:
    """Decimal odds x100 per seat from win counts (split pots count 1/k per winner).
    A Laplace-style prior keeps early odds near even, and the margin makes the implied
    probabilities sum to 1 + margin, which is the house edge. Long shots are capped so
    a single bet cannot print runaway bankrolls."""
    n = len(wins)
    probs = [(w + ODDS_PRIOR) / (hands + ODDS_PRIOR * n) for w in wins]
    return [
        max(101, min(max_odds, int(10_000 / (p * (10_000 + margin_bps)) * 100)))
        for p in probs
    ]


def compute_payouts(bets: List[dict], winner_seats: List[int], odds: List[int]):
    """
    bets: [{"id", "seat", "amount"}, ...], odds: decimal odds x100 per seat (seat = index + 1)
    Returns (payouts {bet_id: cents}, house_take_cents). house_take is negative when the house loses.
    """
    winners = set(winner_seats)
    payouts = {
        b["id"]: b["amount"] * odds[b["seat"] - 1] // (100 * len(winners)) if b["seat"] in winners else 0
        for b in bets
    }
    return payouts, sum(b["amount"] for b in bets) - sum(payouts.values())


def odds_for(conn, players: List[str]) -> List[int]:
    """Price a new round from the recent results of these players (matched by name)."""
    wins = {name: 0.0 for name in players}
    hands = 0
    for r in fetchall(
        conn,
        "SELECT players, winner_seats FROM rounds WHERE status='settled' "
        "ORDER BY id DESC LIMIT %s",
        (ODDS_HISTORY,),
    ):
        names, seats = json.loads(r["players"]), json.loads(r["winner_seats"] or "[]")
        if sorted(names) != sorted(players) or not seats:
            continue
        hands += 1
        for s in seats:
            wins[names[s - 1]] += 1 / len(seats)
    return price_odds([wins[name] for name in players], hands, MARGIN_BPS)


# --------------------------------------------------------------------------- #
# Auth (replace with real auth)
# --------------------------------------------------------------------------- #
def require_engine_key(x_api_key: str = Header(default="")):
    """Only the poker engine may open/lock/settle rounds."""
    if x_api_key != ENGINE_API_KEY:
        raise HTTPException(401, "Invalid engine API key")


def current_user_id(x_user_id: int = Header(...)) -> int:
    """TODO: replace with JWT/session auth. Trusting a header is for development ONLY."""
    return x_user_id


# --------------------------------------------------------------------------- #
# Schemas
# --------------------------------------------------------------------------- #
class UserCreate(BaseModel):
    username: str = Field(min_length=1, max_length=40)


class Deposit(BaseModel):
    amount: int = Field(gt=0, description="cents")


class SetBalance(BaseModel):
    amount: int = Field(ge=0, description="cents")


class RoundCreate(BaseModel):
    players: List[str] = Field(min_length=NUM_PLAYERS, max_length=NUM_PLAYERS)
    window_seconds: Optional[float] = Field(None, ge=0, le=120,
                                            description="betting window length; NPCs spread their bets over it")
    closes_at: Optional[float] = Field(None, description="unix timestamp; betting auto-closes")


class BetCreate(BaseModel):
    round_id: int
    seat: int = Field(ge=1, le=NUM_PLAYERS)
    amount: int = Field(ge=MIN_BET, le=MAX_BET, description="cents")


class Withdraw(BaseModel):
    seat: Optional[int] = Field(None, ge=1, le=NUM_PLAYERS, description="omit to clear every seat")
    amount: Optional[int] = Field(None, gt=0, description="cents; omit to take the whole stake")


class SettleRequest(BaseModel):
    winner_seats: List[int] = Field(min_length=1, max_length=NUM_PLAYERS,
                                    description="seat numbers 1..NUM_PLAYERS; multiple on a split pot")


# --------------------------------------------------------------------------- #
# Helpers
# --------------------------------------------------------------------------- #
def get_round(conn, round_id: int):
    r = fetchone(conn, "SELECT * FROM rounds WHERE id = %s", (round_id,))
    if not r:
        raise HTTPException(404, "Round not found")
    return r


def npc_pick_seat(strategy: str, odds: List[int]) -> int:
    """Seat (1-based) an NPC backs. 'random' ignores the prices; 'odds' follows the market, so the
    favourite (shortest odds) is backed most often but long shots still get some money."""
    if strategy == "odds":
        weights = [(100 / o) ** 2 for o in odds]
        return random.choices(range(1, len(odds) + 1), weights=weights)[0]
    return random.randint(1, len(odds))


def ensure_npcs(conn) -> None:
    have = fetchone(conn, "SELECT COUNT(*) AS n FROM users WHERE npc IS NOT NULL")["n"]
    for i in range(have, NUM_NPCS):
        uid = insert_id(
            conn,
            "INSERT INTO users (username, npc) VALUES (%s,%s)",
            (f"npc-{i + 1:02d}", "random" if i % 2 == 0 else "odds"),
        )
        change_balance(conn, uid, NPC_BANKROLL, "bonus", "npc bankroll")


def npc_bet_time(window: float) -> float:
    """Seconds after the round opens that an NPC bets: spread over the window, weighted toward the
    end, with a share holding out for the last second."""
    if window <= 0:
        return 0.0
    if random.random() < NPC_LAST_SECOND:
        return max(0.0, window - random.uniform(0.05, 1.0))
    return max(0.3, window * random.random() ** 0.8 * 0.9)


def plan_npc_bets(conn, round_id: int, odds: List[int], window: float) -> None:
    """When a round opens, each NPC decides whether, on what and for how much it bets, and when.
    The bets themselves are placed later by run_npc_bets, as their time comes."""
    if NUM_NPCS <= 0:
        return
    ensure_npcs(conn)
    now = time.time()
    for n in fetchall(
        conn,
        "SELECT id, balance, npc FROM users WHERE npc IS NOT NULL ORDER BY id LIMIT %s",
        (NUM_NPCS,),
    ):
        balance = n["balance"]
        if balance < MIN_BET:                       # busted NPCs get a fresh bankroll
            change_balance(conn, n["id"], NPC_BANKROLL - balance, "rebuy", "npc refill")
            balance = NPC_BANKROLL
        if random.random() > NPC_BET_CHANCE:
            continue
        stake = min(random.choice(NPC_STAKES), balance)
        if stake < MIN_BET:
            continue
        conn.execute(
            "INSERT INTO npc_plans (round_id, user_id, seat, amount, due) VALUES (%s,%s,%s,%s,%s)",
            (round_id, n["id"], npc_pick_seat(n["npc"], odds), stake, now + npc_bet_time(window)),
        )


def run_npc_bets(conn, round_id: int, everything: bool = False) -> None:
    """Place the NPC bets whose time has come (all of them when betting locks). Only an open round
    takes bets, and a bet is paid for from the NPC's own bankroll when it is placed."""
    r = fetchone(conn, "SELECT status FROM rounds WHERE id=%s", (round_id,))
    if not r or r["status"] != "open":
        return
    if everything:
        due = fetchall(
            conn,
            "SELECT * FROM npc_plans WHERE round_id=%s ORDER BY due, id",
            (round_id,),
        )
    else:
        due = fetchall(
            conn,
            "SELECT * FROM npc_plans WHERE round_id=%s AND due<=%s ORDER BY due, id",
            (round_id, time.time()),
        )
    for d in due:
        conn.execute("DELETE FROM npc_plans WHERE id=%s", (d["id"],))
        bal = fetchone(conn, "SELECT balance FROM users WHERE id=%s", (d["user_id"],))["balance"]
        if bal < d["amount"]:
            continue
        change_balance(conn, d["user_id"], -d["amount"], "bet", f"round:{round_id}")
        add_bet(conn, round_id, d["user_id"], d["seat"], d["amount"])


def add_bet(conn, round_id: int, user_id: int, seat: int, amount: int) -> int:
    """Record a stake. Money a bettor puts on the same seat in the same round is one bet that grows,
    not a pile of small ones. Returns the bet's id."""
    row = fetchone(
        conn,
        "SELECT id FROM bets WHERE round_id=%s AND user_id=%s AND seat=%s AND status='active' "
        "ORDER BY id LIMIT 1",
        (round_id, user_id, seat),
    )
    if row:
        conn.execute("UPDATE bets SET amount=amount+%s WHERE id=%s", (amount, row["id"]))
        return row["id"]
    return insert_id(
        conn,
        "INSERT INTO bets (round_id, user_id, seat, amount, created_at) VALUES (%s,%s,%s,%s,%s)",
        (round_id, user_id, seat, amount, time.time()),
    )


def drop_npc_plans(conn, round_id: int) -> None:
    conn.execute("DELETE FROM npc_plans WHERE round_id=%s", (round_id,))


def round_view(conn, r) -> dict:
    run_npc_bets(conn, r["id"])
    bets = [dict(b) for b in fetchall(
        conn,
        "SELECT id, seat, amount FROM bets WHERE round_id = %s AND status = 'active'",
        (r["id"],),
    )]
    npcs = {seat: 0 for seat in range(1, NUM_PLAYERS + 1)}      # how many NPCs are on each seat
    humans = {seat: 0 for seat in range(1, NUM_PLAYERS + 1)}
    for row in fetchall(
        conn,
        "SELECT b.seat, COUNT(DISTINCT b.user_id) AS n FROM bets b JOIN users u ON u.id = b.user_id "
        "WHERE b.round_id = %s AND b.status = 'active' AND u.npc IS NOT NULL GROUP BY b.seat",
        (r["id"],),
    ):
        npcs[row["seat"]] = row["n"]
    for row in fetchall(
        conn,
        "SELECT b.seat, COUNT(DISTINCT b.user_id) AS n FROM bets b JOIN users u ON u.id = b.user_id "
        "WHERE b.round_id = %s AND b.status = 'active' AND u.npc IS NULL GROUP BY b.seat",
        (r["id"],),
    ):
        humans[row["seat"]] = row["n"]
    human_bettors = fetchone(
        conn,
        "SELECT COUNT(DISTINCT b.user_id) AS n FROM bets b JOIN users u ON u.id = b.user_id "
        "WHERE b.round_id = %s AND b.status = 'active' AND u.npc IS NULL",
        (r["id"],),
    )["n"]
    pools = pool_totals(bets)
    players = json.loads(r["players"])
    odds = json.loads(r["odds"]) if r["odds"] else [None] * len(players)
    return {
        "id": r["id"],
        "status": r["status"],
        "closes_at": r["closes_at"],
        "winner_seats": json.loads(r["winner_seats"]) if r["winner_seats"] else None,
        "total_pool": sum(pools.values()),
        "human_bettors": human_bettors,
        "room": "main",
        "players": [
            {"seat": s, "name": players[s - 1], "pool": pools.get(s, 0), "npcs": npcs[s],
             "humans": humans[s],
             "odds": odds[s - 1] / 100 if odds[s - 1] else None}
            for s in range(1, len(players) + 1)
        ],
    }


# --------------------------------------------------------------------------- #
# Users / wallet (dev helpers; wire these to your real account system)
# --------------------------------------------------------------------------- #
@app.post("/users")
def create_user(body: UserCreate):
    with tx() as conn:
        try:
            uid = insert_id(conn, "INSERT INTO users (username) VALUES (%s)", (body.username,))
        except UniqueViolation:
            raise HTTPException(409, "Username taken")
        if STARTING_BALANCE > 0:
            change_balance(conn, uid, STARTING_BALANCE, "bonus", "starting bankroll")
        return {"id": uid, "username": body.username, "balance": STARTING_BALANCE}


@app.post("/users/{user_id}/rebuy")
def rebuy(user_id: int):
    """Play-money mode: a player who is out of chips (and has no bets in play) gets a fresh bankroll."""
    if STARTING_BALANCE <= 0:
        raise HTTPException(403, "Rebuys are disabled")
    with tx() as conn:
        u = fetchone(conn, "SELECT balance FROM users WHERE id=%s", (user_id,))
        if not u:
            raise HTTPException(404, "User not found")
        if u["balance"] >= MIN_BET:
            raise HTTPException(409, "You still have chips to bet")
        if fetchone(conn, "SELECT 1 AS x FROM bets WHERE user_id=%s AND status='active' LIMIT 1",
                    (user_id,)):
            raise HTTPException(409, "Wait for your bets to finish first")
        change_balance(conn, user_id, STARTING_BALANCE - u["balance"], "rebuy")
        return {"user_id": user_id, "balance": STARTING_BALANCE}


@app.post("/users/{user_id}/deposit")
def deposit(user_id: int, body: Deposit):
    """DEV ONLY. In production, credit balances from your payment provider's webhook."""
    if not DEV_MODE:
        raise HTTPException(403, "Deposits are disabled outside DEV_MODE")
    with tx() as conn:
        change_balance(conn, user_id, body.amount, "deposit")
        bal = fetchone(conn, "SELECT balance FROM users WHERE id=%s", (user_id,))["balance"]
        return {"user_id": user_id, "balance": bal}


@app.post("/users/{user_id}/set-balance")
def set_balance(user_id: int, body: SetBalance):
    """DEV ONLY. Testing shortcut: set the bankroll to an exact amount (bets in play are untouched)."""
    if not DEV_MODE:
        raise HTTPException(403, "Test money is disabled outside DEV_MODE")
    with tx() as conn:
        u = fetchone(conn, "SELECT balance FROM users WHERE id=%s", (user_id,))
        if not u:
            raise HTTPException(404, "User not found")
        if body.amount != u["balance"]:
            change_balance(conn, user_id, body.amount - u["balance"], "deposit", "test reset")
        return {"user_id": user_id, "balance": body.amount}


@app.get("/users/{user_id}")
def get_user(user_id: int):
    with tx() as conn:
        u = fetchone(conn, "SELECT id, username, balance FROM users WHERE id=%s", (user_id,))
        if not u:
            raise HTTPException(404, "User not found")
        return dict(u)


@app.get("/users/{user_id}/bets")
def user_bets(user_id: int):
    with tx() as conn:
        rows = fetchall(conn, "SELECT * FROM bets WHERE user_id=%s ORDER BY id DESC", (user_id,))
        return [dict(r) for r in rows]


# --------------------------------------------------------------------------- #
# Rounds: public read endpoints
# --------------------------------------------------------------------------- #
@app.get("/rounds/latest")
def latest_round():
    """The UI polls this to find the round it should show. Returns null before the first round."""
    with tx() as conn:
        r = fetchone(conn, "SELECT * FROM rounds ORDER BY id DESC LIMIT 1")
        return round_view(conn, r) if r else None


@app.get("/rounds/{round_id}")
def read_round(round_id: int):
    """Pools + live odds for the UI. Poll this, or add a WebSocket broadcast (see TODOs)."""
    with tx() as conn:
        return round_view(conn, get_round(conn, round_id))


# --------------------------------------------------------------------------- #
# Betting (users)
# --------------------------------------------------------------------------- #
def open_round(conn, round_id: int):
    r = get_round(conn, round_id)
    if r["status"] != "open":
        raise HTTPException(409, f"Betting closed (round is {r['status']})")
    if r["closes_at"] and time.time() >= r["closes_at"]:
        raise HTTPException(409, "Betting window has ended")
    return r


@app.post("/bets")
def place_bet(body: BetCreate, user_id: int = Depends(current_user_id)):
    with tx() as conn:
        r = open_round(conn, body.round_id)
        bal = fetchone(conn, "SELECT balance FROM users WHERE id=%s", (user_id,))
        if not bal:
            raise HTTPException(404, "User not found")
        staked = fetchone(
            conn,
            "SELECT COALESCE(SUM(amount), 0) AS n FROM bets "
            "WHERE round_id=%s AND user_id=%s AND status='active'",
            (body.round_id, user_id),
        )["n"]
        bankroll = bal["balance"] + staked
        cap = max(MIN_BET, bankroll * MAX_EXPOSURE_BPS // 10_000)
        if staked + body.amount > cap:
            raise HTTPException(
                400,
                f"Round cap is {cap / 100:.2f} (25% of your bankroll). "
                f"You already have {staked / 100:.2f} in play.",
            )
        change_balance(conn, user_id, -body.amount, "bet", f"round:{body.round_id}")
        bet_id = add_bet(conn, body.round_id, user_id, body.seat, body.amount)
        bal = fetchone(conn, "SELECT balance FROM users WHERE id=%s", (user_id,))["balance"]
        return {"bet_id": bet_id, "balance": bal, "round": round_view(conn, r)}


@app.post("/rounds/{round_id}/withdraw")
def withdraw(round_id: int, body: Withdraw, user_id: int = Depends(current_user_id)):
    """While betting is open, take money back off your bets: part of one seat's stake,
    a whole seat, or (no seat) everything. Newest bets are trimmed first."""
    with tx() as conn:
        r = open_round(conn, round_id)
        sql, args = "SELECT id, amount FROM bets WHERE round_id=%s AND user_id=%s", [round_id, user_id]
        if body.seat is not None:
            sql += " AND seat=%s"
            args.append(body.seat)
        bets = fetchall(conn, sql + " ORDER BY id DESC", tuple(args))
        staked = sum(b["amount"] for b in bets)
        if not staked:
            raise HTTPException(404, "No bets to take back")
        want = staked if body.amount is None else body.amount
        if want > staked:
            raise HTTPException(400, "That is more than you have on it")

        left = want
        for b in bets:
            if not left:
                break
            take = min(left, b["amount"])
            if take == b["amount"]:
                conn.execute("DELETE FROM bets WHERE id=%s", (b["id"],))
            else:
                conn.execute("UPDATE bets SET amount=amount-%s WHERE id=%s", (take, b["id"]))
            left -= take
        change_balance(conn, user_id, want, "withdraw", f"round:{round_id}")
        bal = fetchone(conn, "SELECT balance FROM users WHERE id=%s", (user_id,))["balance"]
        return {"withdrawn": want, "balance": bal, "round": round_view(conn, r)}


# --------------------------------------------------------------------------- #
# Round control (called by the poker engine)
# --------------------------------------------------------------------------- #
@app.post("/rounds", dependencies=[Depends(require_engine_key)])
def create_round(body: RoundCreate):
    """Engine calls this when a new hand/game is about to start; opens betting."""
    with tx() as conn:
        odds = odds_for(conn, body.players)
        rid = insert_id(
            conn,
            "INSERT INTO rounds (players, rake_bps, odds, closes_at, created_at) VALUES (%s,%s,%s,%s,%s)",
            (json.dumps(body.players), MARGIN_BPS, json.dumps(odds), body.closes_at, time.time()),
        )
        plan_npc_bets(conn, rid, odds, NPC_WINDOW if body.window_seconds is None else body.window_seconds)
        return round_view(conn, get_round(conn, rid))


@app.post("/rounds/{round_id}/lock", dependencies=[Depends(require_engine_key)])
def lock_round(round_id: int):
    """Engine calls this when cards are dealt / game begins; no more bets."""
    with tx() as conn:
        r = get_round(conn, round_id)
        if r["status"] != "open":
            raise HTTPException(409, f"Round is {r['status']}")
        run_npc_bets(conn, round_id, everything=True)         # the last-second rush: every NPC still waiting bets now
        conn.execute("UPDATE rounds SET status='locked' WHERE id=%s", (round_id,))
        return round_view(conn, get_round(conn, round_id))


@app.post("/rounds/{round_id}/settle", dependencies=[Depends(require_engine_key)])
def settle_round(round_id: int, body: SettleRequest):
    """Engine calls this with the winning seat(s). Idempotent-safe: a round can only settle once."""
    if any(not (1 <= s <= NUM_PLAYERS) for s in body.winner_seats):
        raise HTTPException(422, f"Seats must be 1-{NUM_PLAYERS}")

    with tx() as conn:
        r = get_round(conn, round_id)
        if r["status"] in ("settled", "cancelled"):
            raise HTTPException(409, f"Round already {r['status']}")

        bets = [dict(b) for b in fetchall(
            conn, "SELECT id, user_id, seat, amount FROM bets WHERE round_id=%s", (round_id,))]
        odds = json.loads(r["odds"]) if r["odds"] else odds_for(conn, json.loads(r["players"]))
        payouts, house_take = compute_payouts(bets, body.winner_seats, odds)

        winners = set(body.winner_seats)
        for b in bets:
            pay = payouts[b["id"]]
            status = "won" if b["seat"] in winners else "lost"
            conn.execute("UPDATE bets SET payout=%s, status=%s WHERE id=%s", (pay, status, b["id"]))
            if pay > 0:
                change_balance(conn, b["user_id"], pay, "payout", f"round:{round_id}:bet:{b['id']}")

        drop_npc_plans(conn, round_id)
        conn.execute(
            "UPDATE rounds SET status='settled', winner_seats=%s, house_take=%s WHERE id=%s",
            (json.dumps(sorted(winners)), house_take, round_id),
        )
        return {"outcome": "settled", "house_take": house_take,
                "round": round_view(conn, get_round(conn, round_id))}


@app.post("/rounds/{round_id}/cancel", dependencies=[Depends(require_engine_key)])
def cancel_round(round_id: int):
    """Game crashed / aborted: refund every stake."""
    with tx() as conn:
        r = get_round(conn, round_id)
        if r["status"] in ("settled", "cancelled"):
            raise HTTPException(409, f"Round already {r['status']}")
        for b in fetchall(
                conn, "SELECT id, user_id, amount FROM bets WHERE round_id=%s", (round_id,)):
            change_balance(conn, b["user_id"], b["amount"], "refund", f"round:{round_id}:bet:{b['id']}")
            conn.execute("UPDATE bets SET payout=%s, status='refunded' WHERE id=%s",
                         (b["amount"], b["id"]))
        drop_npc_plans(conn, round_id)
        conn.execute("UPDATE rounds SET status='cancelled' WHERE id=%s", (round_id,))
        return round_view(conn, get_round(conn, round_id))


@app.get("/health/db")
def health_db():
    """Connectivity probe for ops / smoke scripts."""
    from db import ping
    from supabase_client import api_smoke

    try:
        pg = ping()
    except Exception as e:  # noqa: BLE001
        pg = {"ok": False, "error": str(e)}
    return {"postgres": pg, "supabase_api": api_smoke()}


# --------------------------------------------------------------------------- #
# Poker engine integration
# --------------------------------------------------------------------------- #
# Option A (recommended): the poker engine calls the HTTP endpoints above:
#     POST /rounds            -> before the hand, with the 6 player names
#     POST /rounds/{id}/lock  -> when the hand starts
#     POST /rounds/{id}/settle {"winner_seats":[3]}  -> when the hand ends
#
# TODO ideas:
#   - WebSocket broadcast of round_view() after every bet so the UI updates live
#   - Real auth (JWT) in current_user_id(); link sessions.auth_user_id to Supabase Auth
#   - Per-user exposure limits, responsible-gambling limits, KYC/age checks
#   - SELECT … FOR UPDATE on user rows inside change_balance under high concurrency
#   - Tighten RLS; keep FastAPI on SUPABASE_DB_URL (bypasses RLS as table owner) or service role
