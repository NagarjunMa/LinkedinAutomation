"""The read-only check must inspect the same database the release migration targets."""

from scripts.check_unused_tables import describe_target, resolve_database_url


def test_prefers_the_url_the_migration_uses():
    env = {"SQLALCHEMY_DATABASE_URI": "postgresql://release/db", "DATABASE_URL": "postgresql://other/db"}

    assert resolve_database_url(env) == "postgresql://release/db"


def test_falls_back_to_database_url_and_reports_missing():
    assert resolve_database_url({"DATABASE_URL": "postgresql://only/db"}) == "postgresql://only/db"
    assert resolve_database_url({}) is None


def test_target_description_never_includes_the_password():
    described = describe_target("postgresql://admin:s3cret-pass@db.example.supabase.co:5432/postgres?sslmode=require")

    assert described == "db.example.supabase.co:5432/postgres"
    assert "s3cret" not in described
