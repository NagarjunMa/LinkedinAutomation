"""Version and review target preparation while rechecking exact evidence citations."""

from datetime import datetime, timezone
from hashlib import sha256

from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session, defer

from app.application.career_encryption import career_cipher, open_private_text
from app.application.career_service import CareerApplicationService
from app.application.errors import ExternalServiceError, InvalidOperationError, ResourceConflictError, ResourceNotFoundError
from app.application.evidence_service import EvidenceService
from app.models.career_lineage import CareerPreparationRow as Version
from app.models.jd_evaluation import JDEvaluation
from app.repositories.jd_repository import JDEvaluationRepository, jd_extraction_digest
from app.schemas.career.artifacts import (
    CareerArtifactPreview, CareerPreparationVersion, GenerateCareerPreparation, InterviewStory, SavedCareerPreparation,
)


class CareerPreparationService:
    def __init__(self, db: Session, owner: str, target_id: str, evaluation_id: str):
        self.db = db
        self.career = CareerApplicationService(db, owner)
        self.evidence = EvidenceService(db, owner)
        self.target_id = target_id
        self.evaluation_id = evaluation_id
        self.versions = select(Version).where(
            Version.user_id == owner, Version.target_id == target_id, Version.evaluation_id == evaluation_id,
        )

    def history(self, before: int | None) -> list[CareerPreparationVersion]:
        self._context()
        query = self.versions.options(defer(Version.ciphertext))
        if before is not None:
            query = query.where(Version.version < before)
        return [_version(row) for row in self.db.scalars(query.order_by(Version.version.desc()).limit(50))]

    def generate(self, request: GenerateCareerPreparation) -> SavedCareerPreparation:
        matching = self.versions.where(Version.request_id == request.request_id)
        if row := self.db.scalar(matching):
            return self._replay(row, request)
        preview = self.career.preview_career_artifacts(self.target_id, self.evaluation_id)
        # The preview holds the target lock through insert. Recheck the request and head under that lock.
        if row := self.db.scalar(matching):
            return self._replay(row, request)
        latest = self.db.scalar(self.versions.with_only_columns(Version.version).order_by(Version.version.desc()).limit(1))
        if latest != request.previous_version:
            raise ResourceConflictError("Preparation history changed. Refresh before generating another version.")
        row = Version(
            user_id=self.evidence.owner, target_id=self.target_id, evaluation_id=self.evaluation_id,
            version=(latest or 0) + 1, request_id=request.request_id,
            ciphertext=career_cipher(scope="Career preparation").encrypt(preview.model_dump_json().encode()).decode(),
        )
        self.db.add(row)
        self.db.flush()
        result = SavedCareerPreparation(**preview.model_dump(), **_version(row).model_dump(), omitted_entries=0)
        self.db.commit()
        return result

    def get(self, version: int, *, review: bool = False, lock: bool = False) -> SavedCareerPreparation:
        lock = lock or review
        if lock and not self.career.repo.lock_owner_for_insert():
            raise ResourceNotFoundError("Account not found")
        query = self.versions.where(Version.version == version)
        row = self.db.scalar(query)
        if row is None:
            raise ResourceNotFoundError("Preparation version not found")
        result = self._view(row, review=review, lock=lock)
        # Acquire the preparation row lock after its source and evaluation locks.
        if lock and not review and self.db.scalar(
            query.with_only_columns(Version.version).with_for_update(read=True),
        ) is None:
            raise ResourceNotFoundError("Preparation version not found")
        return result

    def _replay(self, row: Version, request: GenerateCareerPreparation) -> SavedCareerPreparation:
        if request.previous_version != (row.version - 1 or None):
            raise ResourceConflictError("This generation request was used with another version.")
        return self._view(row)

    def _context(self) -> JDEvaluation:
        self.career.get_target(self.target_id)
        return self._evaluation()

    def _evaluation(self, *, lock: bool = False, snapshot: CareerArtifactPreview | None = None) -> JDEvaluation:
        row = JDEvaluationRepository(self.db).current_owned(self.evaluation_id, self.evidence.owner, lock=lock)
        if row is None:
            raise ResourceNotFoundError("Job analysis not found")
        if snapshot and (row.resume_document_id, sha256(row.jd_text.encode()).hexdigest(),
                         jd_extraction_digest(row.extracted_requirements)) != (
            snapshot.resume_document_id, snapshot.jd_text_sha256, snapshot.jd_extraction_sha256,
        ):
            raise ResourceConflictError("The saved job analysis changed.")
        return row

    def _view(self, row: Version, *, review: bool = False, lock: bool = False) -> SavedCareerPreparation:
        cipher = career_cipher(scope="Career preparation")
        try:
            snapshot = CareerArtifactPreview.model_validate_json(open_private_text(cipher, row.ciphertext))
        except ValidationError:
            raise ExternalServiceError("Saved career preparation could not be opened") from None
        if (snapshot.target_id, snapshot.jd_evaluation_id) != (row.target_id, row.evaluation_id):
            raise ExternalServiceError("Saved career preparation could not be opened")
        evaluation = self._context()
        if not self.career.repo.ready_resume(evaluation.resume_document_id):
            raise ResourceConflictError("The preparation résumé is unavailable.")
        if lock and self.career.repo.get_source(snapshot.jd_source, lock=True) is None:
            raise ResourceConflictError("The preparation job description changed.")
        entries = (snapshot.stories, snapshot.brief, snapshot.learning_plan)
        refs = {(item.evidence.evidence_id, item.evidence.revision)
                for group in entries for item in group if item.evidence is not None}
        for story in snapshot.stories:
            refs.update((ref.evidence_id, ref.revision) for ref in (
                story.context_evidence, story.constraint_evidence, story.result_evidence,
            ) if ref is not None)
        if lock:
            try:
                self.evidence.lock_eligible_revisions(refs)
            except InvalidOperationError:
                raise ResourceConflictError("Preparation evidence changed. Generate a new version to review.") from None
            target = self.career.repo.get_target(self.target_id, lock=True)
        else:
            target = self.career.repo.get_target(self.target_id)
        if target is None or target.status != "active" or (target.jd_source_id, target.jd_source_version) != (
            snapshot.jd_source.source_id, snapshot.jd_source.source_version,
        ):
            raise ResourceConflictError("The preparation target changed.")
        self._evaluation(lock=lock, snapshot=snapshot)
        jd = self.career.repo.get_source(snapshot.jd_source)
        if jd is None or jd.content_sha256 != snapshot.jd_text_sha256:
            raise ResourceConflictError("The preparation job description changed.")
        current = set(self.db.execute(self.evidence.eligible_keys({id_ for id_, _ in refs})).tuples())
        stories, brief, learning = [
            [item for item in group if item.evidence is None or (item.evidence.evidence_id, item.evidence.revision) in current]
            for group in entries
        ]
        removed_blocks = 0
        for story in stories:
            removed_blocks += _redact_story(story, current)
        if lock and not refs.issubset(current):
            raise ResourceConflictError("Preparation evidence changed. Generate a new version to review.")
        if review:
            # Reload after the target lock so simultaneous reviews preserve the first timestamp.
            self.db.refresh(row, ["reviewed_at"])
            if row.reviewed_at is None:
                row.reviewed_at = datetime.now(timezone.utc)
        result = SavedCareerPreparation(
            **snapshot.model_dump(exclude={"stories", "brief", "learning_plan"}), **_version(row).model_dump(),
            stories=stories, brief=brief, learning_plan=learning,
            omitted_entries=sum(map(len, entries)) - len(stories) - len(brief) - len(learning) + removed_blocks,
        )
        if review:
            self.db.commit()
        return result


def _version(row: Version) -> CareerPreparationVersion:
    return CareerPreparationVersion(version=row.version, created_at=row.created_at, reviewed_at=row.reviewed_at)


def _redact_story(story: InterviewStory, current: set[tuple[str, int]]) -> int:
    removed = 0
    for ref, fields in (
        (story.context_evidence, ("context", "context_evidence")),
        (story.constraint_evidence, ("constraint", "constraint_evidence")),
        (story.result_evidence, ("result", "metric", "result_evidence", "result_ownership")),
    ):
        if ref and (ref.evidence_id, ref.revision) not in current:
            for field in fields:
                setattr(story, field, None)
            if "result" in fields:
                story.result_qualifiers = []
            removed += 1
    return removed
