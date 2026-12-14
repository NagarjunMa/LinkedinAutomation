"""Paid-model endpoints reject oversized input (422) and cap per-user call rates (429)."""

import pytest

from app.api import ai_rate_limits
from app.core.rate_limiter import RateLimiter

MAX_JD_CHARS = 20_000


@pytest.fixture(autouse=True)
def fresh_limiter(monkeypatch):
    monkeypatch.setattr(ai_rate_limits, "_limiter", RateLimiter())


def test_jd_analysis_rejects_text_over_the_cap(client, auth_headers):
    response = client.post(
        "/api/v1/jd/analyze",
        json={"resume_document_id": "doc-1", "jd_text": "x" * (MAX_JD_CHARS + 1)},
        headers=auth_headers,
    )
    assert response.status_code == 422


def test_jd_analysis_accepts_text_at_the_cap(client, auth_headers):
    response = client.post(
        "/api/v1/jd/analyze",
        json={"resume_document_id": "doc-1", "jd_text": "x" * MAX_JD_CHARS},
        headers=auth_headers,
    )
    assert response.status_code != 422  # passes validation; the missing document is a 404


@pytest.mark.parametrize("field,value", [
    ("jd_context", "x" * (MAX_JD_CHARS + 1)),
    ("target_role", "x" * 201),
    ("country", "x" * 65),
])
def test_rewrite_rejects_oversized_inputs(client, auth_headers, field, value):
    body = {"target_role": "Backend Engineer", "country": "US", field: value}
    response = client.post("/api/v1/resumes/doc-1/rewrite/b1", json=body, headers=auth_headers)
    assert response.status_code == 422


def test_regenerate_options_is_limited_per_user(client, auth_headers):
    url = "/api/v1/jd/eval-1/bullets/b1/options"
    statuses = [client.post(url, headers=auth_headers).status_code for _ in range(11)]
    assert 429 not in statuses[:10]
    assert statuses[10] == 429


def test_rewrite_is_limited_per_user(client, auth_headers):
    url = "/api/v1/resumes/doc-1/rewrite/b1"
    body = {"target_role": "Backend Engineer"}
    statuses = [client.post(url, json=body, headers=auth_headers).status_code for _ in range(11)]
    assert 429 not in statuses[:10]
    assert statuses[10] == 429


def test_a_limited_response_says_when_to_retry(client, auth_headers):
    url = "/api/v1/jd/eval-1/bullets/b1/options"
    for _ in range(10):
        client.post(url, headers=auth_headers)
    limited = client.post(url, headers=auth_headers)
    assert limited.status_code == 429
    assert int(limited.headers["Retry-After"]) >= 1


def test_limits_are_per_operation_and_per_user():
    limiter = RateLimiter()
    assert all(ai_rate_limits.check_ai_rate_limit("u1", "jd_options", limiter=limiter) is None for _ in range(10))
    # Another operation and another user are unaffected by u1's exhausted budget.
    assert ai_rate_limits.check_ai_rate_limit("u1", "resume_rewrite", limiter=limiter) is None
    assert ai_rate_limits.check_ai_rate_limit("u2", "jd_options", limiter=limiter) is None
