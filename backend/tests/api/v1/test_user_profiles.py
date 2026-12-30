"""Profile and settings API behavior behind authenticated ownership boundaries."""

import json


def _profile_payload(**overrides):
    payload = {
        "full_name": "Test Candidate",
        "email": "candidate@example.com",
        "programming_languages": ["Python"],
        "desired_roles": ["Backend Engineer"],
        "preferred_locations": ["Remote"],
        "job_types": ["Full-time"],
    }
    payload.update(overrides)
    return payload


def test_profile_create_update_and_history(client, test_user_id):
    created = client.post(
        f"/api/v1/user-profiles/{test_user_id}",
        json=_profile_payload(),
    )

    assert created.status_code == 200, created.text
    assert created.json()["full_name"] == "Test Candidate"

    updated = client.put(
        f"/api/v1/user-profiles/{test_user_id}",
        json={
            "location": "New York, NY",
            "desired_roles": ["Platform Engineer"],
        },
    )

    assert updated.status_code == 200, updated.text
    assert updated.json()["location"] == "New York, NY"
    assert updated.json()["desired_roles"] == ["Platform Engineer"]

    history = client.get(
        f"/api/v1/user-profiles/{test_user_id}/change-history"
    )
    assert history.status_code == 200
    fields = {item["field_changed"] for item in history.json()}
    assert {"location", "desired_roles"}.issubset(fields)


def test_profile_update_missing_returns_stable_404(client, test_user_id):
    response = client.put(
        f"/api/v1/user-profiles/{test_user_id}",
        json={"location": "Remote"},
    )

    assert response.status_code == 404
    assert response.json()["detail"] == "Profile not found"


def test_settings_create_get_and_update_are_persistent(client, test_user_id):
    created = client.post(
        f"/api/v1/user-profiles/{test_user_id}/settings",
        json={
            "notification_frequency": "daily",
            "data_retention_days": 180,
            "analytics_enabled": "disabled",
        },
    )

    assert created.status_code == 200, created.text
    assert created.json()["notification_frequency"] == "daily"
    assert created.json()["data_retention_days"] == 180

    notifications = client.put(
        f"/api/v1/user-profiles/{test_user_id}/settings/notifications",
        json={"weekly_digest": False},
    )
    assert notifications.status_code == 200, notifications.text
    assert notifications.json()["email_notifications"]["weekly_digest"] is False
    assert notifications.json()["email_notifications"]["application_updates"] is True

    privacy = client.put(
        f"/api/v1/user-profiles/{test_user_id}/settings/privacy",
        json={"data_retention_days": 90, "analytics_enabled": "enabled"},
    )
    assert privacy.status_code == 200, privacy.text
    assert privacy.json()["data_retention_days"] == 90
    assert privacy.json()["analytics_enabled"] == "enabled"

    fetched = client.get(
        f"/api/v1/user-profiles/{test_user_id}/settings"
    )
    assert fetched.status_code == 200
    assert fetched.json()["data_retention_days"] == 90

    history = client.get(
        f"/api/v1/user-profiles/{test_user_id}/change-history"
    )
    fields = {item["field_changed"] for item in history.json()}
    assert "settings.email_notifications" in fields
    assert "settings.data_retention_days" in fields
    assert "settings.analytics_enabled" in fields


def test_settings_create_conflict_and_missing_update_are_stable(client, test_user_id):
    missing = client.put(
        f"/api/v1/user-profiles/{test_user_id}/settings/privacy",
        json={"data_retention_days": 90},
    )
    assert missing.status_code == 404
    assert missing.json()["detail"] == "Settings not found"

    first = client.post(
        f"/api/v1/user-profiles/{test_user_id}/settings",
        json={},
    )
    assert first.status_code == 200

    duplicate = client.post(
        f"/api/v1/user-profiles/{test_user_id}/settings",
        json={},
    )
    assert duplicate.status_code == 409
    assert duplicate.json()["detail"] == "Settings already exist"


def test_settings_routes_reject_another_user(client):
    response = client.get("/api/v1/user-profiles/another-user/settings")

    assert response.status_code == 403
    assert response.json()["detail"] == "User mismatch"


