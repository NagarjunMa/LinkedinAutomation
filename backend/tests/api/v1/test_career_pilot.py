from types import SimpleNamespace

import pytest
from fastapi import FastAPI, Header, HTTPException
from fastapi.testclient import TestClient

from app.api.v1.api import api_router
from app.core.auth import get_current_user_id
from app.db.session import get_db


PILOT = "/api/v1/career/pilot"
A = {"X-Test-Account": "account-a"}
B = {"X-Test-Account": "account-b"}


class PilotStore:
    def __init__(self):
        self.rows = {}

    def get_bind(self):
        return SimpleNamespace(dialect=SimpleNamespace(name="postgresql"))

    def connection(self):
        return SimpleNamespace(
            connection=SimpleNamespace(dbapi_connection=SimpleNamespace(autocommit=False)),
            get_isolation_level=lambda: "READ COMMITTED",
        )

    def scalar(self, query):
        assert "FOR UPDATE" in str(query)
        owner, = query.compile().params.values()
        return owner if owner in {"account-a", "account-b"} else None

    def get(self, model, owner, **_kwargs):
        return self.rows.get(owner)

    def add(self, participant):
        assert participant.user_id not in self.rows
        self.rows[participant.user_id] = participant

    def commit(self):
        pass


@pytest.fixture
def pilot():
    store = PilotStore()
    app = FastAPI()
    app.include_router(api_router, prefix="/api/v1")

    def owner(x_test_account: str | None = Header(None)):
        if x_test_account is None:
            raise HTTPException(401)
        return x_test_account

    app.dependency_overrides[get_current_user_id] = owner
    app.dependency_overrides[get_db] = lambda: store
    return TestClient(app), store


def patch(client, headers, revision, action, **data):
    return client.patch(PILOT, headers=headers, json={"revision": revision, "action": action, **data})


def test_opt_in_feedback_delete_and_revoke_are_independent(pilot):
    client, store = pilot
    initial = client.get(PILOT, headers=A)
    assert initial.status_code == 200
    assert initial.headers["cache-control"] == "no-store"
    initial = initial.json()
    assert initial["revision"] is None and initial["consented_at"] is None and initial["reason"] is None
    assert patch(client, A, None, "save_feedback", reason="too_vague").status_code == 403

    notice_version = initial["notice_version"]
    accepted = patch(client, A, None, "opt_in", accepted=True, notice_version=notice_version)
    assert accepted.status_code == 200
    accepted = accepted.json()
    assert accepted["consented_at"] and accepted["revision"]
    assert client.get(PILOT, headers=B).json() == initial

    response = patch(client, A, accepted["revision"], "save_feedback", reason="too_vague")
    assert response.status_code == 200
    saved = response.json()
    assert saved["reason"] == "too_vague"
    assert patch(client, B, saved["revision"], "delete_feedback").status_code == 409
    assert client.get(PILOT, headers=A).json() == saved

    response = patch(client, A, saved["revision"], "delete_feedback")
    assert response.status_code == 200
    deleted = response.json()
    assert deleted["reason"] is None and deleted["consented_at"] == accepted["consented_at"]
    assert patch(client, A, saved["revision"], "save_feedback", reason="too_vague").status_code == 409
    assert patch(client, A, deleted["revision"], "delete_feedback").json() == deleted

    saved = patch(client, A, deleted["revision"], "save_feedback", reason="too_personal").json()
    response = patch(client, A, saved["revision"], "revoke")
    assert response.status_code == 200
    revoked = response.json()
    assert revoked["consented_at"] is None and revoked["reason"] is None
    assert store.rows["account-a"].notice_version is None
    assert patch(client, A, None, "opt_in", accepted=True, notice_version=notice_version).status_code == 409
    assert patch(client, A, revoked["revision"], "save_feedback", reason="too_vague").status_code == 403
    reenrolled = patch(client, A, revoked["revision"], "opt_in", accepted=True, notice_version=notice_version).json()
    assert reenrolled["consented_at"] and reenrolled["reason"] is None
    assert client.get(PILOT, headers=B).json() == initial


def test_pilot_requires_authentication_and_a_closed_payload(pilot):
    client, store = pilot
    assert client.get(PILOT).status_code == 401
    initial = client.get(PILOT, headers=A).json()
    for accepted in (False, 1, "true"):
        assert patch(client, A, None, "opt_in", accepted=accepted,
                     notice_version=initial["notice_version"]).status_code == 422
    assert patch(client, A, None, "opt_in", accepted=True, notice_version="old").status_code == 422
    assert patch(client, A, None, "save_feedback", reason="arbitrary text").status_code == 422
    assert patch(client, A, None, "save_feedback", reason="too_vague", user_id="account-b").status_code == 422
    assert not store.rows


def test_pilot_middleware_redacts_invalid_input_and_bounds_streamed_bodies(monkeypatch):
    from app.main import app

    store = PilotStore()
    monkeypatch.setitem(app.dependency_overrides, get_current_user_id, lambda: "account-a")
    monkeypatch.setitem(app.dependency_overrides, get_db, lambda: store)
    client = TestClient(app)
    invalid = client.patch(PILOT, json={"action": "invalid", "body": "private-sentinel"})
    assert invalid.status_code == 422
    assert "private-sentinel" not in invalid.text
    assert invalid.json()["code"] == "invalid_request"
    assert invalid.json()["request_id"] == invalid.headers["x-request-id"]
    assert invalid.headers["cache-control"] == "no-store"

    oversized = client.patch(PILOT, content=iter([b"x" * 700, b"y" * 700]),
                             headers={"content-type": "application/json"})
    assert oversized.status_code == 413
    assert oversized.json()["code"] == "request_too_large"
    assert oversized.headers["cache-control"] == "no-store"
    assert not store.rows

    notice = client.get(PILOT).json()
    accepted = patch(client, {}, None, "opt_in", accepted=True, notice_version=notice["notice_version"])
    assert accepted.status_code == 200 and accepted.json()["consented_at"]
    assert accepted.headers["cache-control"] == "no-store"
