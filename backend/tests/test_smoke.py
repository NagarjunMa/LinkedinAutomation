"""Phase-1 smoke tests: route registration verification (Task 20)."""
import os

import pytest
os.environ.setdefault("OPENAI_API_KEY", "test")

from fastapi.testclient import TestClient


def test_health_returns_200(client: TestClient):
    """GET /health must return 200 — basic liveness check."""
    resp = client.get("/health")
    assert resp.status_code == 200, f"/health returned {resp.status_code}: {resp.text}"
    assert "no-store" in resp.headers["cache-control"]


def test_health_failure_does_not_expose_database_details(client: TestClient, monkeypatch):
    from app import main as main_module

    def fail_connection():
        raise RuntimeError("postgresql://secret@internal.example/waitlist")

    monkeypatch.setattr(main_module.engine, "connect", fail_connection)

    resp = client.get("/health")

    assert resp.status_code == 503
    assert resp.json() == {
        "status": "unhealthy",
        "error": "Health check failed",
        "version": "1.0.0",
    }
    assert "internal.example" not in resp.text
    assert "no-store" in resp.headers["cache-control"]


def test_phase1_routes_registered_in_openapi(client: TestClient):
    """All three Phase-1 route paths must appear in /openapi.json."""
    resp = client.get("/openapi.json")
    assert resp.status_code == 200, f"/openapi.json returned {resp.status_code}"
    paths = resp.json()["paths"]

    assert "/api/v1/resumes/upload" in paths, (
        f"/api/v1/resumes/upload not found. Available paths: {sorted(paths)}"
    )
    assert "/api/v1/jd/analyze" in paths, (
        f"/api/v1/jd/analyze not found. Available paths: {sorted(paths)}"
    )
    assert "/api/v1/credits/balance" in paths, (
        f"/api/v1/credits/balance not found. Available paths: {sorted(paths)}"
    )


def test_phase2_export_routes_registered_in_openapi(client: TestClient):
    """Phase-2 export endpoints must appear in /openapi.json."""
    resp = client.get("/openapi.json")
    assert resp.status_code == 200
    paths = resp.json()["paths"]
    assert "/api/v1/exports" in paths, (
        f"/api/v1/exports not found. Available paths: {sorted(paths)}"
    )
    assert "/api/v1/exports/{export_id}" in paths, (
        f"/api/v1/exports/{{export_id}} not found. Available paths: {sorted(paths)}"
    )


def test_mvp_public_api_surface_excludes_unsupported_legacy_routes(client: TestClient):
    """Deprecated/demo routes must not be presented as launch-supported APIs."""
    resp = client.get("/openapi.json")
    assert resp.status_code == 200
    paths = resp.json()["paths"]

    unsupported_paths = {
        "/api/v1/jobs/extract-from-url",
        "/api/v1/jobs/extract-multiple-urls",
        "/api/v1/jobs/extraction-stats/{user_id}",
        "/api/v1/jobs/domain-info",
        "/api/v1/jobs/test-extraction",
        "/api/v1/jobs/scrape",
        "/api/v1/jobs/cleanup/stats",
        "/api/v1/jobs/cleanup/execute",
        "/api/v1/jobs/cleanup/execute-all",
        "/api/v1/profiles/upload-resume/{user_id}",
        "/api/v1/profiles/profile/{user_id}",
        "/api/v1/profiles/matches/{user_id}",
        "/api/v1/profiles/score-jobs/{user_id}",
        "/api/v1/profiles/parse-text/{user_id}",
        "/api/v1/profiles/users",
        "/api/v1/profiles/preferences/{user_id}",
        "/api/v1/profiles/trigger-scoring/{user_id}",
        "/api/v1/profiles/scoring-status/{user_id}",
        "/api/v1/profiles/clear-scores/{user_id}",
        "/api/v1/profiles/score-new-job/{job_id}",
    }

    assert unsupported_paths.isdisjoint(paths), (
        f"Unsupported legacy routes are still advertised: {sorted(unsupported_paths.intersection(paths))}"
    )


TRACKER_ROUTES = {
    "/api/v1/jobs/recent-applications": ["get"],
    "/api/v1/jobs/{job_id}": ["get"],
    "/api/v1/jobs/applications/{application_id}/submission": ["get", "put"],
}


def test_jobs_api_only_serves_the_applications_tracker(client: TestClient):
    """Job search was removed; only the read-side Applications tracker remains under /jobs."""
    paths = client.get("/openapi.json").json()["paths"]
    methods = {"get", "put", "post", "patch", "delete"}
    jobs = {
        path: sorted(method for method in operations if method in methods)
        for path, operations in paths.items() if path.startswith("/api/v1/jobs")
    }
    assert jobs == TRACKER_ROUTES


@pytest.mark.parametrize(("method", "path"), [
    ("GET", "/api/v1/jobs/"),
    ("POST", "/api/v1/jobs/"),
    ("GET", "/api/v1/jobs/counts"),
    ("GET", "/api/v1/jobs/stats"),
    ("POST", "/api/v1/jobs/scrape"),
    ("POST", "/api/v1/jobs/applications/1/apply"),
    ("GET", "/api/v1/jobs/cleanup/stats"),
    ("POST", "/api/v1/jobs/cleanup/execute"),
    ("POST", "/api/v1/jobs/cleanup/execute-all"),
    ("PUT", "/api/v1/jobs/1"),
    ("DELETE", "/api/v1/jobs/1"),
    ("PUT", "/api/v1/jobs/1/status"),
    ("PUT", "/api/v1/jobs/1/application-status"),
    ("POST", "/api/v1/jobs/extract-from-url"),
    ("GET", "/api/v1/jobs/applications/test-user-1"),
    ("PUT", "/api/v1/jobs/applications/1/status"),
])
def test_removed_job_search_routes_are_not_served(client: TestClient, method: str, path: str):
    """Hidden legacy routes must be gone too, not just absent from the schema.

    Single-segment paths such as /jobs/stats now reach the kept GET /jobs/{job_id}
    route, which rejects the non-numeric id with 422 before any handler runs.
    """
    assert client.request(method, path).status_code in {404, 405, 422}


def test_legacy_job_extraction_setting_is_retired():
    from app.core.config import Settings

    assert "ENABLE_LEGACY_JOB_EXTRACTION" not in Settings.model_fields
