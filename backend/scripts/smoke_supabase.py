#!/usr/bin/env python3
"""Connectivity smoke check for Supabase (API + Postgres).

Run from backend/:  python scripts/smoke_supabase.py

Exits 0 only if Postgres ping succeeds (core tables present or creatable).
Prints whether the service role key is configured (never prints key values).
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from config import (  # noqa: E402
    DATABASE_URL,
    SUPABASE_JWKS_URL,
    SUPABASE_PUBLISHABLE_KEY,
    SUPABASE_SECRET_KEY,
    SUPABASE_URL,
    missing_required,
)
from supabase_client import api_smoke, rest_smoke  # noqa: E402


def main() -> int:
    report = {
        "supabase_url_set": bool(SUPABASE_URL),
        "publishable_key_set": bool(SUPABASE_PUBLISHABLE_KEY),
        "server_key_set": bool(SUPABASE_SECRET_KEY),
        "jwks_url_set": bool(SUPABASE_JWKS_URL),
        "database_url_set": bool(DATABASE_URL),
        "missing_required": missing_required(),
        "supabase_api": None,
        "supabase_rest": None,
        "postgres": None,
    }

    if SUPABASE_URL and (SUPABASE_PUBLISHABLE_KEY or SUPABASE_SECRET_KEY):
        report["supabase_api"] = api_smoke()
        report["supabase_rest"] = rest_smoke("users")

    if not missing_required():
        try:
            from db import init_db, ping

            init_db()
            report["postgres"] = ping()
        except Exception as e:  # noqa: BLE001
            report["postgres"] = {"ok": False, "error": str(e)}
    else:
        report["postgres"] = {
            "ok": False,
            "error": "skipped — set SUPABASE_URL and SUPABASE_DB_URL (or DATABASE_URL)",
        }

    print(json.dumps(report, indent=2))
    pg_ok = bool(report.get("postgres") and report["postgres"].get("ok"))
    return 0 if pg_ok else 1




if __name__ == "__main__":
    raise SystemExit(main())
