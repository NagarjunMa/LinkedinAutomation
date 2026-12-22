"""The page format falls back to the user's own profile market when a posting names no country."""

import pytest

from app.application.jd_service import JDTailoringApplicationService
from app.models.job import UserProfile


@pytest.fixture
def service(db_session):
    return JDTailoringApplicationService(db_session)


def _profile(db_session, user_id, market):
    db_session.add(UserProfile(user_id=user_id, target_market=market))
    db_session.commit()


@pytest.mark.parametrize("hint", ["other", None])
def test_unusable_hint_uses_the_users_profile_market(service, db_session, hint):
    _profile(db_session, "owner", "IN")
    assert service._page_country(hint, "owner") == "IN"


@pytest.mark.parametrize("hint", ["US", "IN"])
def test_posting_country_is_returned_without_reading_the_profile(service, db_session, hint, monkeypatch):
    monkeypatch.setattr(db_session, "scalar", lambda *_: pytest.fail("profile consulted"))
    assert service._page_country(hint, "owner") == hint


def test_no_profile_row_keeps_the_hint(service):
    assert service._page_country("other", "owner") == "other"


def test_profile_without_a_market_keeps_the_hint(service, db_session):
    _profile(db_session, "owner", None)
    assert service._page_country("other", "owner") == "other"


def test_another_users_market_is_never_used(service, db_session):
    _profile(db_session, "someone-else", "IN")
    assert service._page_country("other", "owner") == "other"
