"""Read-only check: can the unused job-search and Gmail tables be dropped safely?

Run from ``backend/`` against the database you intend to migrate::

    DATABASE_URL='postgresql://…' python -m scripts.check_unused_tables

It connects to ``SQLALCHEMY_DATABASE_URI`` (the URL the release migration uses), falling back to
``DATABASE_URL``, and prints the target host and database first so you can confirm it is the
release target. For each table it reports whether it exists, how many rows it holds, and which
other database objects (foreign keys from other tables, views, functions that name it) depend on
it. It exits 0 only when every table is
either absent or empty with no dependents, which is exactly when migration
``2026_12_13_drop_unused_tables`` can run. It exits 1 when blocked, 2 when no URL is set, and 3
when the check itself could not complete.

The check never writes: it runs in a READ ONLY transaction and prints only counts and object
names, never row contents. ``user_gmail_connections`` held Google OAuth tokens; if it has rows,
revoke those grants with Google before anyone deletes them.
"""

from __future__ import annotations

import os
import sys
from dataclasses import dataclass, field

from collections.abc import Mapping

from sqlalchemy import create_engine, text
from sqlalchemy.engine import Connection, Engine, make_url
from sqlalchemy.exc import SQLAlchemyError


# Must match UNUSED_TABLES in migrations/versions/2026_12_13_drop_unused_tables.py
# (tests/architecture/test_unused_table_list.py enforces this).
UNUSED_TABLES = (
    "email_events",
    "email_scan_history",
    "email_sync_logs",
    "processed_emails",
    "search_results",
    "user_gmail_connections",
    "user_job_preferences",
)
CREDENTIAL_TABLES = {"user_gmail_connections"}


@dataclass(frozen=True)
class TableCheck:
    table: str
    exists: bool
    rows: int
    dependents: list[str] = field(default_factory=list)

    @property
    def blocks_drop(self) -> bool:
        return self.exists and (self.rows > 0 or bool(self.dependents))


@dataclass(frozen=True)
class Report:
    tables: list[TableCheck]

    @property
    def safe_to_drop(self) -> bool:
        return not any(check.blocks_drop for check in self.tables)


def _dependents(conn: Connection, qualified: str) -> list[str]:
    foreign_keys = conn.execute(text("""
        SELECT conrelid::regclass::text, conname
        FROM pg_constraint
        WHERE contype = 'f' AND confrelid = to_regclass(:name) AND conrelid <> confrelid
        ORDER BY 1, 2
    """), {"name": qualified}).all()
    views = conn.execute(text("""
        SELECT DISTINCT view.oid::regclass::text
        FROM pg_depend dependency
        JOIN pg_rewrite rewrite ON rewrite.oid = dependency.objid
        JOIN pg_class view ON view.oid = rewrite.ev_class
        WHERE dependency.refobjid = to_regclass(:name) AND view.oid <> dependency.refobjid
        ORDER BY 1
    """), {"name": qualified}).scalars().all()
    # Function bodies are not tracked in pg_depend, so a dropped table would only break them at
    # call time; flag any non-system function whose source names the table.
    functions = conn.execute(text("""
        SELECT DISTINCT namespace.nspname || '.' || function.proname
        FROM pg_proc function
        JOIN pg_namespace namespace ON namespace.oid = function.pronamespace
        WHERE namespace.nspname NOT IN ('pg_catalog', 'information_schema')
          AND function.prosrc ~* ('\\m' || :table || '\\M')
        ORDER BY 1
    """), {"table": qualified.removeprefix("public.")}).scalars().all()
    # Foreign keys between the unused tables themselves disappear when both are dropped.
    return (
        [f"foreign key {source}.{name}" for source, name in foreign_keys if source not in UNUSED_TABLES]
        + [f"view {view}" for view in views]
        + [f"function {function}" for function in functions]
    )


def inspect_unused_tables(engine: Engine) -> Report:
    checks = []
    with engine.connect() as conn, conn.begin():
        conn.execute(text("SET TRANSACTION READ ONLY"))
        conn.execute(text("SET LOCAL statement_timeout = '30s'"))
        for table in UNUSED_TABLES:
            qualified = f"public.{table}"
            if conn.execute(text("SELECT to_regclass(:name) IS NOT NULL"), {"name": qualified}).scalar_one():
                # Table names come only from the constant above, never from input.
                rows = conn.execute(text(f'SELECT count(*) FROM public."{table}"')).scalar_one()
                checks.append(TableCheck(table, True, rows, _dependents(conn, qualified)))
            else:
                checks.append(TableCheck(table, False, 0))
    return Report(checks)


def resolve_database_url(env: Mapping[str, str]) -> str | None:
    """Use the URL the release migration uses (migrations/env.py), then the usual fallback."""
    return env.get("SQLALCHEMY_DATABASE_URI") or env.get("DATABASE_URL") or None


def describe_target(url: str) -> str:
    """Host, port and database only; never the user name or password."""
    parsed = make_url(url)
    host = parsed.host or "local socket"
    port = f":{parsed.port}" if parsed.port else ""
    return f"{host}{port}/{parsed.database or ''}"


def main() -> int:
    url = resolve_database_url(os.environ)
    if not url:
        print("Set SQLALCHEMY_DATABASE_URI (or DATABASE_URL) to the database you intend to migrate.",
              file=sys.stderr)
        return 2
    print(f"Target: {describe_target(url)}")
    engine = create_engine(url)
    try:
        report = inspect_unused_tables(engine)
    except SQLAlchemyError as error:
        print(f"ERROR: the check could not complete ({type(error).__name__}); nothing was changed.",
              file=sys.stderr)
        return 3
    finally:
        engine.dispose()

    for check in report.tables:
        state = f"{check.rows} rows" if check.exists else "absent"
        print(f"{check.table:<24} {state}")
        for dependent in check.dependents:
            print(f"{'':<24} depended on by {dependent}")
        if check.exists and check.rows and check.table in CREDENTIAL_TABLES:
            print(f"{'':<24} holds OAuth tokens: revoke the Google grants before deleting these rows")
    if report.safe_to_drop:
        print("SAFE: every table is absent or empty with no dependents; the drop migration can run.")
        return 0
    print("BLOCKED: resolve the tables above before running the drop migration.")
    return 1


if __name__ == "__main__":
    sys.exit(main())
