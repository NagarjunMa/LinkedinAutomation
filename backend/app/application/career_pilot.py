"""Owner-scoped consent and feedback changes for the Career Coach pilot."""

from datetime import datetime, timezone
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.application.errors import AuthorizationError, ExternalServiceError, ResourceConflictError, ResourceNotFoundError
from app.db.transactions import is_transactional_read_committed
from app.models.career import CareerPilotRow
from app.models.user import User
from app.schemas.career.pilot import PILOT_NOTICE, PILOT_NOTICE_VERSION, PilotChange, PilotState


def _state(row: CareerPilotRow | None) -> PilotState:
    active = row is not None and row.notice_version == PILOT_NOTICE_VERSION
    return PilotState(
        notice_version=PILOT_NOTICE_VERSION,
        notice=PILOT_NOTICE,
        revision=row.revision if row else None,
        consented_at=row.consented_at if active else None,
        reason=row.reason if active else None,
    )


class CareerPilotService:
    def __init__(self, db: Session, owner: str):
        self.db = db
        self.owner = owner

    def get(self) -> PilotState:
        return _state(self.db.get(CareerPilotRow, self.owner))

    def change(self, data: PilotChange) -> PilotState:
        if self.db.get_bind().dialect.name != "postgresql" or not is_transactional_read_committed(self.db.connection()):
            raise ExternalServiceError("Pilot changes require transactional PostgreSQL READ COMMITTED")

        # Serialize with other pilot changes even before the participant has a row.
        owner = select(User.user_id).where(User.user_id == self.owner).with_for_update()
        if self.db.scalar(owner) is None:
            raise ResourceNotFoundError("Account not found")
        row = self.db.get(CareerPilotRow, self.owner, populate_existing=True)
        current = _state(row)
        if data.revision != current.revision:
            raise ResourceConflictError("Reload the current pilot state")

        if data.action == "save_feedback":
            if row is None or current.consented_at is None:
                raise AuthorizationError("Pilot consent is required")
            if row.reason == data.reason:
                return current
            row.reason = data.reason
        elif data.action == "opt_in":
            if current.consented_at is not None:
                return current
            if row is None:
                row = CareerPilotRow(user_id=self.owner)
                self.db.add(row)
            row.notice_version = PILOT_NOTICE_VERSION
            row.consented_at = datetime.now(timezone.utc)
            row.reason = None
        elif data.action == "delete_feedback":
            if row is None or row.reason is None:
                return current
            row.reason = None
        else:
            if row is None or row.consented_at is None:
                return current
            row.notice_version = None
            row.consented_at = None
            row.reason = None

        row.revision = uuid4()
        result = _state(row)
        self.db.commit()
        return result