def test_preferences_save_and_return_the_target(client, test_user_id):
    saved = client.put(
        f"/api/v1/user-profiles/{test_user_id}/preferences",
        json={
            "desired_roles": ["Backend Engineer"],
            "target_market": "IN",
            "target_job_description": "  Build and run payment APIs.  ",
        },
    )
    assert saved.status_code == 200, saved.text
    assert saved.json()["target_market"] == "IN"
    assert saved.json()["target_job_description"] == "Build and run payment APIs."

    profile = client.get(f"/api/v1/user-profiles/{test_user_id}")
    assert profile.status_code == 200, profile.text
    assert profile.json()["target_market"] == "IN"
    assert profile.json()["target_job_description"] == "Build and run payment APIs."


def test_empty_job_description_clears_it(client, test_user_id):
    path = f"/api/v1/user-profiles/{test_user_id}/preferences"
    client.put(path, json={"target_job_description": "Something"})
    cleared = client.put(path, json={"target_job_description": "   "})
    assert cleared.status_code == 200, cleared.text
    assert cleared.json()["target_job_description"] is None


def test_over_long_job_description_and_unknown_market_are_rejected(client, test_user_id):
    path = f"/api/v1/user-profiles/{test_user_id}/preferences"
    assert client.put(path, json={"target_job_description": "x" * 6001}).status_code == 422
    assert client.put(path, json={"target_market": "FR"}).status_code == 422
    assert client.put(path, json={"target_job_description": "x" * 6000}).status_code == 200


def test_history_never_stores_the_job_description_text(client, test_user_id, db_session):
    from app.models import ProfileChangeHistory

    path = f"/api/v1/user-profiles/{test_user_id}/preferences"
    client.put(path, json={"desired_roles": ["Engineer"]})
    client.put(path, json={"target_job_description": "SECRET POSTING TEXT"})
    client.put(path, json={"target_job_description": "   "})
    rows = (
        db_session.query(ProfileChangeHistory)
        .filter_by(field_changed="target_job_description")
        .all()
    )
    # History values are JSON-encoded like every other field; ids are random, so compare unordered.
    changes = {(row.old_value and json.loads(row.old_value), json.loads(row.new_value)) for row in rows}
    assert changes == {(None, "(19 characters)"), ("(19 characters)", "(removed)")}


def test_first_save_with_a_job_description_writes_no_history_text(client, test_user_id, db_session):
    from app.models import ProfileChangeHistory

    path = f"/api/v1/user-profiles/{test_user_id}/preferences"
    saved = client.put(path, json={"target_market": "US", "target_job_description": "SECRET POSTING TEXT"})
    assert saved.status_code == 200, saved.text
    assert saved.json()["target_job_description"] == "SECRET POSTING TEXT"
    for row in db_session.query(ProfileChangeHistory).all():
        assert "SECRET" not in (row.old_value or "") + (row.new_value or "")


def _assert_marker_not_leaked(response, caplog, marker="SECRETPOSTING"):
    assert marker not in response.text
    for record in caplog.records:
        assert marker not in record.getMessage()
        assert marker not in repr(record.__dict__)


def test_rejected_over_long_job_description_is_not_echoed_or_logged(client, test_user_id, caplog):
    import logging

    caplog.set_level(logging.DEBUG)
    response = client.put(
        f"/api/v1/user-profiles/{test_user_id}/preferences",
        json={"target_job_description": "SECRETPOSTING" + "x" * 6000},
    )
    assert response.status_code == 422
    _assert_marker_not_leaked(response, caplog)


def test_whole_body_input_of_a_model_level_error_is_not_echoed_or_logged(client, test_user_id, caplog):
    import logging

    caplog.set_level(logging.DEBUG)
    # The salary rule fails on the whole body, so the error input is the dict holding the posting.
    response = client.put(
        f"/api/v1/user-profiles/{test_user_id}/preferences",
        json={"salary_range_min": 10, "target_job_description": "SECRETPOSTING" + "x" * 500},
    )
    assert response.status_code == 422
    _assert_marker_not_leaked(response, caplog)


def test_short_rejected_inputs_are_still_echoed(client, test_user_id):
    response = client.put(
        f"/api/v1/user-profiles/{test_user_id}/preferences", json={"target_market": "FR"}
    )
    assert response.status_code == 422
    assert "FR" in response.text


