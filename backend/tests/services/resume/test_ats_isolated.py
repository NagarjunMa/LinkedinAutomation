"""The ATS check parses untrusted files, so it runs in the killable worker, never in the API process."""

import asyncio
import json
from pathlib import Path

import pytest

from app.core.config import settings
from app.services.resume import ats_worker
from app.services.resume.ats_isolated import simulate_ats_isolated
from app.services.resume.ats_simulator import simulate_ats
from app.services.resume.file_security import ResumeFileError, ResumeParseTimeoutError

FIXTURES = Path(__file__).resolve().parents[2] / "fixtures" / "resumes"


@pytest.mark.asyncio
@pytest.mark.parametrize("name", ["simple.pdf", "simple.docx"])
async def test_isolated_result_matches_the_in_process_check(name):
    content = (FIXTURES / name).read_bytes()
    isolated = await simulate_ats_isolated(content, name)
    assert isolated == simulate_ats(content, name)


@pytest.mark.asyncio
async def test_a_corrupt_file_fails_with_a_stable_error_not_an_internal_one():
    with pytest.raises(ResumeFileError):
        await simulate_ats_isolated(b"%PDF-1.4 not really a pdf", "resume.pdf")


@pytest.mark.asyncio
async def test_a_hung_check_is_killed_by_the_worker_timeout(monkeypatch):
    monkeypatch.setattr(settings, "RESUME_PARSE_TIMEOUT_SECONDS", 0.001)
    with pytest.raises(ResumeParseTimeoutError):
        await simulate_ats_isolated(b"%PDF-1.4", "resume.pdf")


@pytest.mark.asyncio
async def test_the_event_loop_stays_responsive_while_the_check_runs():
    content = (FIXTURES / "simple.pdf").read_bytes()
    ticks = 0

    async def ticker():
        nonlocal ticks
        while True:
            await asyncio.sleep(0.001)
            ticks += 1

    task = asyncio.create_task(ticker())
    try:
        await simulate_ats_isolated(content, "simple.pdf")
    finally:
        task.cancel()
    assert ticks > 0


def test_worker_serializes_a_result(monkeypatch, capsys):
    import io, sys
    monkeypatch.setattr(sys, "argv", ["ats_worker", "resume.pdf"])
    monkeypatch.setattr(sys, "stdin", type("S", (), {"buffer": io.BytesIO((FIXTURES / "simple.pdf").read_bytes())})())
    assert ats_worker.main() == 0
    payload = json.loads(capsys.readouterr().out)
    assert payload["ok"] is True and "parseability_score" in payload["ats"]


def test_worker_reports_unreadable_input_without_leaking_detail(monkeypatch, capsys):
    import io, sys
    monkeypatch.setattr(sys, "argv", ["ats_worker", "resume.pdf"])
    monkeypatch.setattr(sys, "stdin", type("S", (), {"buffer": io.BytesIO(b"private-bytes")})())
    assert ats_worker.main() != 0
    payload = json.loads(capsys.readouterr().out)
    assert payload["ok"] is False and "private" not in json.dumps(payload)
