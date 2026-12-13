from datetime import datetime
from enum import Enum
from typing import List, Optional

from pydantic import BaseModel, ConfigDict, Field


class ApplicationStatus(str, Enum):
    INTERESTED = "interested"
    PENDING = "pending"
    WANT_TO_APPLY = "want_to_apply"
    MAYBE_LATER = "maybe_later"
    NOT_INTERESTED = "not_interested"
    APPLIED = "applied"
    INTERVIEW_SCHEDULED = "interview_scheduled"
    INTERVIEWED = "interviewed"
    REJECTED = "rejected"
    HIRED = "hired"


APPLIED_APPLICATION_STATUSES = frozenset(
    {
        ApplicationStatus.APPLIED.value,
        ApplicationStatus.INTERVIEW_SCHEDULED.value,
        ApplicationStatus.INTERVIEWED.value,
        ApplicationStatus.REJECTED.value,
        ApplicationStatus.HIRED.value,
    }
)


class JobListingBase(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    company: str = Field(min_length=1, max_length=255)
    location: Optional[str] = Field(default=None, max_length=255)
    job_type: Optional[str] = Field(default=None, max_length=50)
    experience_level: Optional[str] = Field(default=None, max_length=50)
    description: Optional[str] = None
    requirements: Optional[str] = None
    salary_range: Optional[str] = Field(default=None, max_length=100)
    application_url: Optional[str] = None
    source_url: Optional[str] = None
    source: Optional[str] = Field(default="linkedin", max_length=50)
    is_active: bool = True
    applied: bool = False
    skills: Optional[List[str]] = None

class JobListingResponse(JobListingBase):
    id: int
    posted_date: Optional[datetime] = None
    extracted_date: Optional[datetime] = None
    applied_date: Optional[datetime] = None
    application_status: Optional[str] = None
    application_notes: Optional[str] = None
    application_context: Optional[str] = None
    compatibility_score: Optional[float] = None
    ai_insights: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)
