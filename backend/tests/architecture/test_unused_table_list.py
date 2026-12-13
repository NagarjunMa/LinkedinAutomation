"""The production check script and the drop migration must name exactly the same tables."""

import importlib.util
from pathlib import Path

from scripts.check_unused_tables import UNUSED_TABLES


MIGRATION = Path(__file__).resolve().parents[2] / "migrations" / "versions" / "2026_12_13_drop_unused_tables.py"


def test_check_script_and_migration_cover_the_same_tables():
    spec = importlib.util.spec_from_file_location("drop_unused_job_tables", MIGRATION)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)

    assert module.UNUSED_TABLES == UNUSED_TABLES
    assert module.down_revision == "2026_12_01_career_pilot"
    for table in UNUSED_TABLES:
        assert f"CREATE TABLE public.{table} (" in module.RECREATE_TABLES, table
