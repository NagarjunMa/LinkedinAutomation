"""Evaluator and rewriter use schema-enforced, non-stored, output-capped model calls."""

from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

import pytest
from openai import LengthFinishReasonError

from app.core.config import settings
from app.core.model_output import ModelOutputError, ModelRefusalError
from app.core.openai_client import ModelRuntime
from app.schemas.resume_v2 import EvaluationReport, RewriteResult
from tests.core.test_model_manifests import case

REFUSAL_TEXT = "PRIVATE-PROVIDER-REFUSAL"


def runtime_returning(message=None, error=None):
    call = AsyncMock(side_effect=error) if error else AsyncMock(return_value=SimpleNamespace(
        choices=[SimpleNamespace(message=message)], usage=None))
    chat = SimpleNamespace(completions=SimpleNamespace(parse=call, create=AsyncMock(side_effect=AssertionError("json mode"))))
    client = SimpleNamespace(chat=chat, beta=SimpleNamespace(chat=chat))
    client.with_options = Mock(return_value=client)
    return ModelRuntime(client_factory=lambda: client), call


@pytest.mark.asyncio
@pytest.mark.parametrize("name,schema,cap", [
    ("evaluator", EvaluationReport, settings.OPENAI_MAX_TOKENS),
    ("rewriter", RewriteResult, 2000),
])
async def test_request_is_schema_enforced_unstored_and_capped(name, schema, cap):
    fn, args, *_, result = case(name)
    runtime, call = runtime_returning(result.choices[0].message)
    await fn.retry_with(wait=lambda *_: 0)(**args, runtime=runtime)
    kwargs = call.await_args.kwargs
    assert kwargs["response_format"] is schema
    assert kwargs["store"] is False
    assert kwargs["max_completion_tokens"] == cap


@pytest.mark.asyncio
@pytest.mark.parametrize("name", ["evaluator", "rewriter"])
async def test_a_refusal_is_a_stable_error_and_not_retried(name):
    fn, args, *_ = case(name)
    runtime, call = runtime_returning(SimpleNamespace(parsed=None, content=None, refusal=REFUSAL_TEXT))
    with pytest.raises(ModelRefusalError) as caught:
        await fn(**args, runtime=runtime)
    assert REFUSAL_TEXT not in str(caught.value)
    call.assert_awaited_once()


@pytest.mark.asyncio
@pytest.mark.parametrize("name", ["evaluator", "rewriter"])
async def test_missing_parsed_content_is_a_stable_error(name):
    fn, args, *_ = case(name)
    runtime, call = runtime_returning(SimpleNamespace(parsed=None, content="{}", refusal=None))
    with pytest.raises(ModelOutputError):
        await fn(**args, runtime=runtime)
    call.assert_awaited_once()


@pytest.mark.asyncio
@pytest.mark.parametrize("name", ["evaluator", "rewriter"])
async def test_a_truncated_response_is_a_stable_error(name):
    fn, args, *_ = case(name)
    completion = SimpleNamespace(choices=[SimpleNamespace(finish_reason="length")], usage=None,
                                 model_dump_json=lambda: "{}")
    runtime, call = runtime_returning(error=LengthFinishReasonError(completion=completion))
    with pytest.raises(ModelOutputError):
        await fn(**args, runtime=runtime)
    call.assert_awaited_once()


@pytest.mark.asyncio
@pytest.mark.parametrize("name", ["evaluator", "rewriter"])
async def test_an_answer_that_breaks_the_schema_rules_is_a_stable_error(name):
    from pydantic import ValidationError

    fn, args, *_ = case(name)
    try:
        EvaluationReport.model_validate({"overall_score": 105})
    except ValidationError as invalid:
        error = invalid
    runtime, call = runtime_returning(error=error)
    with pytest.raises(ModelOutputError) as caught:
        await fn(**args, runtime=runtime)
    assert "105" not in str(caught.value)
    call.assert_awaited_once()
