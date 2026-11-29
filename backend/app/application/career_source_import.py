"""Import bounded, private snapshots of material already owned by the caller."""
from hashlib import sha256
import json
import logging
from typing import Literal
from uuid import NAMESPACE_URL, uuid5

from sqlalchemy import Text, case, cast, func, select
from sqlalchemy.orm import Session

from app.application.career_encryption import career_cipher
from app.application.errors import ExternalServiceError, ResourceNotFoundError
from app.core.config import settings
from app.db.transactions import is_transactional_read_committed
from app.models.career import CareerSourceImportReceiptRow, CareerSourceRow
from app.models.job import UserProfile
from app.models.resume_document import ResumeDocument
from app.models.user import User
from app.repositories.career_repository import CareerRepository
from app.schemas.career.persistence import CareerSourceImportProgress
from app.services.resume.upload_workflow import STORAGE_READY

logger = logging.getLogger(__name__)
PAGE_SIZE = 10
MAX_SOURCE_CHARS = 100_000
PROFILE_LIST_FIELDS = (
    "job_titles", "companies", "industries", "experience_descriptions", "degrees",
    "institutions", "programming_languages", "frameworks_libraries", "tools_platforms",
)
ImportOutcome = Literal["imported", "already_imported", "skipped"]


def import_career_sources(db: Session, owner: str, after: str | None) -> CareerSourceImportProgress:
    if not settings.ENABLE_CAREER_SOURCE_IMPORT:
        raise ResourceNotFoundError("Career source import is unavailable")
    if db.get_bind().dialect.name != "postgresql" or not is_transactional_read_committed(db.connection()):
        raise ExternalServiceError("Career source import requires transactional PostgreSQL READ COMMITTED")

    # Same lock order as Career turns and account deletion. A retry reads a fresh committed snapshot.
    subject = select(User.user_id).where(User.user_id == owner).with_for_update(key_share=True)
    if db.scalar(subject) is None:
        raise ResourceNotFoundError("Account not found")

    repo = CareerRepository(db, owner)
    counts = {"imported": 0, "already_imported": 0, "skipped": 0}
    if after is None:
        profile = _profile_snapshot(db, owner)
        if profile is not None:
            counts[_stage_source(repo, profile)] += 1

    # Check length in PostgreSQL before transferring legacy text to the application.
    raw = case((func.length(ResumeDocument.raw_text) <= MAX_SOURCE_CHARS, ResumeDocument.raw_text), else_="")
    resumes = select(ResumeDocument.id, raw).where(
        ResumeDocument.user_id == owner, ResumeDocument.storage_status == STORAGE_READY,
    )
    if after is not None:
        resumes = resumes.where(ResumeDocument.id > after)
    rows = db.execute(resumes.order_by(ResumeDocument.id).limit(PAGE_SIZE + 1).with_for_update(read=True)).all()
    for document_id, content in rows[:PAGE_SIZE]:
        counts[_stage_source(repo, content, document_id)] += 1
    progress = CareerSourceImportProgress(
        imported=counts["imported"], already_imported=counts["already_imported"], skipped=counts["skipped"],
        next_after=rows[PAGE_SIZE - 1][0] if len(rows) > PAGE_SIZE else None,
    )
    db.commit()
    logger.info(
        "career_source_import_completed imported=%d already_imported=%d skipped=%d more=%s",
        progress.imported, progress.already_imported, progress.skipped, progress.next_after is not None,
    )
    return progress


def _profile_snapshot(db: Session, owner: str) -> str | None:
    summary = UserProfile.professional_summary
    fields = [case((func.length(summary) <= 4000, summary)).label("professional_summary")]
    for name in PROFILE_LIST_FIELDS:
        column = getattr(UserProfile, name)
        fields.append(case((func.length(cast(column, Text)) <= MAX_SOURCE_CHARS, column)).label(name))
    profile = db.execute(select(*fields).where(UserProfile.user_id == owner)).mappings().one_or_none()
    if profile is None:
        return None
    content = {}
    if profile["professional_summary"] and profile["professional_summary"].strip():
        content["professional_summary"] = profile["professional_summary"]
    for field in PROFILE_LIST_FIELDS:
        values = profile[field]
        if isinstance(values, list):
            entries = [value.strip()[:400] for value in values[:20] if isinstance(value, str) and value.strip()]
            if entries:
                content[field] = entries
    return json.dumps(content, ensure_ascii=False, sort_keys=True) if content else ""


def _stage_source(repo: CareerRepository, content: str, resume_id: str | None = None) -> ImportOutcome:
    if not content.strip() or len(content) > MAX_SOURCE_CHARS or "\x00" in content:
        return "skipped"
    marker = "legacy-resume-import-v1" if resume_id is not None else "legacy-profile-import-v1"
    db, owner = repo.session, repo.user_id
    origin_id = str(uuid5(NAMESPACE_URL, f"prismpro/{marker}/{owner}/{resume_id or ''}"))
    visible = repo.visible_sources().with_only_columns(CareerSourceRow.id, CareerSourceRow.version)
    receipt = db.get(CareerSourceImportReceiptRow, (owner, origin_id))
    if receipt is not None:
        # A removed or expired snapshot cannot come back on a delayed retry.
        available = db.scalar(visible.where(
            CareerSourceRow.id == receipt.source_id, CareerSourceRow.version == receipt.source_version,
        ))
        return "already_imported" if available else "skipped"
    try:
        raw = content.encode()
    except UnicodeError:
        return "skipped"
    digest = sha256(raw).hexdigest()
    if resume_id is not None:
        same_resume = (
            CareerSourceRow.resume_document_id == resume_id, CareerSourceRow.content_sha256 == digest,
        )
        order = (CareerSourceRow.id, CareerSourceRow.version.desc())
        available = db.execute(visible.where(*same_resume).order_by(*order).limit(1)).one_or_none()
        prior = available or db.execute(select(CareerSourceRow.id, CareerSourceRow.version).where(
            CareerSourceRow.user_id == owner, *same_resume,
        ).order_by(*order).limit(1)).one_or_none()
        if prior is not None:
            db.add(CareerSourceImportReceiptRow(
                user_id=owner, origin_id=origin_id, resume_document_id=resume_id,
                source_id=prior.id, source_version=prior.version,
            ))
            return "already_imported" if available is not None else "skipped"

    db.add(CareerSourceImportReceiptRow(
        user_id=owner, origin_id=origin_id, resume_document_id=resume_id, source_id=origin_id, source_version=1,
    ))
    db.add(CareerSourceRow(
        user_id=owner, id=origin_id, version=1, kind="resume" if resume_id is not None else "candidate_introduction",
        resume_document_id=resume_id, extraction_version=marker, content="", content_sha256=digest,
        import_ciphertext=career_cipher(scope="Career source import").encrypt(raw).decode("ascii"),
    ))
    return "imported"
