"""Behavior and ownership regressions for the read-side Applications tracker API."""

from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient

from app.models.job import JobApplication, JobListing


def _shared_job(db_session):
    job = JobListing(title="Platform Engineer", company="Acme", source="test")
    db_session.add(job)
    db_session.flush()
    current = JobApplication(
        user_id="test-user-1",
        job_id=job.id,
        application_status="interested",
        application_source="test",
    )
    other = JobApplication(
        user_id="other-user",
        job_id=job.id,
        application_status="rejected",
        application_source="test",
    )
    db_session.add_all([current, other])
    db_session.commit()
    return job, current, other


def test_job_details_project_the_current_users_application(client: TestClient, db_session):
    job, _, _ = _shared_job(db_session)

    response = client.get(f"/api/v1/jobs/{job.id}")

    assert response.status_code == 200
    payload = response.json()
    assert payload["id"] == job.id
    assert payload["applied"] is False
    assert payload["application_status"] == "interested"


def test_recent_applications_use_owned_application_state(client: TestClient, db_session):
    now = datetime.now(timezone.utc)
    job = JobListing(
        title="Recent Engineer",
        company="Prism",
        source="test",
        extracted_date=now - timedelta(days=1),
    )
    db_session.add(job)
    db_session.flush()
    db_session.add(
        JobApplication(
            user_id="test-user-1",
            job_id=job.id,
            application_status="applied",
            application_source="manual",
            application_date=now,
        )
    )
    db_session.commit()

    recent = client.get("/api/v1/jobs/recent-applications", params={"limit": 1})

    assert recent.status_code == 200
    assert recent.json()[0]["id"] == job.id
    assert recent.json()[0]["status"] == "Applied"


def test_job_details_show_the_owners_application_context(client: TestClient, db_session):
    job, current, other = _shared_job(db_session)
    job.application_context = "legacy shared value"
    current.extraction_metadata = {"application_context": "Strong platform match"}
    other.extraction_metadata = {"application_context": "other user's context"}
    db_session.commit()

    detail = client.get(f"/api/v1/jobs/{job.id}")

    assert detail.status_code == 200
    assert detail.json()["application_context"] == "Strong platform match"
