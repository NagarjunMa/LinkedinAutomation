"""Stable failures for schema-enforced model calls.

Messages never include provider text: a refusal or truncated output can echo
private prompt content, so callers get a fixed sentence they can safely log.
"""

from typing import TypeVar

from openai import ContentFilterFinishReasonError, LengthFinishReasonError
from pydantic import ValidationError

T = TypeVar("T")


class ModelOutputError(ValueError):
    """The model returned nothing usable (not a transient failure; never retried)."""


class ModelRefusalError(ModelOutputError):
    """The model declined to answer."""


async def parse_structured(call, schema: type[T], /, **kwargs) -> tuple[object, T]:
    """Run a ``beta.chat.completions.parse`` call; return ``(response, parsed)``.

    Output is capped and never stored by the provider; refusal, truncation and a
    missing parse each raise a stable ModelOutputError.
    """
    try:
        response = await call(response_format=schema, store=False, **kwargs)
    except (LengthFinishReasonError, ContentFilterFinishReasonError) as exc:
        raise ModelOutputError("The model response was incomplete") from exc
    except ValidationError as exc:
        # The SDK validates the reply against the schema; its error text quotes the reply.
        raise ModelOutputError("The model response did not match the expected format") from exc
    message = response.choices[0].message
    if getattr(message, "refusal", None):
        raise ModelRefusalError("The model declined this request")
    parsed = getattr(message, "parsed", None)
    if parsed is None:
        raise ModelOutputError("The model returned no structured result")
    return response, parsed
