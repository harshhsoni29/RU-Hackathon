"""Run with:  cd backend && pytest -v

Pure payout/odds tests always run.
API / NPC tests need SUPABASE_DB_URL (or DATABASE_URL) + SUPABASE_URL and skip otherwise.
"""
import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

from config import missing_required  # noqa: E402
import main  # noqa: E402
from db import fetchall, fetchone, init_db, tx  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

ENGINE = {"X-API-Key": main.ENGINE_API_KEY}
NAMES = ["Vera", "Buzz", "Nib", "Callie", "Mani", "Soni"][: main.NUM_PLAYERS]

NEEDS_DB = pytest.mark.skipif(
    bool(missing_required()),
    reason="Set SUPABASE_URL and SUPABASE_DB_URL (or DATABASE_URL) for API tests",
)


# ----------------------------------------------------------------- pure payout math
def bet(i, seat, amount):
    return {"id": i, "seat": seat, "amount": amount}


ODDS = [250, 400, 500, 800, 1200]   # decimal odds x100 for seats 1..5


def test_winning_bet_pays_stake_times_odds():
    bets = [bet(1, 1, 1000), bet(2, 2, 3000)]
    payouts, house = main.compute_payouts(bets, [1], ODDS)
    assert payouts == {1: 2500, 2: 0}
    assert house == 4000 - 2500


def test_lone_bettor_on_winner_still_wins():
    payouts, house = main.compute_payouts([bet(1, 3, 500)], [3], ODDS)
    assert payouts == {1: 2500} and house == -2000


def test_split_pot_uses_dead_heat_rule():
    bets = [bet(1, 1, 2000), bet(2, 2, 2000), bet(3, 3, 6000)]
    payouts, _ = main.compute_payouts(bets, [1, 2], ODDS)
    assert payouts == {1: 2500, 2: 4000, 3: 0}


@pytest.mark.parametrize("amounts", [(333, 777, 1001), (101, 103, 107), (999999, 1, 1)])
def test_money_is_conserved(amounts):
    bets = [bet(1, 1, amounts[0]), bet(2, 1, amounts[1]), bet(3, 2, amounts[2])]
    payouts, house = main.compute_payouts(bets, [1], ODDS)
    assert sum(payouts.values()) + house == sum(amounts)
    assert all(p >= 0 for p in payouts.values())


def test_odds_start_even_and_follow_win_rate():
    even = main.price_odds([0] * 5, 0, 500)
    assert len(set(even)) == 1 and even[0] == 476          # 5-way coin flip less a 5% margin
    skewed = main.price_odds([30, 10, 5, 3, 2], 50, 500)
    assert skewed == sorted(skewed)                         # most wins -> shortest price
    assert sum(1 / (o / 100) for o in skewed) > 1           # implied probabilities include the edge


def test_longshot_odds_are_capped():
    """A near-never winner must not pay lottery multiples that explode bankrolls."""
    skewed = main.price_odds([100, 1, 1, 1, 1, 1], 105, 500)
    assert max(skewed) <= main.MAX_ODDS
    assert skewed[0] < skewed[-1]


def test_odds_npcs_favour_the_favourite():
    import random
    random.seed(1)
    odds = [200, 800, 800, 800, 800]
    picks = [main.npc_pick_seat("odds", odds) for _ in range(2000)]
    assert picks.count(1) > picks.count(2) * 5 and picks.count(2) > 0
    spread = [main.npc_pick_seat("random", odds) for _ in range(2000)]
    assert all(300 < spread.count(s) < 500 for s in range(1, 6))


def test_npc_timing_leans_late_with_a_last_second_rush():
    import random
    random.seed(7)
    times = [main.npc_bet_time(10) for _ in range(4000)]
    assert min(times) >= 0 and max(times) <= 10
    assert sum(t > 9 for t in times) > 600                  # the last-second rush
    assert sum(t > 5 for t in times) > sum(t <= 5 for t in times)   # weighted toward the end


# ----------------------------------------------------------------- API flow (Supabase Postgres)
def _wipe():
    with tx() as conn:
        conn.execute(
            "TRUNCATE ledger, bets, npc_plans, rounds, sessions, "
            "learning_snapshots, fly_instances, fly_catalog, users "
            "RESTART IDENTITY CASCADE"
        )


