"""Verify import guards and the legacy profile projection in the default test suite."""

import json
from unittest.mock import Mock

import pytest

from app.application.career_source_import import _profile_snapshot, import_career_sources
from app.application.errors import ExternalServiceError, ResourceNotFoundError
from app.core.config import settings
from app.models.job import UserProfile


def test_disabled_import_does_not_access_the_database(monkeypatch):
    monkeypatch.setattr(settings, "ENABLE_CAREER_SOURCE_IMPORT", False)
    db = Mock()
    with pytest.raises(ResourceNotFoundError, match="Career source import is unavailable"):
        import_career_sources(db, "owner", None)
    assert not db.mock_calls


def test_enabled_import_rejects_sqlite_without_starting_a_write(db_session, monkeypatch):
    monkeypatch.setattr(settings, "ENABLE_CAREER_SOURCE_IMPORT", True)
    with pytest.raises(ExternalServiceError, match="transactional PostgreSQL READ COMMITTED"):
        import_career_sources(db_session, "owner", None)
    assert not db_session.in_transaction()


def test_legacy_profile_snapshot_only_copies_bounded_career_fields(db_session):
    long_title = "engineer-" * 50
    db_session.add_all([
        UserProfile(
            user_id="owner", email="private@example.test", professional_summary="Grounded career summary",
            job_titles=[long_title, "", 42, *[f"role-{index}" for index in range(20)]],
            companies={"malformed": "company"}, industries=["x" * 100_001],
            programming_languages=["  Python  "], ai_profile_summary="generated profile",
            desired_roles=["aspirational title"],
        ),
        UserProfile(user_id="empty", professional_summary="a" * 4001, tools_platforms=[" "]),
    ])
    db_session.flush()

    assert json.loads(_profile_snapshot(db_session, "owner")) == {
        "professional_summary": "Grounded career summary",
        "job_titles": [long_title[:400], *[f"role-{index}" for index in range(17)]],
        "programming_languages": ["Python"],
    }
    assert _profile_snapshot(db_session, "empty") == ""
    assert _profile_snapshot(db_session, "unknown") is None
