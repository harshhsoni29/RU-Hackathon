-- Full House-flies / Fly Poker betting schema (Supabase Postgres)
-- Apply in Supabase SQL editor, or let the API run it on startup via db.init_db().
-- Money is integer cents; odds are integer hundredths. Never use floats for money.
--
-- RLS: enable and tighten before exposing the project publicly.
-- The FastAPI backend should connect with the database password (SUPABASE_DB_URL)
-- or use the service role for REST; the publishable/anon key is not enough for
-- trusted server-side balance mutations under locked-down RLS.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE IF NOT EXISTS users (
    id          BIGSERIAL PRIMARY KEY,
    username    TEXT UNIQUE NOT NULL,
    balance     BIGINT NOT NULL DEFAULT 0 CHECK (balance >= 0),
    npc         TEXT,                                 -- NULL for people, or random/odds for NPCs
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS rounds (
    id            BIGSERIAL PRIMARY KEY,
    status        TEXT NOT NULL DEFAULT 'open'
                  CHECK (status IN ('open', 'locked', 'settled', 'cancelled')),
    players       TEXT NOT NULL,                     -- JSON list of player names (seat = index+1)
    rake_bps      INTEGER NOT NULL,                  -- house margin built into the odds
    odds          TEXT,                              -- JSON list of decimal odds x100 per seat
    closes_at     DOUBLE PRECISION,                  -- optional unix ts: betting auto-closes
    winner_seats  TEXT,                              -- JSON list, set on settle
    house_take    BIGINT NOT NULL DEFAULT 0,
    created_at    DOUBLE PRECISION NOT NULL
);

CREATE TABLE IF NOT EXISTS npc_plans (
    id          BIGSERIAL PRIMARY KEY,
    round_id    BIGINT NOT NULL REFERENCES rounds(id) ON DELETE CASCADE,
    user_id     BIGINT NOT NULL REFERENCES users(id),
    seat        INTEGER NOT NULL CHECK (seat >= 1),
    amount      BIGINT NOT NULL CHECK (amount > 0),
    due         DOUBLE PRECISION NOT NULL            -- unix ts the bet is placed
);

CREATE INDEX IF NOT EXISTS idx_npc_plans_round_due ON npc_plans(round_id, due);

CREATE TABLE IF NOT EXISTS bets (
    id          BIGSERIAL PRIMARY KEY,
    round_id    BIGINT NOT NULL REFERENCES rounds(id),
    user_id     BIGINT NOT NULL REFERENCES users(id),
    seat        INTEGER NOT NULL CHECK (seat >= 1),
    amount      BIGINT NOT NULL CHECK (amount > 0),
    payout      BIGINT,                              -- NULL until settled
    status      TEXT NOT NULL DEFAULT 'active'
                CHECK (status IN ('active', 'won', 'lost', 'refunded')),
    created_at  DOUBLE PRECISION NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_bets_round ON bets(round_id);
CREATE INDEX IF NOT EXISTS idx_bets_user  ON bets(user_id);
CREATE INDEX IF NOT EXISTS idx_bets_round_user_seat ON bets(round_id, user_id, seat)
    WHERE status = 'active';

CREATE TABLE IF NOT EXISTS ledger (
    id          BIGSERIAL PRIMARY KEY,
    user_id     BIGINT NOT NULL REFERENCES users(id),
    delta       BIGINT NOT NULL,
    kind        TEXT NOT NULL,                       -- deposit|bet|withdraw|payout|refund|bonus|rebuy
    ref         TEXT,
    created_at  DOUBLE PRECISION NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ledger_user ON ledger(user_id);

-- Auth / session placeholders (wire to Supabase Auth later; X-User-Id is still used in-dev)
CREATE TABLE IF NOT EXISTS sessions (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id       BIGINT REFERENCES users(id) ON DELETE CASCADE,
    auth_user_id  UUID,                              -- supabase auth.users.id when linked
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at    TIMESTAMPTZ,
    revoked_at    TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

-- Fly catalog + per-table instances / profiles (game design fills these in later)
CREATE TABLE IF NOT EXISTS fly_catalog (
    id          BIGSERIAL PRIMARY KEY,
    slug        TEXT UNIQUE NOT NULL,
    display_name TEXT NOT NULL,
    style_key   TEXT,
    meta        JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS fly_instances (
    id          BIGSERIAL PRIMARY KEY,
    catalog_id  BIGINT REFERENCES fly_catalog(id) ON DELETE SET NULL,
    seat        INTEGER CHECK (seat >= 1),
    display_name TEXT NOT NULL,
    profile     JSONB NOT NULL DEFAULT '{}'::jsonb,  -- connectome / playstyle snapshot hook
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Optional learning telemetry stub (brains write here later)
CREATE TABLE IF NOT EXISTS learning_snapshots (
    id          BIGSERIAL PRIMARY KEY,
    fly_instance_id BIGINT REFERENCES fly_instances(id) ON DELETE CASCADE,
    round_id    BIGINT REFERENCES rounds(id) ON DELETE SET NULL,
    payload     JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_learning_fly ON learning_snapshots(fly_instance_id);