@pytest.fixture()
def client(monkeypatch):
    if missing_required():
        pytest.skip("Set SUPABASE_URL and SUPABASE_DB_URL (or DATABASE_URL) for API tests")
    monkeypatch.setattr(main, "DEV_MODE", True)
    monkeypatch.setattr(main, "STARTING_BALANCE", 0)   # tests control balances via /deposit
    monkeypatch.setattr(main, "NUM_NPCS", 0)           # NPC bettors have their own tests below
    init_db()
    _wipe()
    # TestClient runs startup (require_runtime_config + init_db).
    return TestClient(main.app)


def make_user(client, name, funds=10_000):
    uid = client.post("/users", json={"username": name}).json()["id"]
    client.post(f"/users/{uid}/deposit", json={"amount": funds})
    return uid


def new_round(client):
    r = client.post("/rounds", json={"players": NAMES}, headers=ENGINE)
    assert r.status_code == 200
    return r.json()["id"]


def place(client, uid, rid, seat, amount):
    return client.post("/bets", json={"round_id": rid, "seat": seat, "amount": amount},
                       headers={"X-User-Id": str(uid)})


@NEEDS_DB
def test_place_bet_and_settle(client):
    u = make_user(client, "alice")
    rid = new_round(client)
    assert place(client, u, rid, 1, 1000).status_code == 200
    view = client.get(f"/rounds/{rid}").json()
    assert view["players"][0]["pool"] == 1000
    assert place(client, u, rid, 1, 500).status_code == 200
    assert client.get(f"/rounds/{rid}").json()["players"][0]["pool"] == 1500
    assert client.post(f"/rounds/{rid}/lock", headers=ENGINE).status_code == 200
    res = client.post(f"/rounds/{rid}/settle", json={"winner_seats": [1]}, headers=ENGINE).json()
    assert res["outcome"] == "settled"
    assert client.get(f"/users/{u}").json()["balance"] > 0


@NEEDS_DB
def test_odds_follow_history(client):
    u = make_user(client, "bob")
    for _ in range(3):
        rid = new_round(client)
        place(client, u, rid, 1, 1000)
        client.post(f"/rounds/{rid}/lock", headers=ENGINE)
        client.post(f"/rounds/{rid}/settle", json={"winner_seats": [2]}, headers=ENGINE)
    odds = [p["odds"] for p in client.get(f"/rounds/{new_round(client)}").json()["players"]]
    assert odds[1] <= odds[0]


def withdraw(client, uid, rid, body):
    return client.post(f"/rounds/{rid}/withdraw", json=body, headers={"X-User-Id": str(uid)})


@NEEDS_DB
def test_withdraw_partial_and_clear(client):
    u = make_user(client, "cara")
    rid = new_round(client)
    place(client, u, rid, 1, 2000)
    place(client, u, rid, 2, 1000)
    assert withdraw(client, u, rid, {"seat": 1, "amount": 500}).json()["withdrawn"] == 500
    assert withdraw(client, u, rid, {"seat": 1}).json()["withdrawn"] == 1500


@NEEDS_DB
def test_clear_all_bets(client):
    u = make_user(client, "dan")
    other = make_user(client, "eve")
    rid = new_round(client)
    place(client, u, rid, 1, 2000)
    place(client, other, rid, 2, 1000)
    assert withdraw(client, u, rid, {}).json()["withdrawn"] == 2000
    assert client.get(f"/rounds/{rid}").json()["total_pool"] == 1000   # other bettors untouched


@NEEDS_DB
def test_cannot_bet_after_lock(client):
    u = make_user(client, "frank")
    rid = new_round(client)
    client.post(f"/rounds/{rid}/lock", headers=ENGINE)
    assert place(client, u, rid, 1, 1000).status_code == 409


@NEEDS_DB
def test_latest_round(client):
    assert client.get("/rounds/latest").json() is None
    rid = new_round(client)
    assert client.get("/rounds/latest").json()["id"] == rid