def test_stored_market_outside_the_known_set_does_not_break_reads(client, test_user_id, db_session):
    from app.models.job import UserProfile

    db_session.add(UserProfile(user_id=test_user_id, target_market="FR"))
    db_session.commit()
    assert client.get(f"/api/v1/user-profiles/{test_user_id}").status_code == 200
    assert client.put(
        f"/api/v1/user-profiles/{test_user_id}/preferences", json={"desired_roles": ["QA"]}
    ).status_code == 200


def test_explicit_null_job_description_clears_it_and_records_removal(client, test_user_id, db_session):
    from app.models import ProfileChangeHistory

    path = f"/api/v1/user-profiles/{test_user_id}/preferences"
    client.put(path, json={"target_job_description": "Something"})
    cleared = client.put(path, json={"target_job_description": None})
    assert cleared.status_code == 200, cleared.text
    assert cleared.json()["target_job_description"] is None
    rows = db_session.query(ProfileChangeHistory).filter_by(field_changed="target_job_description").all()
    assert ("(9 characters)", "(removed)") in {
        (r.old_value and json.loads(r.old_value), json.loads(r.new_value)) for r in rows
    }


def test_a_saved_job_description_always_fits_what_the_check_reads():
    from app.schemas.profile import MAX_TARGET_JD_CHARS
    from app.services.resume.evaluator import MAX_EVALUATOR_JD_CHARS

    # A larger stored limit would be cut silently by the evaluator.
    assert MAX_TARGET_JD_CHARS <= MAX_EVALUATOR_JD_CHARS


def test_redaction_helper_handles_nested_long_text():
    from app.core.error_handlers import _redact_long_text

    redacted = _redact_long_text({"a": ["short", "y" * 201], "b": {"c": "z" * 1000}, "n": 3})
    assert redacted == {"a": ["short", "(201 characters)"], "b": {"c": "(1,000 characters)"}, "n": 3}


# --- The Profile target is the one career target -------------------------------------------------

def _prefs(client, user_id, **body):
    return client.put(f"/api/v1/user-profiles/{user_id}/preferences", json=body)


def _targets(client):
    response = client.get("/api/v1/career/targets")
    assert response.status_code == 200, response.text
    return response.json()


def test_saving_the_profile_target_creates_one_career_target(client, test_user_id):
    saved = _prefs(
        client, test_user_id, desired_roles=["Backend Engineer"],
        target_seniority=" Senior ", target_priorities=["distributed systems", "payments"],
    )
    assert saved.status_code == 200, saved.text
    assert saved.json()["target_seniority"] == "Senior"
    assert saved.json()["target_priorities"] == ["distributed systems", "payments"]

    targets = _targets(client)
    assert [(t["role_family"], t["seniority"], t["desired_work"], t["status"]) for t in targets] == [
        ("Backend Engineer", "Senior", ["distributed systems", "payments"], "active"),
    ]
    assert saved.json()["career_target_id"] == targets[0]["target_id"]

    profile = client.get(f"/api/v1/user-profiles/{test_user_id}").json()
    assert profile["target_seniority"] == "Senior"
    assert profile["target_priorities"] == ["distributed systems", "payments"]
    assert profile["career_target_id"] == targets[0]["target_id"]


def _all_targets(db_session, user_id):
    from app.models.career import CareerTargetRow

    rows = db_session.query(CareerTargetRow).filter_by(user_id=user_id).all()
    return {row.id: (row.role_family, row.seniority, list(row.desired_work), row.status) for row in rows}


def test_new_priorities_update_the_same_career_target(client, test_user_id):
    first = _prefs(client, test_user_id, desired_roles=["Backend Engineer"], target_seniority="Senior").json()
    second = _prefs(client, test_user_id, target_priorities=["reliability"])
    assert second.status_code == 200, second.text
    # A change of letter case or spacing is the same role and level.
    third = _prefs(client, test_user_id, desired_roles=["backend  engineer"], target_seniority="senior")
    assert third.status_code == 200, third.text

    assert [(t["target_id"], t["role_family"], t["seniority"], t["desired_work"]) for t in _targets(client)] == [
        (first["career_target_id"], "backend  engineer", "senior", ["reliability"]),
    ]


