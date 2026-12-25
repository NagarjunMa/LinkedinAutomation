"""Application orchestration for user-owned profile and settings data."""

import json
import logging
from datetime import datetime, timezone
from typing import Any

from pydantic import BaseModel
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.application.errors import (
    ApplicationError,
    ResourceConflictError,
    ResourceNotFoundError,
)
from app.application.profile_target import TARGET_FIELDS, ProfileTarget, first_role, target_view
from app.application.profile_views import (
    empty_profile_response,
    profile_response,
)
from app.models import ProfileChangeHistory, UserSettings
from app.models.job import UserProfile
from app.repositories.profile_repository import ProfileRepository
from app.schemas.profile import (
    EmailTrackingSettingsUpdate,
    JobPreferencesResponse,
    JobPreferencesUpdate,
    NotificationSettingsUpdate,
    PrivacySettingsUpdate,
    UserProfileCreate,
    UserProfileUpdate,
    UserSettingsCreate,
    UserSettingsUpdate,
)


logger = logging.getLogger(__name__)

PROFILE_LIST_FIELDS = {
    "programming_languages",
    "frameworks_libraries",
    "tools_platforms",
    "desired_roles",
    "preferred_locations",
    "job_types",
    "degrees",
    "institutions",
    "graduation_years",
}


