"""Model calls must be bounded: an explicit timeout, and no retry after one."""

import httpx
import pytest
import respx
from openai import APITimeoutError, AsyncOpenAI
from tenacity import wait_none

from app.core import openai_client
from app.core.config import settings
from app.core.model_retry import is_transient_model_error
from app.core.openai_client import ModelRuntime
from tests.core.test_model_manifests import case
from tests.core.test_model_retries import OPENAI_URL, OPERATIONS


def test_request_timeout_is_explicit_and_far_below_the_sdk_default():
    # The SDK default is 600 seconds with 2 SDK retries: roughly 30 minutes per call.
    assert 0 < settings.OPENAI_REQUEST_TIMEOUT_SECONDS <= 60


def test_cached_client_uses_the_explicit_timeout(monkeypatch):
    openai_client.clear_openai_client_cache()
    monkeypatch.setattr(settings, "ENABLE_AI_FEATURES", True)
    monkeypatch.setattr(settings, "OPENAI_API_KEY", "test")
    try:
        assert openai_client.get_openai_client().timeout == settings.OPENAI_REQUEST_TIMEOUT_SECONDS
    finally:
        openai_client.clear_openai_client_cache()


def test_single_attempt_client_forces_timeout_and_no_sdk_retries():
    async def build():
        async with AsyncOpenAI(api_key="test", timeout=600, max_retries=2) as sdk:
            derived = ModelRuntime(client_factory=lambda: sdk).single_attempt_client()
            assert derived.timeout == settings.OPENAI_REQUEST_TIMEOUT_SECONDS
            assert derived.max_retries == 0
            # The shared client keeps its own policy.
            assert sdk.timeout == 600 and sdk.max_retries == 2

    import asyncio
    asyncio.run(build())


def test_a_timeout_is_not_a_transient_error():
    error = APITimeoutError(request=httpx.Request("POST", OPENAI_URL))
    assert is_transient_model_error(error) is False


@pytest.mark.asyncio
@pytest.mark.parametrize("name", OPERATIONS)
async def test_a_timed_out_call_is_attempted_once(name):
    fn, args, *_ = case(name)
    request = httpx.Request("POST", OPENAI_URL)
    with respx.mock as router:
        route = router.post(OPENAI_URL).mock(side_effect=httpx.ReadTimeout("synthetic", request=request))
        async with AsyncOpenAI(api_key="test") as sdk:
            with pytest.raises(APITimeoutError):
                await fn.retry_with(wait=wait_none())(**args, runtime=ModelRuntime(client_factory=lambda: sdk))
        assert route.call_count == 1


def test_the_evaluator_gets_more_time_and_output_room_than_the_default():
    # A long résumé gets one flag per bullet; truncating or timing out repeats forever.
    assert settings.OPENAI_EVALUATOR_TIMEOUT_SECONDS > settings.OPENAI_REQUEST_TIMEOUT_SECONDS
    assert settings.OPENAI_EVALUATOR_TIMEOUT_SECONDS <= 120
    assert settings.OPENAI_MAX_TOKENS >= 8000


@pytest.mark.asyncio
async def test_the_evaluator_requests_its_own_timeout():
    from unittest.mock import AsyncMock, Mock
    from types import SimpleNamespace

    fn, args, *_, result = case("evaluator")
    parse = AsyncMock(return_value=result)
    chat = SimpleNamespace(completions=SimpleNamespace(parse=parse))
    client = SimpleNamespace(chat=chat)
    client.with_options = Mock(return_value=client)
    await fn(**args, runtime=ModelRuntime(client_factory=lambda: client))
    client.with_options.assert_called_once_with(max_retries=0, timeout=settings.OPENAI_EVALUATOR_TIMEOUT_SECONDS)


@pytest.mark.asyncio
async def test_the_tailoring_plan_gets_the_longest_time_budget():
    from unittest.mock import AsyncMock, Mock
    from types import SimpleNamespace

    assert settings.OPENAI_TAILOR_TIMEOUT_SECONDS == 120
    fn, args, *_, result = case("tailor")
    chat = SimpleNamespace(completions=SimpleNamespace(parse=AsyncMock(return_value=result)))
    client = SimpleNamespace(chat=chat)
    client.with_options = Mock(return_value=client)
    await fn(**args, runtime=ModelRuntime(client_factory=lambda: client))
    client.with_options.assert_called_once_with(max_retries=0, timeout=settings.OPENAI_TAILOR_TIMEOUT_SECONDS)
