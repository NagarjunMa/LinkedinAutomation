import json

import httpx
import pytest
from fastapi import FastAPI, HTTPException, Request

from app.api.v1.endpoints import career_targets
from app.main import app as api_app
from app.middleware.security import RequestValidationMiddleware
from app.schemas.career.sources import CareerTarget


def _app() -> FastAPI:
    app = FastAPI()
    app.add_middleware(
        RequestValidationMiddleware,
        max_request_size=50 * 1024 * 1024,
        route_size_limits={"/api/v1/waitlist": 8 * 1024},
        streamed_body_paths=["/api/v1/waitlist"],
        blocked_user_agents=[],
        require_user_agent=False,
    )

    @app.post("/api/v1/waitlist")
    async def waitlist(request: Request):
        body = await request.body()
        return {"bytes_received": len(body)}

    return app


async def _chunked_body(size: int):
    yield b"x" * size


@pytest.mark.asyncio
async def test_chunked_body_over_route_limit_is_rejected():
    transport = httpx.ASGITransport(app=_app())
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        response = await client.post(
            "/api/v1/waitlist",
            content=_chunked_body(9_000),
            headers={"Content-Type": "application/octet-stream"},
        )

    assert response.status_code == 413
    assert response.json()["max_size"] == 8 * 1024


@pytest.mark.asyncio
async def test_accepted_chunked_body_is_replayed_to_endpoint():
    transport = httpx.ASGITransport(app=_app())
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        response = await client.post(
            "/api/v1/waitlist",
            content=_chunked_body(8_000),
            headers={"Content-Type": "application/octet-stream"},
        )

    assert response.status_code == 200
    assert response.json() == {"bytes_received": 8_000}


@pytest.mark.asyncio
@pytest.mark.parametrize("path", ["/api/v1/career/targets", "/api/v1/career/targets/target/preparation/evaluation"])
@pytest.mark.parametrize("streamed", [False, True])
async def test_career_target_body_limit_precedes_authentication(monkeypatch, path, streamed):
    auth_calls = 0
    chunks_sent = 0

    def deny():
        nonlocal auth_calls
        auth_calls += 1
        raise HTTPException(status_code=401)

    async def chunks():
        nonlocal chunks_sent
        for part in (b" " * (64 * 1024), b" " * (64 * 1024), b" ", b"{}"):
            chunks_sent += 1
            yield part

    monkeypatch.setitem(api_app.dependency_overrides, career_targets.get_current_user_id, deny)
    transport = httpx.ASGITransport(app=api_app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        response = await client.post(
            path,
            content=chunks() if streamed else b" " * (128 * 1024) + b"{}",
            headers={"Content-Type": "application/json"},
        )

    assert response.status_code == 413
    assert response.json()["code"] == "request_too_large"
    assert response.json()["request_id"] == response.headers["X-Request-ID"]
    assert response.headers["Cache-Control"] == "no-store"
    assert auth_calls == 0
    if streamed:
        assert chunks_sent == 3


@pytest.mark.asyncio
async def test_career_target_accepts_largest_supported_fields_as_escaped_json(monkeypatch):
    label = "🧪" * 200
    data = {
        "role_family": label, "seniority": label, "location": label,
        "job_description": {"source_id": "r" * 128, "source_version": 2_147_483_647},
        "desired_work": [label] * 20, "exclusions": [label] * 20,
    }
    body = json.dumps(data, ensure_ascii=True).encode()

    async def chunks():
        for offset in range(0, len(body), 4096):
            yield body[offset:offset + 4096]

    def create_target(service, target):
        assert target.model_dump() == data
        return CareerTarget(
            schema_version=1, target_id="target", owner_id="synthetic-owner", status="active", **target.model_dump(),
        )

    monkeypatch.setitem(api_app.dependency_overrides, career_targets.get_current_user_id, lambda: "synthetic-owner")
    monkeypatch.setitem(api_app.dependency_overrides, career_targets.get_db, object)
    monkeypatch.setattr(career_targets.CareerApplicationService, "create_target", create_target)
    transport = httpx.ASGITransport(app=api_app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        response = await client.post(
            "/api/v1/career/targets", content=chunks(), headers={"Content-Type": "application/json"},
        )

    assert response.status_code == 201
    assert response.json()["desired_work"] == data["desired_work"]
