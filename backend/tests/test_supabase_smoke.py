"""Smoke checks when Supabase credentials are present (skipped otherwise)."""

import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

from config import (  # noqa: E402
    SUPABASE_PUBLISHABLE_KEY,
    SUPABASE_SECRET_KEY,
    SUPABASE_URL,
    missing_required,
)
from supabase_client import api_smoke  # noqa: E402


@pytest.mark.skipif(
    not SUPABASE_URL or not (SUPABASE_PUBLISHABLE_KEY or SUPABASE_SECRET_KEY),
    reason="No Supabase URL/key in env",
)
def test_supabase_api_reachable():
    result = api_smoke()
    assert result.get("ok") is True, result


@pytest.mark.skipif(bool(missing_required()), reason="No SUPABASE_DB_URL / DATABASE_URL")
def test_postgres_ping_and_core_tables():
    from db import init_db, ping

    init_db()
    result = ping()
    assert result["ok"] is True
    assert result["core_tables"] == 4
