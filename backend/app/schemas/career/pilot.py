"""Versioned consent and bounded feedback for the Career Coach pilot."""

from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StrictBool, field_validator


PILOT_NOTICE_VERSION = "career-feedback-v1"
PILOT_NOTICE = (
    "Opt in to share one optional feedback category to help evaluate Career Coach. "
    "PrismPro stores your choice and consent time with your account until you remove them. "
    "You can delete the feedback on its own or withdraw consent and delete it at the same time. "
    "Your résumé, Career Coach conversations, and evidence stay outside the pilot."
)
PilotReason = Literal[
    "already_answered", "incorrect_assumption", "irrelevant_to_target", "too_vague",
    "too_personal", "repeated_question", "candidate_does_not_know", "inaccurate_evidence",
    "poorly_worded_question",
]


class PilotState(BaseModel):
    notice_version: str
    notice: str
    revision: UUID | None
    consented_at: datetime | None
    reason: PilotReason | None


class PilotRevision(BaseModel):
    model_config = ConfigDict(extra="forbid")
    revision: UUID | None


class PilotOptIn(PilotRevision):
    action: Literal["opt_in"]
    accepted: StrictBool
    notice_version: str

    @field_validator("accepted")
    @classmethod
    def require_acceptance(cls, value: bool) -> bool:
        if not value:
            raise ValueError("Explicit pilot consent is required")
        return value

    @field_validator("notice_version")
    @classmethod
    def require_current_notice(cls, value: str) -> str:
        if value != PILOT_NOTICE_VERSION:
            raise ValueError("The pilot consent notice changed")
        return value


class PilotFeedback(PilotRevision):
    action: Literal["save_feedback"]
    reason: PilotReason


class PilotRemoval(PilotRevision):
    action: Literal["delete_feedback", "revoke"]


PilotChange = Annotated[PilotOptIn | PilotFeedback | PilotRemoval, Field(discriminator="action")]
