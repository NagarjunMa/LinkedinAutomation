from datetime import datetime, date
from typing import Annotated, List, Literal, Optional, Dict
from pydantic import BaseModel, ConfigDict, EmailStr, Field, StringConstraints, field_validator, model_validator

from app.schemas.career.persistence import StoredLabel


class WorkExperience(BaseModel):
    job_title: str
    company: str
    location: str
    start_date: date
    end_date: Optional[date] = None  # None means current job

    model_config = ConfigDict(from_attributes=True)


class Education(BaseModel):
    university: str
    degree: str
    field_of_study: str
    location: str
    start_date: date
    end_date: Optional[date] = None

    model_config = ConfigDict(from_attributes=True)


class UserProfileBase(BaseModel):
    # Personal Information
    full_name: str
    email: EmailStr
    phone: Optional[str] = None
    location: Optional[str] = None

    # Professional Information
    years_of_experience: Optional[float] = None
    career_level: Optional[str] = None
    professional_summary: Optional[str] = None

    # Skills & Technologies
    programming_languages: Optional[List[str]] = None
    frameworks_libraries: Optional[List[str]] = None
    tools_platforms: Optional[List[str]] = None

    # Job Preferences
    desired_roles: Optional[List[str]] = None
    preferred_locations: Optional[List[str]] = None
    salary_range_min: Optional[int] = None
    salary_range_max: Optional[int] = None
    job_types: Optional[List[str]] = None

    # Education
    degrees: Optional[List[str]] = None
    institutions: Optional[List[str]] = None
    graduation_years: Optional[List[str]] = None


class UserProfileCreate(UserProfileBase):
    pass


class UserProfileUpdate(BaseModel):
    # Personal Information
    full_name: Optional[str] = None
    email: Optional[EmailStr] = None
    phone: Optional[str] = None
    location: Optional[str] = None

    # Professional Information
    years_of_experience: Optional[float] = None
    career_level: Optional[str] = None
    professional_summary: Optional[str] = None

    # Skills & Technologies
    programming_languages: Optional[List[str]] = None
    frameworks_libraries: Optional[List[str]] = None
    tools_platforms: Optional[List[str]] = None

    # Job Preferences
    desired_roles: Optional[List[str]] = None
    preferred_locations: Optional[List[str]] = None
    salary_range_min: Optional[int] = None
    salary_range_max: Optional[int] = None
    job_types: Optional[List[str]] = None

    # Education
    degrees: Optional[List[str]] = None
    institutions: Optional[List[str]] = None
    graduation_years: Optional[List[str]] = None


MAX_TARGET_JD_CHARS = 6000  # what the evaluator reads; reject longer text instead of cutting it
TargetMarket = Literal["US", "IN"]
WorkFamily = Literal["software", "data", "project_management", "construction_management", "supply_chain"]


class JobPreferencesResponse(BaseModel):
    desired_roles: Optional[List[str]] = None
    preferred_locations: Optional[List[str]] = None
    salary_range_min: Optional[int] = None
    salary_range_max: Optional[int] = None
    target_market: Optional[str] = None  # reads must not fail on a stored value outside TargetMarket
    target_job_description: Optional[str] = None
    # Stored on the user's one career target, which Target Views and LinkedIn Review also read.
    target_seniority: Optional[str] = None
    target_priorities: List[str] = Field(default_factory=list)
    career_target_id: Optional[str] = None
    work_family: Optional[str] = None  # reads must not fail on a stored value outside WorkFamily

    model_config = ConfigDict(from_attributes=True)


SalaryAmount = Annotated[int, Field(strict=True, ge=0, le=2_147_483_647)]


class JobPreferencesUpdate(JobPreferencesResponse):
    """Edit supplied preferences. Send both salary amounts together or set both to null to clear the range."""

    salary_range_min: SalaryAmount | None = None
    salary_range_max: SalaryAmount | None = None
    target_market: TargetMarket | None = None
    target_job_description: Annotated[
        str, StringConstraints(strip_whitespace=True, max_length=MAX_TARGET_JD_CHARS)
    ] | None = None
    target_seniority: StoredLabel | None = None
    target_priorities: list[StoredLabel] | None = Field(default=None, max_length=20)
    work_family: WorkFamily | None = None

    model_config = ConfigDict(extra="forbid")

    @field_validator("career_target_id")
    @classmethod
    def career_target_is_read_only(cls, value: str | None) -> None:
        if value is not None:
            raise ValueError("career_target_id is read-only")
        return None

    @field_validator("target_job_description")
    @classmethod
    def empty_job_description_clears(cls, value: str | None) -> str | None:
        return value or None

    @model_validator(mode="after")
    def validate_salary_range(self) -> "JobPreferencesUpdate":
        has_minimum = "salary_range_min" in self.model_fields_set
        has_maximum = "salary_range_max" in self.model_fields_set
        if has_minimum != has_maximum or (self.salary_range_min is None) != (self.salary_range_max is None):
            raise ValueError("Provide both salary amounts or clear both together")
        if self.salary_range_min is not None and self.salary_range_max is not None:
            if self.salary_range_min > self.salary_range_max:
                raise ValueError("Salary minimum cannot exceed the maximum")
        return self


class UserProfileResponse(UserProfileBase):
    user_id: str
    # Read responses can include unverified contact text extracted from a résumé.
    email: str
    created_at: datetime
    updated_at: datetime

    # Profile statistics
    total_applications: int = 0
    total_resumes: int = 0
    profile_completion: int = 0

    # Resume-tool target saved with preferences
    target_market: Optional[str] = None  # reads must not fail on a stored value outside TargetMarket
    target_job_description: Optional[str] = None
    target_seniority: Optional[str] = None
    target_priorities: List[str] = Field(default_factory=list)
    career_target_id: Optional[str] = None
    work_family: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)


class UserSettingsBase(BaseModel):
    email_notifications: Optional[Dict[str, bool]] = Field(
        default_factory=lambda: {
            "application_updates": True,
            "interview_reminders": True,
            "weekly_digest": True,
            "referral_responses": True,
        }
    )
    notification_frequency: Optional[str] = "realtime"
    email_forwarding_enabled: Optional[str] = "inactive"
    forwarding_address: Optional[str] = None
    data_retention_days: Optional[int] = 365
    analytics_enabled: Optional[str] = "enabled"


class UserSettingsCreate(UserSettingsBase):
    pass


class UserSettingsUpdate(BaseModel):
    email_notifications: Optional[Dict[str, bool]] = None
    notification_frequency: Optional[str] = None
    email_forwarding_enabled: Optional[str] = None
    forwarding_address: Optional[str] = None
    data_retention_days: Optional[int] = None
    analytics_enabled: Optional[str] = None


class UserSettingsResponse(UserSettingsBase):
    user_id: str
    last_email_check: Optional[datetime] = None
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class ProfileChangeHistoryResponse(BaseModel):
    id: str
    user_id: str
    field_changed: str
    old_value: Optional[str] = None
    new_value: Optional[str] = None
    changed_at: datetime

    model_config = ConfigDict(from_attributes=True)


class NotificationSettingsUpdate(BaseModel):
    application_updates: Optional[bool] = None
    interview_reminders: Optional[bool] = None
    weekly_digest: Optional[bool] = None
    referral_responses: Optional[bool] = None


class EmailTrackingSettingsUpdate(BaseModel):
    email_forwarding_enabled: Optional[str] = None
    forwarding_address: Optional[str] = None
    notification_frequency: Optional[str] = None


class PrivacySettingsUpdate(BaseModel):
    data_retention_days: Optional[int] = None
    analytics_enabled: Optional[str] = None
