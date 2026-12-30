"""The Profile target against the release schema: real JSONB columns, row locks and owner scoping."""
from uuid import uuid4

import pytest
from alembic import command
from sqlalchemy import inspect
from sqlalchemy.orm import Session

from app.application.career_service import CareerApplicationService
from app.application.errors import InvalidOperationError
from app.application.profile_service import ProfileApplicationService
from app.models.job import UserProfile
from app.models.user import User
from app.schemas.profile import JobPreferencesUpdate

pytestmark = pytest.mark.postgres


def test_profile_saves_keep_one_career_target_per_owner(migrated_database):
    engine, config = migrated_database
    command.upgrade(config, "head")
    owner_a, owner_b = str(uuid4()), str(uuid4())
    with Session(engine) as db, db.begin():
        db.add_all([User(user_id=owner_a), User(user_id=owner_b)])

    with Session(engine) as db:
        profiles = ProfileApplicationService(db)
        first = profiles.save_preferences(owner_a, JobPreferencesUpdate(
            desired_roles=["Backend Engineer"], target_seniority="Senior", target_priorities=["payments"],
        ))
        second = profiles.save_preferences(owner_a, JobPreferencesUpdate(
            desired_roles=["Platform Engineer"], target_priorities=["reliability", "payments"],
        ))
        other = profiles.save_preferences(owner_b, JobPreferencesUpdate(desired_roles=["QA"], target_seniority="Mid"))
        with pytest.raises(InvalidOperationError):
            profiles.save_preferences(owner_b, JobPreferencesUpdate(desired_roles=[], target_market="IN", target_seniority="Lead"))
        db.rollback()

    # A new role starts a new target; the old one is archived, not rewritten.
    assert len({first.career_target_id, second.career_target_id, other.career_target_id}) == 3
    assert (second.target_seniority, second.target_priorities) == ("Senior", ["reliability", "payments"])
    with Session(engine) as db:
        career = CareerApplicationService(db, owner_a)
        [target] = career.list_targets(active_only=True)
        assert (target.target_id, target.role_family, target.seniority, target.desired_work) == (
            second.career_target_id, "Platform Engineer", "Senior", ["reliability", "payments"],
        )
        old = career.get_target(first.career_target_id)
        assert (old.role_family, old.desired_work, old.status) == ("Backend Engineer", ["payments"], "archived")
        [theirs] = CareerApplicationService(db, owner_b).list_targets(active_only=True)
        assert (theirs.role_family, theirs.seniority) == ("QA", "Mid")
        # The refused save left the second owner's profile untouched.
        profile = db.query(UserProfile).filter_by(user_id=owner_b).one()
        assert (profile.target_market, profile.career_target_id) == (None, other.career_target_id)


def test_the_pointer_column_is_added_and_removed_by_the_migration(migrated_database):
    engine, config = migrated_database
    command.upgrade(config, "head")
    assert "career_target_id" in {c["name"] for c in inspect(engine).get_columns("user_profiles")}
    command.downgrade(config, "2026_12_19_profile_target")
    assert "career_target_id" not in {c["name"] for c in inspect(engine).get_columns("user_profiles")}


def test_the_work_family_column_is_added_and_removed_by_the_migration(migrated_database):
    engine, config = migrated_database
    command.upgrade(config, "head")
    assert "work_family" in {c["name"] for c in inspect(engine).get_columns("user_profiles")}
    command.downgrade(config, "2026_12_25_profile_career_target")
    assert "work_family" not in {c["name"] for c in inspect(engine).get_columns("user_profiles")}
