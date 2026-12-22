"""HTTP adapters for resume document workflows."""

import logging
from typing import Literal, Optional, Self

from fastapi import APIRouter, Depends, File, HTTPException, Response, UploadFile
from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.api.ai_rate_limits import check_ai_rate_limit
from app.api.dependencies import get_resume_application_service
from app.api.error_mapping import to_http_exception
from app.api.response_contracts import PrivateResponseRoute
from app.application.errors import ApplicationError
from app.application.resume_service import ResumeApplicationService
from app.core.auth import get_current_user_id
from app.schemas.career.common import Identifier
from app.schemas.profile import MAX_TARGET_JD_CHARS
from app.schemas.resume_responses import (
    ResumeDetailResponse,
    ResumeEvaluationResponse,
    ResumeListResponse,
    ResumeDocumentResponse,
    ResumeUploadResponse,
    ResumeVersionResponse,
)
from app.schemas.resume_v2 import BulletFlag, ChangeItem, RewriteResult
from app.services.resume.file_security import ResumeFileError


logger = logging.getLogger(__name__)


class ResumeResponseRoute(PrivateResponseRoute):
    """Keep the existing resume response-error contract and log category."""

    validation_logger = logger
    validation_log_message = "Resume response contract validation failed"
    validation_detail = "Resume response could not be processed"


router = APIRouter(tags=["resumes-v2"], route_class=ResumeResponseRoute)


class EvalRequest(BaseModel):
    model_config = ConfigDict(json_schema_extra={"anyOf": [
        {"required": ["target_role"], "properties": {"target_role": {"type": "string"}}},
        {"required": ["target_id"], "properties": {"target_id": {"type": "string"}}},
    ]})

    target_role: str | None = Field(default=None, min_length=2, max_length=200)
    version_id: Optional[str] = Field(default=None, min_length=1, max_length=100)
    target_id: Identifier | None = None
    grounded_review: bool = False
    country: Literal["US", "IN"] | None = None
    job_description: str | None = Field(default=None, max_length=MAX_TARGET_JD_CHARS)

    @model_validator(mode="after")
    def require_target_context(self) -> Self:
        if self.target_id is None and self.target_role is None:
            raise ValueError("A target role or a saved target is required")
        if self.target_id is not None and (self.country is not None or self.job_description is not None):
            raise ValueError("A saved target supplies its own market and job description")
        return self


class RewriteRequest(BaseModel):
    target_role: str = Field(min_length=1, max_length=200)
    country: str = Field(default="US", max_length=64)
    jd_context: Optional[str] = Field(default=None, max_length=20_000)
    version_id: Optional[str] = Field(default=None, min_length=1, max_length=100)
    findings: list[BulletFlag] = Field(default_factory=list, max_length=20)


class VersionRequest(BaseModel):
    parent_version_id: Optional[str] = None
    change_set: list[ChangeItem]
    # "editor" = the person typed these edits themselves, so the facts are theirs to
    # state and are recorded as user-authored. Omitted means text from a suggestion
    # or any other client, which is verified against the stored résumé.
    source: Literal["editor"] | None = None


@router.post("/upload", status_code=201, response_model=ResumeUploadResponse)
async def upload_resume(
    file: UploadFile = File(...),
    service: ResumeApplicationService = Depends(get_resume_application_service),
    current_user_id: str = Depends(get_current_user_id),
):
    try:
        return await service.upload(file, current_user_id)
    except ResumeFileError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
    except ApplicationError as exc:
        raise to_http_exception(exc) from exc

@router.get("/list", response_model=ResumeListResponse)
def list_resumes(
    service: ResumeApplicationService = Depends(get_resume_application_service),
    current_user_id: str = Depends(get_current_user_id),
):
    return service.list(current_user_id)


@router.get("/{resume_document_id}", response_model=ResumeDetailResponse)
def get_resume(
    resume_document_id: str,
    response: Response,
    grounded_evaluation_id: Identifier | None = None,
    service: ResumeApplicationService = Depends(get_resume_application_service),
    current_user_id: str = Depends(get_current_user_id),
):
    try:
        response.headers["Cache-Control"] = "no-store"
        return service.get(resume_document_id, current_user_id, grounded_evaluation_id=grounded_evaluation_id)
    except ApplicationError as exc:
        raise to_http_exception(exc) from exc


@router.get("/{resume_document_id}/document", response_model=ResumeDocumentResponse)
def get_resume_document(
    resume_document_id: str,
    response: Response,
    service: ResumeApplicationService = Depends(get_resume_application_service),
    current_user_id: str = Depends(get_current_user_id),
):
    try:
        response.headers["Cache-Control"] = "no-store"
        return service.document(resume_document_id, current_user_id)
    except ApplicationError as exc:
        raise to_http_exception(exc) from exc


@router.delete("/{resume_document_id}", status_code=204)
def delete_resume(
    resume_document_id: str,
    service: ResumeApplicationService = Depends(get_resume_application_service),
    current_user_id: str = Depends(get_current_user_id),
):
    try:
        service.delete(resume_document_id, current_user_id)
    except ApplicationError as exc:
        raise to_http_exception(exc) from exc
    return None


@router.post("/{resume_document_id}/evaluate", response_model=ResumeEvaluationResponse)
async def evaluate(
    resume_document_id: str,
    body: EvalRequest,
    response: Response,
    service: ResumeApplicationService = Depends(get_resume_application_service),
    current_user_id: str = Depends(get_current_user_id),
):
    try:
        response.headers["Cache-Control"] = "no-store"
        return await service.evaluate(
            resume_document_id, body.target_role, current_user_id, version_id=body.version_id,
            target_id=body.target_id, grounded_review=body.grounded_review,
            country=body.country, job_description=(body.job_description or "").strip() or None,
        )
    except ApplicationError as exc:
        raise to_http_exception(exc) from exc


@router.post("/{resume_document_id}/rewrite/{bullet_id}", response_model=RewriteResult)
async def rewrite(
    resume_document_id: str,
    bullet_id: str,
    body: RewriteRequest,
    service: ResumeApplicationService = Depends(get_resume_application_service),
    current_user_id: str = Depends(get_current_user_id),
):
    check_ai_rate_limit(current_user_id, "resume_rewrite")
    try:
        return await service.rewrite(
            resume_document_id=resume_document_id,
            bullet_id=bullet_id,
            target_role=body.target_role,
            country=body.country,
            jd_context=body.jd_context,
            user_id=current_user_id,
            version_id=body.version_id,
            findings=body.findings,
        )
    except ApplicationError as exc:
        raise to_http_exception(exc) from exc


@router.post("/{resume_document_id}/versions", status_code=201, response_model=ResumeVersionResponse)
def create_version(
    resume_document_id: str,
    body: VersionRequest,
    service: ResumeApplicationService = Depends(get_resume_application_service),
    current_user_id: str = Depends(get_current_user_id),
):
    try:
        return service.create_version(
            resume_document_id=resume_document_id,
            parent_version_id=body.parent_version_id,
            change_set=body.change_set,
            user_id=current_user_id,
            user_authored=body.source == "editor",
        )
    except ApplicationError as exc:
        raise to_http_exception(exc) from exc
