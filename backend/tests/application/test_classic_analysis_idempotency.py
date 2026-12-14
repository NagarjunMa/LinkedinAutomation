"""A repeated or interrupted classic JD analysis is charged exactly once."""
import uuid
from unittest.mock import AsyncMock

import pytest
from sqlalchemy import func, select

from app.application.errors import OperationRejectedError
from app.application.jd_service import JDTailoringApplicationService
from app.models.jd_evaluation import JDEvaluation
from app.models.resume_document import ResumeDocument
from app.services.credits.ledger import get_balance, grant_monthly

JD = "Synthetic senior Python role. Requires five years of Python and FastAPI."


@pytest.fixture
def analysis(db_session, test_user_id, monkeypatch):
    document = ResumeDocument(id="doc", user_id=test_user_id, original_filename="fixture.pdf",
                              file_path="fixture", file_type="pdf", raw_text="", parsed_json={},
                              storage_status="ready")
    db_session.add(document)
    grant_monthly(db_session, test_user_id, 4)
    db_session.commit()
    service = JDTailoringApplicationService(db_session)

    def analyzed(_document, jd_text, user_id):
        return JDEvaluation(id=str(uuid.uuid4()), user_id=user_id, resume_document_id="doc", jd_text=jd_text,
                            extracted_requirements={"must_have": []}, diff_plan={"match_score": 75}, match_score=75)

    provider = AsyncMock(side_effect=analyzed)
    monkeypatch.setattr(service, "_analyze_document", provider)

    async def run(jd_text=JD):
        return await service.analyze(resume_document_id="doc", jd_text=jd_text, user_id=test_user_id)

    return run, provider


def _saved(db_session) -> int:
    return db_session.scalar(select(func.count()).select_from(JDEvaluation))


async def test_repeating_the_same_analysis_returns_the_saved_one_without_charging(analysis, db_session, test_user_id):
    run, provider = analysis

    first = await run()
    second = await run()

    assert second == first
    assert first["diff_plan"] == {"match_score": 75}
    assert provider.await_count == 1
    assert get_balance(db_session, test_user_id) == 2
    assert _saved(db_session) == 1


async def test_a_different_job_description_is_a_new_paid_analysis(analysis, db_session, test_user_id):
    run, provider = analysis

    first = await run()
    other = await run(JD + " Kubernetes is a plus.")

    assert other["jd_evaluation_id"] != first["jd_evaluation_id"]
    assert provider.await_count == 2
    assert get_balance(db_session, test_user_id) == 0


async def test_lost_commit_acknowledgment_keeps_one_charge_and_one_result(analysis, db_session, test_user_id, monkeypatch):
    run, provider = analysis
    commit = db_session.commit

    def acknowledged_late():
        commit()
        raise ConnectionError("Injected lost acknowledgment")

    with monkeypatch.context() as fault:
        fault.setattr(db_session, "commit", acknowledged_late)
        with pytest.raises(ConnectionError):
            await run()

    # The analysis was saved, so the charge stands and the retry is free.
    assert get_balance(db_session, test_user_id) == 2
    retried = await run()
    assert retried["diff_plan"] == {"match_score": 75}
    assert provider.await_count == 1
    assert get_balance(db_session, test_user_id) == 2
    assert _saved(db_session) == 1


async def test_failed_analysis_is_refunded_and_the_retry_is_charged_once(analysis, db_session, test_user_id):
    run, provider = analysis
    succeed = provider.side_effect
    provider.side_effect = OperationRejectedError("Tailor rejected: synthetic")

    with pytest.raises(OperationRejectedError):
        await run()
    assert get_balance(db_session, test_user_id) == 4
    assert _saved(db_session) == 0

    provider.side_effect = succeed
    await run()
    assert get_balance(db_session, test_user_id) == 2
    assert _saved(db_session) == 1