@NEEDS_DB
def test_rebuy(client, monkeypatch):
    monkeypatch.setattr(main, "STARTING_BALANCE", 100000)
    uid = client.post("/users", json={"username": "broke"}).json()["id"]
    client.post(f"/users/{uid}/set-balance", json={"amount": 0})
    assert client.post(f"/users/{uid}/rebuy").status_code == 200
    assert client.get(f"/users/{uid}").json()["balance"] == 100000


@NEEDS_DB
def test_double_settle_rejected(client):
    u = make_user(client, "gina")
    rid = new_round(client)
    place(client, u, rid, 1, 1000)
    client.post(f"/rounds/{rid}/lock", headers=ENGINE)
    assert client.post(f"/rounds/{rid}/settle", json={"winner_seats": [1]}, headers=ENGINE).status_code == 200
    assert client.post(f"/rounds/{rid}/settle", json={"winner_seats": [1]}, headers=ENGINE).status_code == 409


@NEEDS_DB
def test_cancel_refunds(client):
    u = make_user(client, "hank", funds=5000)
    rid = new_round(client)
    place(client, u, rid, 1, 1000)
    assert client.post(f"/rounds/{rid}/cancel", headers=ENGINE).status_code == 200
    assert client.get(f"/users/{u}").json()["balance"] == 5000


@NEEDS_DB
def test_engine_endpoints_require_key(client):
    assert client.post("/rounds", json={"players": NAMES}).status_code == 401
    assert client.post("/rounds", json={"players": NAMES}, headers={"X-API-Key": "nope"}).status_code == 401


@NEEDS_DB
def test_deposit_disabled_outside_dev(client, monkeypatch):
    uid = make_user(client, "x")
    monkeypatch.setattr(main, "DEV_MODE", False)
    assert client.post(f"/users/{uid}/deposit", json={"amount": 100}).status_code == 403


@NEEDS_DB
def test_cors_allows_the_ui_origin(client):
    r = client.options("/bets", headers={
        "Origin": "http://127.0.0.1:5173",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "x-user-id,content-type",
    })
    assert r.headers.get("access-control-allow-origin") == "http://127.0.0.1:5173"


# ----------------------------------------------------------------- NPC bettors
def with_npcs(monkeypatch, n=20, chance=1.0, window=0):
    monkeypatch.setattr(main, "NUM_NPCS", n)
    monkeypatch.setattr(main, "NPC_BET_CHANCE", chance)
    monkeypatch.setattr(main, "NPC_WINDOW", window)     # 0: every NPC bets the moment the round opens


def npc_balances(client):
    with tx() as conn:
        rows = fetchall(conn, "SELECT id, balance FROM users WHERE npc IS NOT NULL")
        return {r["id"]: r["balance"] for r in rows}


@NEEDS_DB
def test_npcs_bet_when_a_round_opens(client, monkeypatch):
    with_npcs(monkeypatch)
    view = client.get(f"/rounds/{new_round(client)}").json()
    assert sum(p["npcs"] for p in view["players"]) == 20       # every NPC bet, once
    assert view["total_pool"] == sum(p["pool"] for p in view["players"]) > 0
    assert len(npc_balances(client)) == 20


@NEEDS_DB
def test_no_npcs_when_disabled(client):
    view = client.get(f"/rounds/{new_round(client)}").json()
    assert view["total_pool"] == 0 and all(p["npcs"] == 0 for p in view["players"])