def test_a_new_role_or_seniority_starts_a_new_target_and_keeps_the_old_one_for_saved_work(
    client, test_user_id, db_session,
):
    first = _prefs(
        client, test_user_id, desired_roles=["Backend Engineer"], target_seniority="Senior", target_priorities=["payments"],
    ).json()["career_target_id"]
    second = _prefs(client, test_user_id, desired_roles=["Product Manager", "SRE"])
    assert second.status_code == 200, second.text
    second_id = second.json()["career_target_id"]
    third_id = _prefs(client, test_user_id, target_seniority="Staff").json()["career_target_id"]

    assert len({first, second_id, third_id}) == 3
    # Saved checks and preparation point at the old ids, so the old rows keep what they were judged against.
    assert _all_targets(db_session, test_user_id) == {
        first: ("Backend Engineer", "Senior", ["payments"], "archived"),
        second_id: ("Product Manager", "Senior", ["payments"], "archived"),
        third_id: ("Product Manager", "Staff", ["payments"], "active"),
    }
    assert [t["target_id"] for t in _targets(client)] == [third_id]
    assert client.get(f"/api/v1/user-profiles/{test_user_id}").json()["career_target_id"] == third_id


def test_a_save_that_does_not_touch_the_target_leaves_it_alone(client, test_user_id, db_session):
    saved = _prefs(client, test_user_id, desired_roles=["Backend Engineer"], target_seniority="Senior").json()
    other = _prefs(client, test_user_id, target_market="IN", preferred_locations=["Pune"])
    assert other.status_code == 200, other.text
    assert other.json()["career_target_id"] == saved["career_target_id"]
    assert _all_targets(db_session, test_user_id) == {
        saved["career_target_id"]: ("Backend Engineer", "Senior", [], "active"),
    }


def test_the_only_target_made_before_is_adopted_instead_of_duplicated(client, test_user_id, db_session):
    old = client.post("/api/v1/career/targets", json={
        "role_family": "Backend Engineer", "seniority": "Mid", "desired_work": ["payments"],
    }).json()["target_id"]
    # The Profile shows it before any save.
    profile = client.get(f"/api/v1/user-profiles/{test_user_id}").json()
    assert (profile["target_seniority"], profile["target_priorities"]) == (None, [])  # no profile row yet

    saved = _prefs(client, test_user_id, desired_roles=["Backend Engineer"], target_priorities=["payments", "search"])
    assert saved.status_code == 200, saved.text
    assert saved.json()["career_target_id"] == old
    assert saved.json()["target_seniority"] == "Mid"
    assert _all_targets(db_session, test_user_id) == {
        old: ("Backend Engineer", "Mid", ["payments", "search"], "active"),
    }


def test_an_existing_profile_shows_the_only_target_made_before(client, test_user_id):
    _prefs(client, test_user_id, desired_roles=["Backend Engineer"])
    old = client.post("/api/v1/career/targets", json={"role_family": "Backend Engineer", "seniority": "Mid"}).json()
    profile = client.get(f"/api/v1/user-profiles/{test_user_id}").json()
    assert (profile["career_target_id"], profile["target_seniority"]) == (old["target_id"], "Mid")


def test_two_targets_made_before_are_not_adopted(client, test_user_id, db_session):
    for role in ("Data Engineer", "QA"):
        assert client.post("/api/v1/career/targets", json={"role_family": role, "seniority": "Mid"}).status_code == 201
    saved = _prefs(client, test_user_id, desired_roles=["Backend Engineer"], target_seniority="Senior")
    assert saved.status_code == 200, saved.text
    rows = _all_targets(db_session, test_user_id)
    assert sorted(row[0] for row in rows.values()) == ["Backend Engineer", "Data Engineer", "QA"]
    assert {row[3] for row in rows.values()} == {"active"}


def test_preferences_without_a_seniority_create_no_career_target(client, test_user_id):
    saved = _prefs(client, test_user_id, desired_roles=["Backend Engineer"], target_market="US")
    assert saved.status_code == 200, saved.text
    assert saved.json()["career_target_id"] is None
    assert saved.json()["target_seniority"] is None
    assert saved.json()["target_priorities"] == []
    assert _targets(client) == []


