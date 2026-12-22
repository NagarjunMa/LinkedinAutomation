"""evaluate() gives the model what the saved target says about level, place and the posting."""

from types import SimpleNamespace
from unittest.mock import Mock

import pytest

from app.application.errors import ExternalServiceError, ResourceNotFoundError
from tests.application.test_resume_evaluate_isolation import grounded  # noqa: F401  (shared fixture)
from tests.application.test_resume_versions import workflow  # noqa: F401  (shared fixture)


@pytest.fixture
def targeted(grounded, monkeypatch):  # noqa: F811
    posting = SimpleNamespace(source_id="jd-1", source_version=1)
    target = SimpleNamespace(target_id="t1", status="active", role_family="Backend Engineer",
                             seniority="Senior", location="Bengaluru", job_description=posting, desired_work=[])
    career = Mock()
    career.get_target.return_value = target
    career.read_source_content.return_value = "Must have Python and Postgres."
    monkeypatch.setattr("app.application.resume_service.CareerApplicationService", Mock(return_value=career))
    return SimpleNamespace(workflow=grounded, target=target, career=career)


@pytest.mark.asyncio
async def test_target_level_place_and_posting_reach_the_evaluator(targeted):
    await targeted.workflow.service.evaluate("doc-1", None, "owner", target_id="t1")

    call = targeted.workflow.evaluator.call_args.kwargs
    assert call["target_role"] == "Backend Engineer"
    assert call["seniority"] == "Senior"
    assert call["location"] == "Bengaluru"
    assert call["job_description"] == "Must have Python and Postgres."


@pytest.mark.asyncio
async def test_a_target_without_a_posting_sends_no_job_description(targeted):
    targeted.target.job_description = None

    await targeted.workflow.service.evaluate("doc-1", None, "owner", target_id="t1")

    assert targeted.workflow.evaluator.call_args.kwargs["job_description"] is None
    targeted.career.read_source_content.assert_not_called()


@pytest.mark.asyncio
@pytest.mark.parametrize("failure", [ResourceNotFoundError("Source not found"), ExternalServiceError("Cannot decrypt")])
async def test_an_unreadable_posting_does_not_block_or_double_charge(targeted, failure):
    targeted.career.read_source_content.side_effect = failure

    await targeted.workflow.service.evaluate("doc-1", None, "owner", target_id="t1")

    assert targeted.workflow.evaluator.call_args.kwargs["job_description"] is None
    assert targeted.workflow.paid.call_count == 1


@pytest.mark.asyncio
async def test_a_typed_role_sends_no_target_context(workflow):  # noqa: F811
    await workflow.service.evaluate("doc-1", "Engineer", "owner")

    call = workflow.evaluator.call_args.kwargs
    assert (call["seniority"], call["location"], call["job_description"]) == (None, None, None)


@pytest.mark.asyncio
async def test_the_posting_is_read_before_the_credit_is_charged(targeted):
    charged_when_read = []
    targeted.career.read_source_content.side_effect = lambda _source: (
        charged_when_read.append(targeted.workflow.paid.call_count) or "Must have Python."
    )

    await targeted.workflow.service.evaluate("doc-1", None, "owner", target_id="t1")

    assert charged_when_read == [0]


@pytest.mark.asyncio
async def test_free_text_check_passes_market_and_job_description(workflow):  # noqa: F811
    await workflow.service.evaluate("doc-1", "Backend Engineer", "owner", country="IN", job_description="Run payment APIs")

    kwargs = workflow.evaluator.call_args.kwargs
    assert kwargs["location"] == "India"
    assert kwargs["job_description"] == "Run payment APIs"


@pytest.mark.asyncio
async def test_free_text_check_maps_us_market(workflow):  # noqa: F811
    await workflow.service.evaluate("doc-1", "Backend Engineer", "owner", country="US")

    assert workflow.evaluator.call_args.kwargs["location"] == "US"
