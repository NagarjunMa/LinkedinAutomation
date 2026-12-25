"""The career target a user sets on their Profile.

Role, seniority and priorities are entered once on the Profile and stored as one career target, so
Target Views, LinkedIn Review and the resume check read the same target. Its id is derived from the
owner, which keeps repeated saves on one row without a pointer column.
"""

from dataclasses import dataclass
from uuid import NAMESPACE_URL, uuid5

from pydantic import ValidationError
from sqlalchemy.orm import Session

from app.application.errors import InvalidOperationError, ResourceNotFoundError
from app.models.career import CareerTargetRow
from app.repositories.career_repository import CareerRepository
from app.schemas.career.persistence import CareerTargetInput

TARGET_FIELDS = frozenset({"target_seniority", "target_priorities", "career_target_id"})


def profile_target_id(user_id: str) -> str:
    return str(uuid5(NAMESPACE_URL, f"prismpro:profile-target:{user_id}"))


def first_role(roles: list[str] | None) -> str:
    return next((role.strip() for role in roles or [] if isinstance(role, str) and role.strip()), "")


def target_view(row: CareerTargetRow | None) -> dict:
    if row is None or row.status != "active":
        return {"career_target_id": None, "target_seniority": None, "target_priorities": []}
    return {"career_target_id": row.id, "target_seniority": row.seniority, "target_priorities": list(row.desired_work)}


@dataclass(frozen=True)
class TargetPlan:
    row: CareerTargetRow | None
    data: CareerTargetInput | None  # None: leave the stored target as it is


class ProfileTarget:
    def __init__(self, session: Session, user_id: str):
        self.session = session
        self.user_id = user_id
        self.repo = CareerRepository(session, user_id)

    def read(self, *, lock: bool = False) -> CareerTargetRow | None:
        return self.repo.get_target(profile_target_id(self.user_id), lock=lock)

    def plan(self, role: str, seniority: str | None, priorities: list[str] | None) -> TargetPlan:
        """Validate before anything is written, so a refused save changes nothing."""
        row = self.read(lock=True)
        asked = seniority is not None or priorities is not None
        if not asked and (row is None or not role):
            return TargetPlan(row, None)
        if not role:
            raise InvalidOperationError("Set a target role before its seniority or priorities")
        seniority = seniority or (row.seniority if row else None)
        if not seniority:
            raise InvalidOperationError("Set a seniority before the target priorities")
        try:
            data = CareerTargetInput(
                role_family=role, seniority=seniority,
                desired_work=priorities if priorities is not None else (row.desired_work if row else []),
                location=row.location if row else None, exclusions=row.exclusions if row else [],
            )
        except ValidationError:
            raise InvalidOperationError("The target role, seniority or priorities are too long") from None
        return TargetPlan(row, data)

    def write(self, plan: TargetPlan) -> CareerTargetRow | None:
        """Stage the target in the caller's transaction. The caller commits."""
        if plan.data is None:
            return plan.row
        row = plan.row
        if row is None:
            if not self.repo.lock_owner_for_insert():
                raise ResourceNotFoundError("Account not found")
            row = CareerTargetRow(user_id=self.user_id, id=profile_target_id(self.user_id))
            self.session.add(row)
        for key, value in plan.data.model_dump(exclude={"job_description"}).items():
            setattr(row, key, value)
        row.status = "active"
        return row
