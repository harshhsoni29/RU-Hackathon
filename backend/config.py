"""
Environment for the betting API (Supabase Postgres only).

Required for the API to start:
  SUPABASE_URL (or NEXT_PUBLIC_SUPABASE_URL / VITE_SUPABASE_URL)
  SUPABASE_DB_URL or DATABASE_URL  — Postgres URI from Supabase → Settings → Database

Recommended for server writes / RLS bypass (REST/admin):
  SUPABASE_SECRET_KEY — Dashboard → Settings → API Keys (sb_secret_…)

Optional:
  SUPABASE_PUBLISHABLE_KEY (sb_publishable_…; NEXT_PUBLIC_/VITE_ prefixes accepted)
  SUPABASE_JWKS_URL — Auth JWKS (defaults to {SUPABASE_URL}/auth/v1/.well-known/jwks.json)

Legacy anon / service_role keys are intentionally not read.

Copy backend/.env.example → backend/.env (gitignored). Never commit real keys.
"""

from __future__ import annotations

import os
from pathlib import Path

from dotenv import load_dotenv

_BACKEND_DIR = Path(__file__).resolve().parent
_REPO_ROOT = _BACKEND_DIR.parent

# Load backend/.env first, then fly-poker/.env for shared NEXT_PUBLIC_* names (no override).
load_dotenv(_BACKEND_DIR / ".env")
load_dotenv(_REPO_ROOT / "fly-poker" / ".env", override=False)


def _first(*names: str) -> str | None:
    for name in names:
        val = os.getenv(name)
        if val and val.strip():
            return val.strip()
    return None


SUPABASE_URL = _first(
    "SUPABASE_URL",
    "NEXT_PUBLIC_SUPABASE_URL",
    "VITE_SUPABASE_URL",
)

SUPABASE_PUBLISHABLE_KEY = _first(
    "SUPABASE_PUBLISHABLE_KEY",
    "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
    "VITE_SUPABASE_PUBLISHABLE_KEY",
)

SUPABASE_SECRET_KEY = _first("SUPABASE_SECRET_KEY")

SUPABASE_JWKS_URL = _first(
    "SUPABASE_JWKS_URL",
    "NEXT_PUBLIC_SUPABASE_JWKS_URL",
) or (
    f"{SUPABASE_URL.rstrip('/')}/auth/v1/.well-known/jwks.json" if SUPABASE_URL else None
)

# Direct Postgres (transactional money path). Prefer the pooler URI for serverless;
# use the direct URI for migrations / long sessions.
DATABASE_URL = _first("SUPABASE_DB_URL", "DATABASE_URL")

ENGINE_API_KEY = os.getenv("ENGINE_API_KEY", "dev-engine-key")
MARGIN_BPS = int(os.getenv("MARGIN_BPS", os.getenv("RAKE_BPS", "500")))
NUM_PLAYERS = int(os.getenv("NUM_PLAYERS", "6"))
STARTING_BALANCE = int(os.getenv("STARTING_BALANCE", "100000"))
NUM_NPCS = int(os.getenv("NUM_NPCS", "100"))
NPC_BANKROLL = int(os.getenv("NPC_BANKROLL", "100000"))
NPC_WINDOW = float(os.getenv("NPC_WINDOW", "10"))
DEV_MODE = os.getenv("DEV_MODE", "1") == "1"
CORS_ORIGINS = os.getenv(
    "CORS_ORIGINS",
    "http://127.0.0.1:5173,http://localhost:5173,http://127.0.0.1:8765,http://localhost:8765,"
    "http://127.0.0.1:8766,http://localhost:8766",
).split(",")


def missing_required() -> list[str]:
    missing = []
    if not SUPABASE_URL:
        missing.append("SUPABASE_URL (or NEXT_PUBLIC_SUPABASE_URL / VITE_SUPABASE_URL)")
    if not DATABASE_URL:
        missing.append(
            "SUPABASE_DB_URL or DATABASE_URL "
            "(Postgres connection string from Supabase Dashboard → Database)"
        )
    return missing


def require_runtime_config() -> None:
    """Raise a clear error if the API cannot talk to Supabase Postgres."""
    missing = missing_required()
    if not missing:
        return
    hint = (
        "Supabase Postgres is required (SQLite was removed). "
        "Copy backend/.env.example to backend/.env and fill in values. "
        "API keys (publishable / sb_secret_) talk to PostgREST only — "
        "they cannot open a Postgres session. Paste the Database connection "
        "URI (with database password) as SUPABASE_DB_URL. For REST that "
        "bypasses RLS, also set SUPABASE_SECRET_KEY."
    )
    raise RuntimeError("Missing required env: " + "; ".join(missing) + ". " + hint)


def server_key() -> str | None:
    """Prefer the secret key for trusted server use; fall back to publishable for smoke only."""
    return SUPABASE_SECRET_KEY or SUPABASE_PUBLISHABLE_KEY