@NEEDS_DB
def test_npcs_are_paid_and_charged_like_anyone(client, monkeypatch):
    with_npcs(monkeypatch, n=10)
    rid = new_round(client)
    view = client.get(f"/rounds/{rid}").json()
    staked = main.NPC_BANKROLL * 10 - sum(npc_balances(client).values())
    assert staked == view["total_pool"]
    winner = max(view["players"], key=lambda p: p["pool"])        # a fly somebody backed
    client.post(f"/rounds/{rid}/lock", headers=ENGINE)
    client.post(f"/rounds/{rid}/settle", json={"winner_seats": [winner["seat"]]}, headers=ENGINE)
    paid = int(winner["pool"] * round(winner["odds"] * 100) // 100)
    assert paid > 0 and sum(npc_balances(client).values()) == main.NPC_BANKROLL * 10 - staked + paid


@NEEDS_DB
def test_npcs_do_not_touch_player_bets_or_the_player_count(client, monkeypatch):
    with_npcs(monkeypatch)
    u = make_user(client, "human")
    rid = new_round(client)
    assert place(client, u, rid, 1, 1000).status_code == 200
    assert client.get(f"/users/{u}/bets").json()[0]["amount"] == 1000
    assert len(client.get(f"/users/{u}/bets").json()) == 1


@NEEDS_DB
def test_busted_npcs_get_refilled(client, monkeypatch):
    with_npcs(monkeypatch, n=3, chance=0.0)
    new_round(client)
    with tx() as conn:
        conn.execute("UPDATE users SET balance = 0 WHERE npc IS NOT NULL")
    new_round(client)
    assert set(npc_balances(client).values()) == {main.NPC_BANKROLL}


@NEEDS_DB
def test_cancel_refunds_npcs_too(client, monkeypatch):
    with_npcs(monkeypatch, n=5)
    rid = new_round(client)
    client.post(f"/rounds/{rid}/cancel", headers=ENGINE)
    assert set(npc_balances(client).values()) == {main.NPC_BANKROLL}


# ----------------------------------------------------------------- NPCs bet gradually
class Clock:
    """Stand-in for main.time so a test can move through the betting window."""
    def __init__(self):
        import time as real
        self.now = real.time()

    def time(self):
        return self.now


@pytest.fixture()
def clock(monkeypatch):
    c = Clock()
    monkeypatch.setattr(main, "time", c)
    return c


def npcs_in(client, rid):
    return sum(p["npcs"] for p in client.get(f"/rounds/{rid}").json()["players"])


@NEEDS_DB
def test_npc_bets_build_up_over_the_window(client, monkeypatch, clock):
    with_npcs(monkeypatch, n=20, window=10)
    rid = new_round(client)
    seen = [npcs_in(client, rid)]
    for _ in range(9):
        clock.now += 1.0
        seen.append(npcs_in(client, rid))
    assert seen[0] == 0                                     # nobody has bet the instant it opens
    assert seen == sorted(seen)                             # the count only ever goes up
    assert 0 < seen[4] < seen[-1] <= 20                     # still building halfway, most in by the end
    assert seen[-1] < 20 or seen[-2] < 20                   # some NPCs hold out for the last second


@NEEDS_DB
def test_every_waiting_npc_bets_when_betting_locks(client, monkeypatch, clock):
    with_npcs(monkeypatch, n=20, window=10)
    rid = new_round(client)
    clock.now += 5
    before = npcs_in(client, rid)
    assert client.post(f"/rounds/{rid}/lock", headers=ENGINE).status_code == 200
    assert before < npcs_in(client, rid) == 20             # chance is 1.0, so all 20 are in
    clock.now += 60
    assert npcs_in(client, rid) == 20                       # nothing more arrives after the lock


@NEEDS_DB
def test_unplaced_npc_bets_vanish_on_cancel_and_settle(client, monkeypatch, clock):
    with_npcs(monkeypatch, n=10, window=10)
    rid = new_round(client)
    clock.now += 3
    client.post(f"/rounds/{rid}/cancel", headers=ENGINE)
    clock.now += 60
    assert npcs_in(client, rid) == 0
    assert set(npc_balances(client).values()) == {main.NPC_BANKROLL}          # placed bets were refunded

    rid = new_round(client)
    client.post(f"/rounds/{rid}/settle", json={"winner_seats": [1]}, headers=ENGINE)
    with tx() as conn:
        n = fetchone(conn, "SELECT COUNT(*) AS n FROM npc_plans WHERE round_id=%s", (rid,))["n"]
    assert n == 0


@NEEDS_DB
def test_window_seconds_sets_how_long_npcs_take(client, monkeypatch, clock):
    with_npcs(monkeypatch, n=20, window=10)
    rid = client.post("/rounds", json={"players": NAMES, "window_seconds": 2}, headers=ENGINE).json()["id"]
    clock.now += 2.1
    assert npcs_in(client, rid) == 20
