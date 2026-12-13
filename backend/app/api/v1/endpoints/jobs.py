"""HTTP adapters for the authenticated, read-only Applications tracker.

Job search, listing management and URL extraction were removed; see docs/job-search-removal.md.
"""

from fastapi import APIRouter, Depends, Query, Response

from app.api.dependencies import get_application_submission_service, get_job_application_service
from app.api.error_mapping import to_http_exception
from app.application.application_submissions import ApplicationSubmissionService
from app.application.errors import ApplicationError
from app.application.job_service import JobApplicationService
from app.core.auth import get_authenticated_user_id
from app.schemas.application_submission import ApplicationSubmission, LinkApplicationSubmission
from app.schemas.job import JobListingResponse


router = APIRouter()


@router.get("/recent-applications")
def get_recent_applications(
    limit: int = Query(default=5, ge=1, le=50),
    user_id: str = Depends(get_authenticated_user_id),
    service: JobApplicationService = Depends(get_job_application_service),
):
    return service.recent(user_id, limit)


@router.get("/applications/{application_id}/submission")
def get_application_submission(
    application_id: int, response: Response,
    service: ApplicationSubmissionService = Depends(get_application_submission_service),
) -> ApplicationSubmission | None:
    """Read the owner's original submission context and currently available artifacts."""
    response.headers["Cache-Control"] = "no-store"
    try:
        return service.get(application_id)
    except ApplicationError as exc:
        raise to_http_exception(exc) from None


@router.put("/applications/{application_id}/submission")
def link_application_submission(
    application_id: int, data: LinkApplicationSubmission, response: Response,
    service: ApplicationSubmissionService = Depends(get_application_submission_service),
) -> ApplicationSubmission:
    """Record one immutable submission from an exact grounded résumé version."""
    response.headers["Cache-Control"] = "no-store"
    try:
        return service.link(application_id, data)
    except ApplicationError as exc:
        raise to_http_exception(exc) from None


@router.get("/{job_id}", response_model=JobListingResponse)
def get_job(
    job_id: int,
    user_id: str = Depends(get_authenticated_user_id),
    service: JobApplicationService = Depends(get_job_application_service),
):
    try:
        return service.get(job_id, user_id)
    except ApplicationError as exc:
        raise to_http_exception(exc) from exc
