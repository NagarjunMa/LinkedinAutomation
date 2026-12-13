"""Drop the job-search and Gmail tables that no code uses, without risking stored data."""

import threading
import time

import pytest
from alembic import command
from sqlalchemy import inspect, text

from scripts.check_unused_tables import UNUSED_TABLES, inspect_unused_tables


pytestmark = pytest.mark.postgres
PREVIOUS_HEAD = "2026_12_01_career_pilot"
LIVE_TABLES = {"users", "job_listings", "job_applications", "application_submissions", "user_profiles"}
# One minimal row per table. Foreign keys are skipped while seeding (session_replication_role).
SEED_ROW = {
    "email_events": "INSERT INTO email_events (user_id) VALUES ('synthetic')",
    "email_scan_history": "INSERT INTO email_scan_history (id, user_id, scan_type) VALUES ('s', 'synthetic', 'full')",
    "email_sync_logs": "INSERT INTO email_sync_logs (user_id) VALUES ('synthetic')",
    "processed_emails": "INSERT INTO processed_emails (id, user_id) VALUES ('p', 'synthetic')",
    "search_results": "INSERT INTO search_results (match_score) VALUES (0.5)",
    "user_gmail_connections": "INSERT INTO user_gmail_connections (user_id) VALUES ('synthetic')",
    "user_job_preferences": "INSERT INTO user_job_preferences (user_id) VALUES ('synthetic')",
}


def _tables(engine) -> set[str]:
    return set(inspect(engine).get_table_names())


def _shape(engine) -> dict[str, tuple]:
    inspector = inspect(engine)
    return {
        table: (
            [(c["name"], str(c["type"]), c["nullable"], c.get("default")) for c in inspector.get_columns(table)],
            tuple(inspector.get_pk_constraint(table)["constrained_columns"]),
            sorted(
                (fk["constrained_columns"][0], fk["referred_table"], fk.get("options", {}).get("ondelete"))
                for fk in inspector.get_foreign_keys(table)
            ),
            sorted((index["name"], bool(index["unique"])) for index in inspector.get_indexes(table)),
        )
        for table in UNUSED_TABLES
    }


def test_drops_only_the_unused_tables(migrated_database):
    engine, config = migrated_database
    command.upgrade(config, PREVIOUS_HEAD)
    assert set(UNUSED_TABLES) <= _tables(engine)

    command.upgrade(config, "head")

    remaining = _tables(engine)
    assert not set(UNUSED_TABLES) & remaining
    assert LIVE_TABLES <= remaining


@pytest.mark.parametrize("table", sorted(SEED_ROW))
def test_refuses_to_drop_any_table_that_still_holds_rows(migrated_database, table):
    engine, config = migrated_database
    command.upgrade(config, PREVIOUS_HEAD)
    with engine.begin() as conn:
        conn.execute(text("SET LOCAL session_replication_role = replica"))
        conn.execute(text(SEED_ROW[table]))

    with pytest.raises(Exception, match=table):
        command.upgrade(config, "head")

    assert set(UNUSED_TABLES) <= _tables(engine)
    with engine.connect() as conn:
        assert conn.execute(text("SELECT version_num FROM alembic_version")).scalar_one() == PREVIOUS_HEAD
        assert conn.execute(text(f"SELECT count(*) FROM {table}")).scalar_one() == 1


def test_refuses_instead_of_cascading_into_dependent_objects(migrated_database):
    engine, config = migrated_database
    command.upgrade(config, PREVIOUS_HEAD)
    with engine.begin() as conn:
        conn.execute(text("CREATE VIEW search_scores AS SELECT match_score FROM search_results"))

    with pytest.raises(Exception, match="search_scores"):
        command.upgrade(config, "head")

    assert {"search_results"} <= _tables(engine)
    with engine.connect() as conn:
        assert conn.execute(text("SELECT to_regclass('public.search_scores') IS NOT NULL")).scalar_one()
        assert conn.execute(text("SELECT version_num FROM alembic_version")).scalar_one() == PREVIOUS_HEAD


