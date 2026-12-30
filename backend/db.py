"""
Postgres access for the betting API (Supabase).

Uses psycopg3 + SUPABASE_DB_URL / DATABASE_URL. All money mutations run in a
single transaction; callers should SELECT … FOR UPDATE when locking rows under load.
"""

from __future__ import annotations

from contextlib import contextmanager
from pathlib import Path
from typing import Any, Iterator, Optional

import psycopg
from psycopg.rows import dict_row

from config import DATABASE_URL, require_runtime_config

_MIGRATIONS = Path(__file__).resolve().parent / "migrations"


def connect():
    require_runtime_config()
    # Supabase pooler (PgBouncer transaction mode) cannot reuse prepared statements
    # across clients — disable them or every other request dies with DuplicatePreparedStatement.
    return psycopg.connect(
        DATABASE_URL,
        row_factory=dict_row,
        prepare_threshold=None,
    )


@contextmanager
def tx() -> Iterator[psycopg.Connection]:
    """One atomic transaction. Any exception rolls everything back."""
    conn = connect()
    try:
        yield conn
        conn.commit()
    except BaseException:
        conn.rollback()
        raise
    finally:
        conn.close()


def execute(conn: psycopg.Connection, sql: str, params: Optional[tuple] = None):
    return conn.execute(sql, params or ())


def fetchone(conn: psycopg.Connection, sql: str, params: Optional[tuple] = None) -> Any:
    return conn.execute(sql, params or ()).fetchone()


def fetchall(conn: psycopg.Connection, sql: str, params: Optional[tuple] = None) -> list:
    return list(conn.execute(sql, params or ()).fetchall())


def insert_id(conn: psycopg.Connection, sql: str, params: tuple) -> int:
    """Run an INSERT … RETURNING id and return the new id."""
    if "returning" not in sql.lower():
        sql = sql.rstrip().rstrip(";") + " RETURNING id"
    row = conn.execute(sql, params).fetchone()
    if not row:
        raise RuntimeError("INSERT did not return id")
    return int(row["id"])


def _sql_statements(script: str) -> list[str]:
    """Split a migration file into single statements (psycopg executes one at a time).

    Whole-line and trailing `--` comments are stripped so a semicolon inside a
    comment cannot truncate a CREATE TABLE mid-statement.
    """
    lines = []
    for line in script.splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("--"):
            continue
        # Drop trailing `-- …` comments (migrations here have no `--` inside string literals).
        code, _, _ = line.partition("--")
        if code.strip():
            lines.append(code)
    text = "\n".join(lines)
    return [part.strip() for part in text.split(";") if part.strip()]


def init_db() -> None:
    """Apply SQL migrations (idempotent CREATE IF NOT EXISTS)."""
    require_runtime_config()
    sql_files = sorted(_MIGRATIONS.glob("*.sql"))
    if not sql_files:
        raise RuntimeError(f"No migrations found in {_MIGRATIONS}")
    with connect() as conn:
        for path in sql_files:
            for stmt in _sql_statements(path.read_text(encoding="utf-8")):
                conn.execute(stmt)
        conn.commit()


def ping() -> dict:
    """Lightweight connectivity check for smoke tests / health."""
    require_runtime_config()
    with connect() as conn:
        row = conn.execute("SELECT 1 AS ok, current_database() AS database").fetchone()
        tables = conn.execute(
            """
            SELECT COUNT(*) AS n FROM information_schema.tables
            WHERE table_schema = 'public'
              AND table_name IN ('users', 'rounds', 'bets', 'ledger')
            """
        ).fetchone()
        return {
            "ok": bool(row and row["ok"] == 1),
            "database": row["database"] if row else None,
            "core_tables": int(tables["n"]) if tables else 0,
        }