class ProfileApplicationService:
    def __init__(self, session: Session):
        self.session = session
        self.profiles = ProfileRepository(session)

    def get_profile(self, user_id: str) -> dict[str, Any]:
        profile = self.profiles.get_profile(user_id)
        latest_resume = self.profiles.latest_ready_resume(user_id)
        if not profile and not latest_resume:
            return empty_profile_response(user_id)
        return self._view(user_id, profile, latest_resume)

    def create_profile(
        self,
        user_id: str,
        request: UserProfileCreate,
    ) -> dict[str, Any]:
        profile = self.profiles.get_profile(user_id, lock=True)
        if profile:
            self._apply_updates(profile, request, user_id=user_id)
        else:
            values = self._normalized_values(request)
            profile = UserProfile(user_id=user_id, **values)
            self.profiles.add(profile)
        self._commit("create profile")
        self.session.refresh(profile)
        return self._view(user_id, profile, self.profiles.latest_ready_resume(user_id))

    def update_profile(
        self,
        user_id: str,
        request: UserProfileUpdate,
    ) -> dict[str, Any]:
        profile = self.profiles.get_profile(user_id, lock=True)
        if not profile:
            raise ResourceNotFoundError("Profile not found")
        target = ProfileTarget(self.session, user_id)
        sent = request.model_dump(exclude_unset=True)
        # A role edited here must not drift from the career target that carries it.
        plan = target.plan(
            profile, first_role(sent["desired_roles"]), None, None, role_sent=True,
        ) if "desired_roles" in sent else None
        self._apply_updates(profile, request, user_id=user_id)
        if plan:
            target.write(plan, profile)
        self._commit("update profile")
        self.session.refresh(profile)
        return self._view(user_id, profile, self.profiles.latest_ready_resume(user_id))

    def save_preferences(
        self,
        user_id: str,
        request: JobPreferencesUpdate,
    ) -> JobPreferencesResponse:
        profile = self.profiles.get_profile(user_id, lock=True)
        target = ProfileTarget(self.session, user_id)
        sent = request.model_dump(exclude_unset=True)
        roles = sent["desired_roles"] if "desired_roles" in sent else (profile.desired_roles if profile else None)

        def plan_target(current: UserProfile | None):
            # Refuse a bad target before anything is staged, so a refused save changes nothing.
            return target.plan(
                current, first_role(roles), sent.get("target_seniority"), sent.get("target_priorities"),
                role_sent="desired_roles" in sent,
            )

        plan = plan_target(profile)
        created = profile is None
        if created:
            profile = UserProfile(user_id=user_id, **self._normalized_values(request, exclude_unset=True))
            self.profiles.add(profile)
            target.write(plan, profile)
            try:
                self._commit_new_owner_row("save job preferences")
            except IntegrityError as exc:
                # Another request created the profile first: apply this save on top of it.
                created = False
                profile = self.profiles.get_profile(user_id, lock=True)
                if profile is None:
                    raise self._write_failure("save job preferences", exc) from exc
                plan = plan_target(profile)
        if not created:
            before = target_view(plan.row)
            self._apply_updates(profile, request, user_id=user_id)
            after = target_view(target.write(plan, profile))
            for field in ("target_seniority", "target_priorities"):
                if before[field] != after[field]:
                    self._record_change(user_id, field, before[field], after[field])
            self._commit("save job preferences")
        self.session.refresh(profile)
        saved = JobPreferencesResponse.model_validate(profile)
        return saved.model_copy(update=target_view(target.read(profile)))

    def _view(self, user_id: str, profile: UserProfile | None, latest_resume) -> dict[str, Any]:
        view = profile_response(user_id, profile, latest_resume, self.profiles.profile_stats(user_id))
        return {**view, **target_view(ProfileTarget(self.session, user_id).read(profile))}

    def get_settings(self, user_id: str) -> UserSettings:
        settings = self.profiles.get_settings(user_id)
        if not settings:
            raise ResourceNotFoundError("Settings not found")
        return settings

    def create_settings(
        self,
        user_id: str,
        request: UserSettingsCreate,
    ) -> UserSettings:
        if self.profiles.get_settings(user_id):
            raise ResourceConflictError("Settings already exist")
        settings = UserSettings(
            user_id=user_id,
            **request.model_dump(exclude_none=True),
        )
        self.profiles.add(settings)
        try:
            self._commit_new_owner_row("create settings")
        except IntegrityError as exc:
            if self.profiles.get_settings(user_id) is not None:
                raise ResourceConflictError("Settings already exist") from exc
            raise self._write_failure("create settings", exc) from exc
        self.session.refresh(settings)
        return settings

    def update_settings(
        self,
        user_id: str,
        request: UserSettingsUpdate,
    ) -> UserSettings:
        return self._update_settings(user_id, request, operation="update settings")

    def update_notifications(
        self,
        user_id: str,
        request: NotificationSettingsUpdate,
    ) -> UserSettings:
        settings = self.get_settings(user_id)
        old_value = dict(settings.email_notifications or {})
        new_value = dict(old_value)
        new_value.update(request.model_dump(exclude_none=True))
        if new_value != old_value:
            settings.email_notifications = new_value
            self._record_change(
                user_id,
                "settings.email_notifications",
                old_value,
                new_value,
            )
        settings.updated_at = datetime.now(timezone.utc)
        self._commit("update notification settings")
        self.session.refresh(settings)
        return settings

    def update_email_tracking(
        self,
        user_id: str,
        request: EmailTrackingSettingsUpdate,
    ) -> UserSettings:
        return self._update_settings(
            user_id,
            request,
            operation="update email tracking settings",
        )

    def update_privacy(
        self,
        user_id: str,
        request: PrivacySettingsUpdate,
    ) -> UserSettings:
        return self._update_settings(
            user_id,
            request,
            operation="update privacy settings",
        )

    def change_history(
        self,
        user_id: str,
        *,
        limit: int,
    ) -> list[ProfileChangeHistory]:
        return self.profiles.change_history(user_id, limit=limit)

    def _update_settings(
        self,
        user_id: str,
        request: BaseModel,
        *,
        operation: str,
    ) -> UserSettings:
        settings = self.get_settings(user_id)
        for field, value in request.model_dump(exclude_unset=True).items():
            if value is None:
                continue
            old_value = getattr(settings, field)
            if old_value == value:
                continue
            setattr(settings, field, value)
            self._record_change(user_id, f"settings.{field}", old_value, value)
        settings.updated_at = datetime.now(timezone.utc)
        self._commit(operation)
        self.session.refresh(settings)
        return settings

    def _apply_updates(
        self,
        profile: UserProfile,
        request: BaseModel,
        *,
        user_id: str,
    ) -> None:
        for field, value in self._normalized_values(request, exclude_unset=True).items():
            old_value = getattr(profile, field)
            if old_value == value:
                continue
            setattr(profile, field, value)
            if field == "target_job_description":
                # A posting can be long and is not the user's own data: record that it changed, not its text.
                self._record_change(user_id, field, _length_marker(old_value) if old_value else None, _length_marker(value))
            else:
                self._record_change(user_id, field, old_value, value)
        now = datetime.now(timezone.utc)
        if profile.created_at is None:
            profile.created_at = profile.updated_at or now
        profile.updated_at = now

    def _record_change(
        self,
        user_id: str,
        field: str,
        old_value: Any,
        new_value: Any,
    ) -> None:
        self.profiles.add(
            ProfileChangeHistory(
                user_id=user_id,
                field_changed=field,
                old_value=_serialized_value(old_value),
                new_value=_serialized_value(new_value),
            )
        )

    def _commit_new_owner_row(self, operation: str) -> None:
        # Callers identify a concurrent insert by re-reading the same owner after rollback.
        self._commit(operation, check_owner_conflict=True)

    def _commit(self, operation: str, *, check_owner_conflict: bool = False) -> None:
        try:
            self.session.commit()
        except Exception as exc:
            self.session.rollback()
            if check_owner_conflict and isinstance(exc, IntegrityError):
                raise
            raise self._write_failure(operation, exc) from exc

    @staticmethod
    def _write_failure(operation: str, exc: Exception) -> ApplicationError:
        logger.error(
            "Profile operation failed: %s",
            type(exc).__name__,
            extra={"operation": operation},
        )
        return ApplicationError("Unable to update profile data")

    @staticmethod
    def _normalized_values(
        request: BaseModel,
        *,
        exclude_unset: bool = False,
    ) -> dict[str, Any]:
        # The target's seniority and priorities live on the career target, not on the profile row.
        values = request.model_dump(exclude_unset=exclude_unset, exclude=set(TARGET_FIELDS))
        for field in PROFILE_LIST_FIELDS:
            if field in values and values[field] is None:
                values[field] = []
        return values


def _length_marker(text: str | None) -> str:
    return f"({len(text):,} characters)" if text else "(removed)"


def _serialized_value(value: Any) -> str | None:
    if value is None:
        return None
    return json.dumps(value, default=str, sort_keys=True)
