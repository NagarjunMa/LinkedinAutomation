"""Read-only orchestration for the Applications tracker.

Job search, listing management and URL extraction were removed; see docs/job-search-removal.md.
"""

from typing import Any

from sqlalchemy.orm import Session

from app.application.errors import ResourceNotFoundError
from app.application.job_views import job_response, recent_application_response
from app.models.job import JobApplication, JobListing
from app.repositories.job_repository import JobRepository
from app.schemas.job import JobListingResponse


class JobApplicationService:
    def __init__(self, session: Session):
        self.session = session
        self.jobs = JobRepository(session)

    def recent(self, user_id: str, limit: int) -> list[dict[str, Any]]:
        return [
            recent_application_response(job, application)
            for job, application in self.jobs.recent(user_id, limit)
        ]

    def get(self, job_id: int, user_id: str) -> JobListingResponse:
        job, application = self._owned_job(job_id, user_id)
        return job_response(job, application)

    def _owned_job(self, job_id: int, user_id: str) -> tuple[JobListing, JobApplication]:
        owned = self.jobs.get_owned(job_id, user_id)
        if not owned:
            raise ResourceNotFoundError("Job not found")
        return owned
