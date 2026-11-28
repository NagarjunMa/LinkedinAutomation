"""Persistence operations for JD evaluations."""

import json
from hashlib import sha256

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.jd_evaluation import JDEvaluation


class JDEvaluationRepository:
    def __init__(self, session: Session):
        self.session = session

    def get_owned(self, evaluation_id: str, user_id: str) -> JDEvaluation | None:
        row = self.session.get(JDEvaluation, evaluation_id)
        return row if row and row.user_id == user_id else None

    def current_owned(self, evaluation_id: str, user_id: str, *, lock: bool = False) -> JDEvaluation | None:
        query = select(JDEvaluation).where(
            JDEvaluation.id == evaluation_id, JDEvaluation.user_id == user_id,
        ).execution_options(populate_existing=True)
        return self.session.scalar(query.with_for_update(read=True) if lock else query)

    def get(self, evaluation_id: str | None) -> JDEvaluation | None:
        return self.session.get(JDEvaluation, evaluation_id) if evaluation_id else None

    def add(self, evaluation: JDEvaluation) -> None:
        self.session.add(evaluation)


def jd_extraction_digest(data: dict) -> str:
    return sha256(json.dumps(data, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