def test_gives_up_quickly_instead_of_queueing_behind_a_long_lock(migrated_database):
    engine, config = migrated_database
    command.upgrade(config, PREVIOUS_HEAD)
    outcome: dict[str, object] = {}

    def migrate():
        try:
            command.upgrade(config, "head")
            outcome["result"] = "upgraded"
        except Exception as error:  # noqa: BLE001 - the test inspects the failure
            outcome["result"] = error

    holder = engine.connect()
    transaction = holder.begin()
    holder.execute(text("LOCK TABLE search_results IN ACCESS SHARE MODE"))
    started = time.monotonic()
    worker = threading.Thread(target=migrate)
    worker.start()
    worker.join(timeout=30)
    hung = worker.is_alive()
    transaction.rollback()
    holder.close()
    worker.join(timeout=30)

    assert not hung, "migration queued behind the lock instead of timing out"
    assert "lock timeout" in str(outcome["result"])
    assert time.monotonic() - started < 30
    assert set(UNUSED_TABLES) <= _tables(engine)


def test_tolerates_a_table_that_is_already_missing(migrated_database):
    engine, config = migrated_database
    command.upgrade(config, PREVIOUS_HEAD)
    with engine.begin() as conn:
        conn.execute(text("DROP TABLE email_events"))

    command.upgrade(config, "head")

    assert not set(UNUSED_TABLES) & _tables(engine)


def test_downgrade_recreates_the_same_empty_tables(migrated_database):
    engine, config = migrated_database
    command.upgrade(config, PREVIOUS_HEAD)
    original = _shape(engine)

    command.upgrade(config, "head")
    command.downgrade(config, PREVIOUS_HEAD)

    assert _shape(engine) == original
    with engine.begin() as conn:
        conn.execute(text("INSERT INTO search_results (match_score) VALUES (0.5)"))
        conn.execute(text("DELETE FROM search_results"))
    command.upgrade(config, "head")
    assert not set(UNUSED_TABLES) & _tables(engine)


def test_check_script_reports_rows_and_absence_read_only(migrated_database):
    engine, config = migrated_database
    command.upgrade(config, PREVIOUS_HEAD)

    empty = inspect_unused_tables(engine)
    assert empty.safe_to_drop
    assert {row.table: (row.exists, row.rows) for row in empty.tables} == {table: (True, 0) for table in UNUSED_TABLES}

    with engine.begin() as conn:
        conn.execute(text("INSERT INTO search_results (match_score) VALUES (0.5)"))
    holding = inspect_unused_tables(engine)
    assert not holding.safe_to_drop
    assert [row.table for row in holding.tables if row.rows] == ["search_results"]

    with engine.begin() as conn:
        conn.execute(text("DELETE FROM search_results"))
    command.upgrade(config, "head")
    dropped = inspect_unused_tables(engine)
    assert dropped.safe_to_drop
    assert all(not row.exists for row in dropped.tables)


def test_check_script_reports_tables_that_other_tables_depend_on(migrated_database):
    engine, config = migrated_database
    command.upgrade(config, PREVIOUS_HEAD)
    with engine.begin() as conn:
        conn.execute(text("CREATE TABLE extra_reference (id int REFERENCES search_results(id))"))

    report = inspect_unused_tables(engine)

    assert not report.safe_to_drop
    blocked = {row.table: row.dependents for row in report.tables if row.dependents}
    assert blocked == {"search_results": ["foreign key extra_reference.extra_reference_id_fkey"]}


def test_check_script_flags_functions_that_name_a_table(migrated_database):
    engine, config = migrated_database
    command.upgrade(config, PREVIOUS_HEAD)
    with engine.begin() as conn:
        conn.execute(text(
            "CREATE FUNCTION count_searches() RETURNS bigint LANGUAGE sql AS 'SELECT count(*) FROM search_results'"
        ))

    report = inspect_unused_tables(engine)

    assert not report.safe_to_drop
    assert {row.table: row.dependents for row in report.tables if row.dependents} == {
        "search_results": ["function public.count_searches"],
    }
