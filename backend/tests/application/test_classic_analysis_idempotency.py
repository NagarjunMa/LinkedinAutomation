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


async def test_no_database_transaction_is_held_while_the_model_works(analysis, db_session):
    run, provider = analysis
    succeed, held = provider.side_effect, []

    def observed(*args):
        held.append(db_session.in_transaction())
        return succeed(*args)

    provider.side_effect = observed
    await run()

    assert held == [False]


async def test_an_interrupted_analysis_blocks_an_immediate_repeat_then_resumes_on_its_debit(
    analysis, db_session, test_user_id, monkeypatch,
):
    from datetime import datetime, timedelta, timezone
    from app.application.errors import ResourceBusyError
    from app.models.credit_ledger import CreditLedger

    run, provider = analysis
    succeed = provider.side_effect
    # A process that dies mid-analysis never settles: the debit stays, marked with its reservation.
    monkeypatch.setattr(JDTailoringApplicationService, "_settle_analysis_failure", staticmethod(lambda *_: None))
    provider.side_effect = ConnectionError("process died")
    with pytest.raises(ConnectionError):
        await run()
    assert get_balance(db_session, test_user_id) == 2

    # The same request right away is treated as still running: no second model call, no second charge.
    provider.side_effect = succeed
    with pytest.raises(ResourceBusyError):
        await run()
    assert provider.await_count == 1
    assert get_balance(db_session, test_user_id) == 2

    # Once the running window has passed, the repeat finishes the job on the debit already taken.
    db_session.rollback()
    entry = db_session.scalar(select(CreditLedger).where(CreditLedger.external_ref.is_not(None)))
    entry.created_at = datetime.now(timezone.utc) - timedelta(hours=1)
    db_session.commit()
    result = await run()
    assert result["diff_plan"] == {"match_score": 75}
    assert get_balance(db_session, test_user_id) == 2
    assert _saved(db_session) == 1


async def test_an_overtaken_attempt_cannot_refund_the_charge_of_the_one_that_finishes(
    analysis, db_session, test_user_id, monkeypatch,
):
    """A slow first attempt outlives its running window; a second resumes on the debit and succeeds."""
    import asyncio
    from datetime import datetime, timedelta, timezone
    from sqlalchemy.orm import Session
    from app.models.credit_ledger import CreditLedger

    run, provider = analysis
    succeed = provider.side_effect
    bind = db_session.get_bind()
    second_running, first_failed = asyncio.Event(), asyncio.Event()
    other_session = Session(bind)
    other = JDTailoringApplicationService(other_session)
    state = {}

    async def second_model_call(*args):
        second_running.set()
        await first_failed.wait()
        return succeed(*args)

    monkeypatch.setattr(other, "_analyze_document", second_model_call)

    async def first_model_call(*_):
        with Session(bind) as clock:  # the running window passes while the first attempt is still working
            entry = clock.scalar(select(CreditLedger).where(CreditLedger.external_ref.is_not(None)))
            entry.created_at = datetime.now(timezone.utc) - timedelta(hours=1)
            clock.commit()
        state["second"] = asyncio.create_task(
            other.analyze(resume_document_id="doc", jd_text=JD, user_id=test_user_id))
        await second_running.wait()
        raise ConnectionError("first attempt failed late")

    provider.side_effect = first_model_call
    try:
        with pytest.raises(ConnectionError):
            await run()
        first_failed.set()
        result = await state["second"]
    finally:
        other_session.close()

    assert result["diff_plan"] == {"match_score": 75}
    db_session.rollback()
    assert _saved(db_session) == 1
    assert get_balance(db_session, test_user_id) == 2  # one charge stands for the one saved result


def test_the_running_window_covers_every_retry_of_both_model_calls():
    from datetime import datetime, timedelta, timezone
    from app.application.jd_service import _analysis_in_flight
    from app.core.config import settings

    slowest = 3 * (settings.OPENAI_REQUEST_TIMEOUT_SECONDS + settings.OPENAI_TAILOR_TIMEOUT_SECONDS)
    now = datetime.now(timezone.utc)
    assert _analysis_in_flight(now - timedelta(seconds=slowest))
    assert _analysis_in_flight((now - timedelta(seconds=slowest)).replace(tzinfo=None))  # SQLite stores naive UTC
    assert not _analysis_in_flight(now - timedelta(seconds=slowest + 120))
    assert not _analysis_in_flight(None)


async def test_an_attempt_cannot_outlive_its_running_window(analysis, db_session, test_user_id, monkeypatch):
    """Otherwise a later attempt could take over the debit while this one still saves a result."""
    import asyncio
    from app.application.errors import ExternalServiceError
    from app.core.config import settings

    run, provider = analysis
    monkeypatch.setattr(settings, "OPENAI_REQUEST_TIMEOUT_SECONDS", 0.01)
    monkeypatch.setattr(settings, "OPENAI_TAILOR_TIMEOUT_SECONDS", 0.01)

    async def never_finishes(*_):
        await asyncio.sleep(30)

    provider.side_effect = never_finishes
    with pytest.raises(ExternalServiceError):
        await run()

    db_session.rollback()
    assert get_balance(db_session, test_user_id) == 4  # refunded
    assert _saved(db_session) == 0