def test_a_seniority_without_a_target_role_is_rejected_and_nothing_is_saved(client, test_user_id):
    rejected = _prefs(client, test_user_id, target_seniority="Senior", target_market="IN")
    assert rejected.status_code == 422, rejected.text
    assert _targets(client) == []
    assert client.get(f"/api/v1/user-profiles/{test_user_id}").json()["target_market"] is None


def test_priorities_without_a_seniority_are_rejected(client, test_user_id):
    rejected = _prefs(client, test_user_id, desired_roles=["Backend Engineer"], target_priorities=["payments"])
    assert rejected.status_code == 422, rejected.text
    assert _targets(client) == []


def test_target_limits_match_the_career_target_contract(client, test_user_id):
    role = {"desired_roles": ["Backend Engineer"]}
    assert _prefs(client, test_user_id, **role, target_seniority="x" * 201).status_code == 422
    assert _prefs(client, test_user_id, **role, target_seniority="Senior", target_priorities=["p"] * 21).status_code == 422
    assert _prefs(client, test_user_id, desired_roles=["r" * 201], target_seniority="Senior").status_code == 422
    assert _targets(client) == []


def test_a_role_edited_on_the_profile_form_reaches_the_career_target(client, test_user_id):
    client.post(f"/api/v1/user-profiles/{test_user_id}", json=_profile_payload())
    _prefs(client, test_user_id, target_seniority="Senior")
    updated = client.put(f"/api/v1/user-profiles/{test_user_id}", json={"desired_roles": ["Staff Engineer"]})
    assert updated.status_code == 200, updated.text
    assert updated.json()["target_seniority"] == "Senior"
    assert [(t["role_family"], t["seniority"]) for t in _targets(client)] == [("Staff Engineer", "Senior")]
    assert updated.json()["career_target_id"] == _targets(client)[0]["target_id"]


def test_clearing_the_role_keeps_the_saved_career_target(client, test_user_id):
    _prefs(client, test_user_id, desired_roles=["Backend Engineer"], target_seniority="Senior")
    assert _prefs(client, test_user_id, desired_roles=[]).status_code == 200
    assert [t["role_family"] for t in _targets(client)] == ["Backend Engineer"]


def test_the_career_target_id_cannot_be_chosen_by_the_caller(client, test_user_id):
    rejected = _prefs(client, test_user_id, desired_roles=["QA"], target_seniority="Mid", career_target_id="mine")
    assert rejected.status_code == 422, rejected.text
    assert _targets(client) == []


def test_target_changes_are_recorded_in_history(client, test_user_id, db_session):
    from app.models import ProfileChangeHistory

    _prefs(client, test_user_id, desired_roles=["Backend Engineer"])
    _prefs(client, test_user_id, target_seniority="Senior")
    rows = db_session.query(ProfileChangeHistory).filter_by(field_changed="target_seniority").all()
    assert [(row.old_value, json.loads(row.new_value)) for row in rows] == [(None, "Senior")]


def test_work_family_saves_reads_back_and_clears(client, test_user_id):
    path = f"/api/v1/user-profiles/{test_user_id}/preferences"
    saved = client.put(path, json={"work_family": "supply_chain"})
    assert saved.status_code == 200, saved.text
    assert saved.json()["work_family"] == "supply_chain"
    assert client.get(f"/api/v1/user-profiles/{test_user_id}").json()["work_family"] == "supply_chain"

    cleared = client.put(path, json={"work_family": None})
    assert cleared.status_code == 200, cleared.text
    assert cleared.json()["work_family"] is None


def test_unknown_work_family_is_rejected(client, test_user_id):
    path = f"/api/v1/user-profiles/{test_user_id}/preferences"
    assert client.put(path, json={"work_family": "marketing"}).status_code == 422


def test_stored_work_family_outside_the_known_set_does_not_break_reads(client, test_user_id, db_session):
    from app.models.job import UserProfile

    db_session.add(UserProfile(user_id=test_user_id, work_family="marketing"))
    db_session.commit()
    assert client.get(f"/api/v1/user-profiles/{test_user_id}").status_code == 200
    assert client.put(
        f"/api/v1/user-profiles/{test_user_id}/preferences", json={"desired_roles": ["QA"]}
    ).status_code == 200
