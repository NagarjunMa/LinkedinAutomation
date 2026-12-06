"""Retry a lost commit acknowledgment without keeping an extra debit."""
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from sqlalchemy.orm import Session

from app.application.jd_service import JDTailoringApplicationService
from app.application.resume_service import ResumeApplicationService
from app.models.jd_evaluation import JDEvaluation
from app.models.resume_document import ResumeDocument
from app.services.credits.ledger import get_balance, grant_monthly


@pytest.mark.asyncio
@pytest.mark.parametrize("failure", ["before_result", "after_result", "after_debit"])
async def test_retry_after_uncertain_analysis_commit(db_session, test_user_id, monkeypatch, failure):
    committed = failure == "after_result"
    document = ResumeDocument(id="doc", user_id=test_user_id, original_filename="fixture.pdf",
                              file_path="fixture", file_type="pdf", raw_text="", parsed_json={})
    db_session.add(document)
    grant_monthly(db_session, test_user_id, 2)
    db_session.commit()
    service = JDTailoringApplicationService(db_session)
    context = dict(document_id="doc", target_id="target", resume_version_id=None,
                   review_id="review", user_id=test_user_id)
    monkeypatch.setattr(service, "_saved_job", lambda *_: (document, None, "fixture JD"))
    monkeypatch.setattr(ResumeApplicationService, "get_grounded_review",
                        lambda *_: SimpleNamespace(target_id="target", resume_version_id=None))
    monkeypatch.setattr(service, "_lock_grounded_target", lambda *_: None)

    def analyzed(*_):
        return JDEvaluation(user_id=test_user_id, resume_document_id="doc", jd_text="fixture JD",
                            extracted_requirements={}, diff_plan={}, match_score=0)

    provider = AsyncMock(side_effect=analyzed)
    monkeypatch.setattr(service, "_analyze_document", provider)
    commit = db_session.commit

    def interrupted_commit():
        if committed:
            commit()
        raise ConnectionError("Injected commit failure")

    with monkeypatch.context() as fault:
        if failure == "after_debit":
            original_commit = Session.commit
            def lost_debit_ack(billing):
                original_commit(billing)
                fault.undo()
                raise ConnectionError("Lost debit acknowledgment")
            fault.setattr(Session, "commit", lost_debit_ack)
        else:
            fault.setattr(db_session, "commit", interrupted_commit)
        with pytest.raises(ConnectionError):
            await service.analyze_saved_target(**context)
    assert get_balance(db_session, test_user_id) == (0 if committed else 2)
    first = await service.analyze_saved_target(**context)
    assert await service.analyze_saved_target(**context) == first
    assert provider.await_count == (2 if failure == "before_result" else 1)
    assert get_balance(db_session, test_user_id) == 0
