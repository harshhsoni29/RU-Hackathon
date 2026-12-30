"""
Thin Supabase Python client (REST / Auth).

The betting store uses direct Postgres (see db.py). This module is for:
  - connectivity smoke against the Supabase API gateway
  - future Auth / storage / REST helpers

Server writes under RLS need SUPABASE_SECRET_KEY (sb_secret_…).
The publishable key (sb_publishable_…) is fine for public reads once RLS policies allow them.
"""

from __future__ import annotations

from typing import Any

from config import (
    SUPABASE_JWKS_URL,
    SUPABASE_PUBLISHABLE_KEY,
    SUPABASE_SECRET_KEY,
    SUPABASE_URL,
    server_key,
)


def has_api_credentials() -> bool:
    return bool(SUPABASE_URL and server_key())


def create_supabase_client(*, admin: bool = True):
    """Build a supabase-py client (secret key when admin=True). Raises RuntimeError if URL/key missing."""
    if not SUPABASE_URL:
        raise RuntimeError("Missing SUPABASE_URL (or NEXT_PUBLIC_SUPABASE_URL)")
    key = (SUPABASE_SECRET_KEY if admin else None) or SUPABASE_PUBLISHABLE_KEY or SUPABASE_SECRET_KEY
    if not key:
        raise RuntimeError("Missing SUPABASE_SECRET_KEY or SUPABASE_PUBLISHABLE_KEY")
    from supabase import create_client

    return create_client(SUPABASE_URL, key)


def _http_get(path: str, key: str) -> dict[str, Any]:
    import urllib.error
    import urllib.request

    url = SUPABASE_URL.rstrip("/") + path
    # sb_ keys are not JWTs: send them as `apikey` only; the gateway mints the role JWT.
    req = urllib.request.Request(url, headers={"apikey": key}, method="GET")
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            status = resp.status
            body = resp.read(400).decode("utf-8", errors="replace")
    except urllib.error.HTTPError as e:
        status = e.code
        body = e.read(400).decode("utf-8", errors="replace")
    except Exception as e:  # noqa: BLE001 — smoke report
        return {"ok": False, "error": str(e), "endpoint": path}
    return {
        "ok": 200 <= status < 300,
        "status": status,
        "body_preview": body[:160],
        "endpoint": path,
    }


def api_smoke() -> dict[str, Any]:
    """
    Hit Supabase Auth health (works with the publishable key).
    Does not prove DB password / psycopg access — use db.ping() for that.
    """
    if not SUPABASE_URL:
        return {"ok": False, "error": "missing SUPABASE_URL"}
    key = server_key()
    if not key:
        return {"ok": False, "error": "missing publishable or secret key"}

    result = _http_get("/auth/v1/health", key)
    result["used_server_key"] = bool(SUPABASE_SECRET_KEY)
    result["url"] = SUPABASE_URL
    if SUPABASE_JWKS_URL:
        result["jwks"] = _http_get(SUPABASE_JWKS_URL.removeprefix(SUPABASE_URL.rstrip("/")), key)
    return result


def rest_smoke(table: str = "users") -> dict[str, Any]:
    """
    Probe PostgREST for a public table. The secret key bypasses RLS.
    A 404/PGRST205 means the table is not in the schema cache yet (migration pending).
    """
    if not SUPABASE_URL:
        return {"ok": False, "error": "missing SUPABASE_URL"}
    key = server_key()
    if not key:
        return {"ok": False, "error": "missing API key"}
    result = _http_get(f"/rest/v1/{table}?select=id&limit=1", key)
    result["used_server_key"] = bool(SUPABASE_SECRET_KEY)
    result["table"] = table
    return result
