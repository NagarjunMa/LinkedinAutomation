"""evaluate() runs the file check before paying for a model call, and treats a busy worker as retryable."""

from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

import pytest

from app.application.errors import ExternalServiceError
from app.services.resume.ats_simulator import ATSResult
from app.services.resume.file_security import ResumeFileError, ResumeParseCapacityError, ResumeParseTimeoutError
from tests.application.test_resume_versions import workflow  # noqa: F401  (shared fixture)


@pytest.mark.asyncio
@pytest.mark.parametrize("failure", [ResumeParseCapacityError("busy"), ResumeParseTimeoutError("slow"), ResumeFileError("bad")])
async def test_a_failed_file_check_never_reaches_the_paid_model_call(workflow, monkeypatch, failure):  # noqa: F811
    monkeypatch.setattr("app.application.resume_service.simulate_ats_isolated", AsyncMock(side_effect=failure))
    with pytest.raises(ExternalServiceError):
        await workflow.service.evaluate("doc-1", "Engineer", "owner")
    workflow.evaluator.assert_not_called()


@pytest.fixture
def grounded(workflow, monkeypatch):  # noqa: F811
    monkeypatch.setattr("app.application.resume_service.career_cipher",
                        lambda **_: SimpleNamespace(encrypt=lambda data: b"sealed"))
    monkeypatch.setattr("app.application.resume_service.project_resume_review",
                        Mock(return_value=SimpleNamespace(
                            model_dump_json=lambda: "{}", model_dump=lambda: {})))
    return workflow


@pytest.mark.asyncio
@pytest.mark.parametrize("failure", [ResumeParseCapacityError("busy"), ResumeParseTimeoutError("slow")])
async def test_a_busy_worker_is_not_recorded_as_an_unreadable_file(grounded, monkeypatch, failure):
    monkeypatch.setattr("app.application.resume_service.simulate_ats_isolated", AsyncMock(side_effect=failure))
    with pytest.raises(ExternalServiceError):
        await grounded.service.evaluate("doc-1", "Engineer", "owner", grounded_review=True)
    grounded.service.resumes.add_evaluation.assert_not_called()


@pytest.mark.asyncio
async def test_a_genuinely_unreadable_file_still_falls_back_for_grounded_reviews(grounded, monkeypatch):
    monkeypatch.setattr("app.application.resume_service.simulate_ats_isolated",
                        AsyncMock(side_effect=ResumeFileError("Resume could not be analyzed")))
    result = await grounded.service.evaluate("doc-1", "Engineer", "owner", grounded_review=True)
    assert result["ats_parseability"] == 0


@pytest.mark.asyncio
async def test_storage_download_does_not_block_the_event_loop(workflow, monkeypatch):  # noqa: F811
    import asyncio, time

    ticks = 0

    async def ticker():
        nonlocal ticks
        while True:
            await asyncio.sleep(0.005)
            ticks += 1

    storage = Mock()
    storage.download.side_effect = lambda _path: time.sleep(0.2) or b"%PDF"
    monkeypatch.setattr("app.application.resume_service.get_storage", lambda: storage)
    monkeypatch.setattr("app.application.resume_service.simulate_ats_isolated",
                        AsyncMock(return_value=ATSResult(parseability_score=90, raw_text="", format_issues=[])))
    task = asyncio.create_task(ticker())
    try:
        await workflow.service.evaluate("doc-1", "Engineer", "owner")
    finally:
        task.cancel()
    assert ticks >= 10  # a blocking download would leave the loop frozen for the whole 0.2 s
