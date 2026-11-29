"""Exact application context tied to a submitted grounded résumé."""

from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.career.artifacts import SavedCareerPreparation
from app.schemas.career.common import Identifier, Sha256, SourceRef
from app.schemas.career.evidence import EvidenceRevisionRef
from app.schemas.resume_v2 import ResumeDocumentJSON


class LinkApplicationSubmission(BaseModel):
    model_config = ConfigDict(extra="forbid")

    resume_version_id: Identifier
    preparation_version: Annotated[int, Field(strict=True, ge=1, le=2147483647)] | None = None


class ApplicationSubmissionContext(LinkApplicationSubmission):
    company: str
    job_title: str
    target_id: Identifier
    target_role: str | None
    target_seniority: str | None
    job_description: SourceRef
    jd_evaluation_id: Identifier


class ApplicationSubmissionSnapshot(ApplicationSubmissionContext):
    resume_document_id: Identifier
    resume_digest: Sha256
    jd_digest: Sha256
    evidence_revisions: list[EvidenceRevisionRef] = Field(max_length=500)


class ApplicationSubmission(ApplicationSubmissionContext):
    application_id: int
    recorded_at: datetime
    availability: Literal["available", "unavailable"]
    resume: ResumeDocumentJSON | None = None
    job_description_text: str | None = None
    evidence_revisions: list[EvidenceRevisionRef] = Field(default_factory=list)
    preparation: SavedCareerPreparation | None = None
