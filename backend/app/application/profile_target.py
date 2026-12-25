"""The career target a user sets on their Profile.

Role, seniority and priorities are entered once on the Profile and stored as one career target, so
Target Views, LinkedIn Review and the resume check read the same target. The profile row points at
it through ``career_target_id``.

Saved checks, preparation and coach sessions refer to a target by id. A new role or seniority
therefore starts a new target and archives the old one, so saved work keeps what it was judged
against. New priorities update the target in place.
"""

from dataclasses import dataclass
from uuid import uuid4

from pydantic import ValidationError
from sqlalchemy.orm import Session

from app.application.errors import InvalidOperationError, ResourceNotFoundError
from app.models.career import CareerTargetRow
from app.models.job import UserProfile
from app.repositories.career_repository import CareerRepository
from app.schemas.career.persistence import CareerTargetInput

TARGET_FIELDS = frozenset({"target_seniority", "target_priorities", "career_target_id"})


def first_role(roles: list[str] | None) -> str:
    return next((role.strip() for role in roles or [] if isinstance(role, str) and role.strip()), "")


def target_view(row: CareerTargetRow | None) -> dict:
    if row is None:
        return {"career_target_id": None, "target_seniority": None, "target_priorities": []}
    return {"career_target_id": row.id, "target_seniority": row.seniority, "target_priorities": list(row.desired_work)}


def _same(left: str, right: str) -> bool:
    return " ".join(left.split()).casefold() == " ".join(right.split()).casefold()


@dataclass(frozen=True)
class TargetPlan:
    row: CareerTargetRow | None  # the profile's current target, if any
    data: CareerTargetInput | None  # None: leave the stored target as it is


class ProfileTarget:
    def __init__(self, session: Session, user_id: str):
        self.session = session
        self.user_id = user_id
        self.repo = CareerRepository(session, user_id)

    def read(self, profile: UserProfile | None, *, lock: bool = False) -> CareerTargetRow | None:
        pointer = profile.career_target_id if profile is not None else None
        row = self.repo.get_target(pointer, lock=lock) if pointer else None
        if row is not None and row.status == "active":
            return row
        # A user who made exactly one target before the Profile carried it keeps that target.
        active = list(self.repo.list_targets(0, 2, active_only=True))
        if len(active) != 1:
            return None
        return self.repo.get_target(active[0].id, lock=True) if lock else active[0]

    def plan(
        self, profile: UserProfile | None, role: str, seniority: str | None, priorities: list[str] | None,
        *, role_sent: bool,
    ) -> TargetPlan:
        """Validate before anything is written, so a refused save changes nothing."""
        row = self.read(profile, lock=True)
        asked = seniority is not None or priorities is not None
        if not asked and (row is None or not role or not role_sent):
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

    def write(self, plan: TargetPlan, profile: UserProfile) -> CareerTargetRow | None:
        """Stage the target and the profile's pointer in the caller's transaction. The caller commits."""
        row, data = plan.row, plan.data
        if data is not None:
            if row is not None and not (_same(row.role_family, data.role_family) and _same(row.seniority, data.seniority)):
                row.status = "archived"
                row = None
            if row is None:
                if not self.repo.lock_owner_for_insert():
                    raise ResourceNotFoundError("Account not found")
                row = CareerTargetRow(user_id=self.user_id, id=str(uuid4()), status="active")
                self.session.add(row)
            for key, value in data.model_dump(exclude={"job_description"}).items():
                setattr(row, key, value)
        if row is not None and profile.career_target_id != row.id:
            profile.career_target_id = row.id
        return row
