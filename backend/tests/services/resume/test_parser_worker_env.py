"""The resume parse subprocess must not inherit the API's secrets."""

import asyncio
from pathlib import Path

import pytest

from app.services.resume import file_security
from app.services.resume.file_security import parse_resume_with_timeout, parser_worker_env

SECRETS = {
    "OPENAI_API_KEY": "sk-live-secret",
    "SUPABASE_SERVICE_ROLE_KEY": "service-role-secret",
    "STRIPE_SECRET_KEY": "sk_live_stripe",
    "AWS_SECRET_ACCESS_KEY": "aws-secret",
    "SQLALCHEMY_DATABASE_URI": "postgresql://user:real-password@db.example.com/prod",
    "DATABASE_URL": "postgresql://user:real-password@db.example.com/prod",
    "ENVIRONMENT": "production",
}
SIMPLE_DOCX = Path(__file__).parent.parent.parent / "fixtures/resumes/simple.docx"


@pytest.fixture
def secret_env(monkeypatch):
    for name, value in SECRETS.items():
        monkeypatch.setenv(name, value)


def test_worker_env_drops_secrets_and_keeps_what_python_needs(secret_env):
    env = parser_worker_env()

    assert not set(SECRETS) & set(env) - {"SQLALCHEMY_DATABASE_URI"}
    assert "real-password" not in " ".join(env.values())
    assert env["SQLALCHEMY_DATABASE_URI"] == "sqlite:///:memory:"
    assert env["PATH"]


def test_worker_env_carries_the_configured_parse_limits(monkeypatch):
    monkeypatch.setattr(file_security.settings, "MAX_PDF_PAGES", 7)

    assert parser_worker_env()["MAX_PDF_PAGES"] == "7"


def test_resume_parse_subprocess_is_started_with_the_minimal_env(secret_env, monkeypatch):
    seen: dict = {}
    real_exec = asyncio.create_subprocess_exec

    async def spy(*args, **kwargs):
        seen["env"] = kwargs.get("env")
        return await real_exec(*args, **kwargs)

    monkeypatch.setattr(asyncio, "create_subprocess_exec", spy)

    parsed = asyncio.run(parse_resume_with_timeout(SIMPLE_DOCX.read_bytes(), "simple.docx"))

    assert parsed.contact.name == "Test User"
    assert seen["env"] is not None
    assert "OPENAI_API_KEY" not in seen["env"]
    assert "real-password" not in " ".join(seen["env"].values())
