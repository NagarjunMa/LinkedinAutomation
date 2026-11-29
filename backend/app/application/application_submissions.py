"""Link a tracked application to the exact grounded artifacts its owner selected."""

import json
from hashlib import sha256

from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.application.career_encryption import career_cipher, open_private_text
from app.application.career_preparation import CareerPreparationService
from app.application.errors import ExternalServiceError, ResourceConflictError, ResourceNotFoundError
from app.application.lineage_service import LineageService
from app.db.transactions import is_transactional_read_committed
from app.models.job import ApplicationSubmissionRow, JobApplication
from app.models.resume_document import ResumeVersion
from app.repositories.resume_repository import ResumeRepository
from app.schemas.application_submission import (
    ApplicationSubmission, ApplicationSubmissionContext, ApplicationSubmissionSnapshot, LinkApplicationSubmission,
)
from app.schemas.career.artifacts import SavedCareerPreparation
from app.schemas.career.common import SourceRef
from app.schemas.career.evidence import EvidenceRevisionRef
from app.schemas.career.lineage import ArtifactRef, ArtifactView
from app.schemas.resume_v2 import ResumeDocumentJSON


class ApplicationSubmissionService:
    def __init__(self, db: Session, owner: str):
        self.db = db
        self.owner = owner
        self.lineage = LineageService(db, owner)
        self.resumes = ResumeRepository(db)

    def get(self, application_id: int) -> ApplicationSubmission | None:
        self._application(application_id)
        row = self.db.get(ApplicationSubmissionRow, (self.owner, application_id))
        return self._view(row, self._snapshot(row)) if row else None

    def link(self, application_id: int, request: LinkApplicationSubmission) -> ApplicationSubmission:
        if self.db.get_bind().dialect.name != "postgresql" or not is_transactional_read_committed(self.db.connection()):
            raise ExternalServiceError("Application submissions require transactional PostgreSQL READ COMMITTED")
        if not self.lineage.career.lock_owner_for_insert():
            raise ResourceNotFoundError("Application not found")
        application = self._application(application_id, lock=True)
        if row := self.db.get(ApplicationSubmissionRow, (self.owner, application_id)):
            snapshot = self._snapshot(row)
            if (request.resume_version_id, request.preparation_version) != (
                snapshot.resume_version_id, snapshot.preparation_version,
            ):
                raise ResourceConflictError("The application already has a saved submission")
            return self._view(row, snapshot)

        owned = self.resumes.get_owned_version(request.resume_version_id, self.owner)
        if owned is None:
            raise ResourceNotFoundError("Résumé version not found")
        version, _ = owned
        artifact = self.lineage.require_grounded_resume(version, lock=True)
        if artifact is None or artifact.kind != "resume" or not artifact.target_id or not version.jd_evaluation_id:
            raise ResourceConflictError("Select a saved grounded résumé")
        jd = SourceRef.model_validate(version.change_set["grounded"]["jd_source"])
        source = self.lineage.career.get_source(jd, include_content=True)
        if source is None or source.kind != "job_description" or not version.source_jd_text:
            raise ResourceConflictError("The exact job description is unavailable")
        if sha256(version.source_jd_text.encode()).hexdigest() != source.content_sha256:
            raise ResourceConflictError("The exact job description is unavailable")
        evidence = _evidence_revisions(artifact)
        if len(evidence) > 500:
            raise ResourceConflictError("The submission has too many evidence revisions")
        snapshot = ApplicationSubmissionSnapshot(
            **request.model_dump(), company=application.job_listing.company, job_title=application.job_listing.title,
            target_id=artifact.target_id, target_role=version.target_role_title, target_seniority=version.seniority,
            job_description=jd, jd_evaluation_id=version.jd_evaluation_id, resume_document_id=version.resume_document_id,
            resume_digest=_resume_digest(version), jd_digest=source.content_sha256, evidence_revisions=evidence,
        )
        if snapshot.preparation_version is not None:
            preparation = self._preparation(snapshot, lock=True)
            if preparation is None or preparation.omitted_entries:
                raise ResourceConflictError("The exact interview preparation is unavailable")
        row = ApplicationSubmissionRow(
            user_id=self.owner, application_id=application.id,
            ciphertext=career_cipher(scope="Application submission").encrypt(snapshot.model_dump_json().encode()).decode(),
        )
        self.db.add(row)
        self.db.flush()
        result = self._view(row, snapshot)
        if result.availability != "available":
            raise ResourceConflictError("The submitted artifacts changed. Refresh before linking.")
        if snapshot.preparation_version is not None and (
            result.preparation is None or result.preparation.omitted_entries
        ):
            raise ResourceConflictError("The exact interview preparation is unavailable")
        self.db.commit()
        return result

    def _application(self, application_id: int, *, lock: bool = False) -> JobApplication:
        query = select(JobApplication).where(JobApplication.user_id == self.owner, JobApplication.id == application_id)
        application = self.db.scalar(query.with_for_update() if lock else query)
        if application is None:
            raise ResourceNotFoundError("Application not found")
        return application

    @staticmethod
    def _snapshot(row: ApplicationSubmissionRow) -> ApplicationSubmissionSnapshot:
        cipher = career_cipher(scope="Application submission")
        try:
            return ApplicationSubmissionSnapshot.model_validate_json(open_private_text(cipher, row.ciphertext))
        except ValidationError:
            raise ExternalServiceError("Saved application submission could not be opened") from None

    def _view(self, row: ApplicationSubmissionRow, snapshot: ApplicationSubmissionSnapshot) -> ApplicationSubmission:
        context = snapshot.model_dump(include=set(ApplicationSubmissionContext.model_fields))
        view = ApplicationSubmission(
            **context, application_id=row.application_id, recorded_at=row.created_at, availability="unavailable",
        )
        owned = self.resumes.get_owned_version(snapshot.resume_version_id, self.owner)
        if owned is None:
            return view
        version, document = owned
        if (document.id, version.jd_evaluation_id, _resume_digest(version)) != (
            snapshot.resume_document_id, snapshot.jd_evaluation_id, snapshot.resume_digest,
        ):
            return view
        source = self.lineage.career.get_source(snapshot.job_description, include_content=True)
        if source is None or source.kind != "job_description" or source.content_sha256 != snapshot.jd_digest:
            return view
        try:
            artifact = self.lineage.get_artifact(ArtifactRef(
                schema_version=1, artifact_id=version.id, version=1,
            ))
            if (artifact.status, artifact.kind, artifact.target_id, _evidence_revisions(artifact)) != (
                "eligible", "resume", snapshot.target_id, snapshot.evidence_revisions,
            ):
                return view
            resume = ResumeDocumentJSON.model_validate(version.parsed_json)
        except (ResourceNotFoundError, ValidationError):
            return view
        return view.model_copy(update={
            "availability": "available", "resume": resume, "job_description_text": self.lineage.career.source_content(source),
            "evidence_revisions": snapshot.evidence_revisions, "preparation": self._preparation(snapshot),
        })

    def _preparation(self, snapshot: ApplicationSubmissionSnapshot, *, lock: bool = False) -> SavedCareerPreparation | None:
        if snapshot.preparation_version is None:
            return None
        try:
            saved = CareerPreparationService(
                self.db, self.owner, snapshot.target_id, snapshot.jd_evaluation_id,
            ).get(snapshot.preparation_version, lock=lock)
        except (ResourceConflictError, ResourceNotFoundError):
            return None
        if saved.jd_source == snapshot.job_description and saved.resume_document_id == snapshot.resume_document_id:
            return saved
        return None


def _resume_digest(version: ResumeVersion) -> str:
    return sha256(json.dumps(version.parsed_json, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def _evidence_revisions(artifact: ArtifactView) -> list[EvidenceRevisionRef]:
    keys = {(ref.evidence_id, ref.revision) for claim in artifact.claims for ref in claim.evidence_revisions}
    return [EvidenceRevisionRef(evidence_id=id_, revision=rev) for id_, rev in sorted(keys)]
