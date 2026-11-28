"""Internal preview contracts for evidence-grounded career preparation."""

from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from .common import CareerContract, Count, Identifier, Label, Ownership, Revision, Sha256, SourceRef, Text, Timestamp
from .evidence import EvidenceRevisionRef
from .jd_mapping import JDRequirementRef, RequirementPriority, RequirementReason, RequirementState
from .resume import ResumeMetric, ResumeOutcome

BriefReason = RequirementReason | Literal["claim_needs_review"]
LearningStepKind = Literal["practice", "clarify_experience", "clarify_requirement"]


class InterviewStory(BaseModel):
    evidence: EvidenceRevisionRef
    requirements: list[JDRequirementRef]
    action: Text
    method: Label
    context: Text | None = None
    context_evidence: EvidenceRevisionRef | None = None
    constraint: Text | None = None
    constraint_evidence: EvidenceRevisionRef | None = None
    implementation: Text | None
    ownership: Ownership
    ownership_scope: Label | None
    qualifiers: list[Label]
    result: ResumeOutcome | None
    metric: ResumeMetric | None
    result_evidence: EvidenceRevisionRef | None = None
    result_ownership: Ownership | None = None
    result_qualifiers: list[Label] = Field(default_factory=list)


class HiringBriefEntry(BaseModel):
    requirement: JDRequirementRef
    requirement_label: Label | None = None
    priority: RequirementPriority
    state: RequirementState
    reason: BriefReason
    evidence: EvidenceRevisionRef | None
    summary: Text | None


class LearningStep(BaseModel):
    requirement: JDRequirementRef
    requirement_label: Label | None = None
    evidence: EvidenceRevisionRef | None
    kind: LearningStepKind
    suggestion: Text
    status: Literal["suggested"] = "suggested"


class CareerArtifactPreview(CareerContract):
    target_id: Identifier
    jd_evaluation_id: Identifier
    resume_document_id: Identifier
    generator_version: Literal["career-preparation-v1"] = "career-preparation-v1"
    jd_source: SourceRef
    jd_text_sha256: Sha256
    jd_extraction_sha256: Sha256
    stories: list[InterviewStory]
    brief: list[HiringBriefEntry]
    learning_plan: list[LearningStep]


class GenerateCareerPreparation(BaseModel):
    model_config = ConfigDict(extra="forbid")

    request_id: UUID
    previous_version: Revision | None


class CareerPreparationVersion(BaseModel):
    version: Revision
    created_at: Timestamp
    reviewed_at: Timestamp | None


class SavedCareerPreparation(CareerArtifactPreview, CareerPreparationVersion):
    omitted_entries: Count
