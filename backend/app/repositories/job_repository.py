"""Read-only persistence for the user-owned Applications tracker."""

from sqlalchemy.orm import Query, Session

from app.models.job import JobApplication, JobListing


class JobRepository:
    def __init__(self, session: Session):
        self.session = session

    def owned_pairs(self, user_id: str) -> Query:
        return (
            self.session.query(JobListing, JobApplication)
            .join(JobApplication, JobApplication.job_id == JobListing.id)
            .filter(JobApplication.user_id == user_id)
        )

    def get_owned(self, job_id: int, user_id: str) -> tuple[JobListing, JobApplication] | None:
        return self.owned_pairs(user_id).filter(JobListing.id == job_id).first()

    def recent(self, user_id: str, limit: int) -> list[tuple[JobListing, JobApplication]]:
        return (
            self.owned_pairs(user_id)
            .order_by(JobApplication.application_date.desc())
            .limit(limit)
            .all()
        )
