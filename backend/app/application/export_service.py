"""Application orchestration for stored resume exports (PDF and DOCX)."""

import asyncio
import logging
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from fastapi.concurrency import run_in_threadpool
from sqlalchemy.orm import Session

from app.application.errors import (
    ExternalServiceError,
    InvalidOperationError,
    RenderError,
    ResourceNotFoundError,
)
from app.application.credits import paid_operation
from app.application.render_pool import run_render
from app.core.config import settings
from app.models.resume_export import ResumeExport
from app.repositories.export_repository import ResumeExportRepository
from app.repositories.resume_repository import ResumeRepository
from app.schemas.resume_export import Country, ExportRequest, ExportResponse, RoleTemplate
from app.schemas.resume_v2 import ResumeDocumentJSON
from app.services.storage.exceptions import StorageDownloadError, StorageUploadError
from app.services.storage.supabase_storage import get_storage
from app.services.docx.writer import DOCX_MEDIA_TYPE, render_docx
from app.services.pdf.export_options import parse_template_id, sanitize_export_filename
from app.services.pdf.renderer import BlankPdfError, PdfRenderTimeout, render_pdf_from_doc
from app.services.resume.placeholders import require_no_unfilled

_log = logging.getLogger(__name__)

PDF_MEDIA_TYPE = "application/pdf"
_MEDIA_TYPES = {"pdf": PDF_MEDIA_TYPE, "docx": DOCX_MEDIA_TYPE}


@dataclass(frozen=True)
class PdfDownload:
    content: bytes
    filename: str
    page_count: int | None = None
    media_type: str = PDF_MEDIA_TYPE


def media_type_for(ext: str) -> str:
    return _MEDIA_TYPES[ext]


def _ext_of(storage_path: str | None) -> str:
    return "docx" if storage_path and storage_path.endswith(".docx") else "pdf"


class ExportApplicationService:
    def __init__(self, session: Session):
        self.session = session
        self.resumes = ResumeRepository(session)
        self.exports = ResumeExportRepository(session)

    async def create(self, request: ExportRequest, user_id: str) -> ExportResponse:
        (
            resume_document_id,
            country,
            role,
            resume,
        ) = self._resolve_request(request, user_id)
        require_no_unfilled(resume)
        ext = request.format
        filename = sanitize_export_filename(request.filename, ext)

        if request.resume_version_id:
            existing = self.exports.find_reusable(
                user_id, request.resume_version_id, country.value, role.value, ext
            )
            if existing:
                try:
                    url = await run_in_threadpool(_signed_url, existing.storage_path)
                except Exception:
                    _log.warning("export_reuse_failed", exc_info=True)
                else:
                    return ExportResponse(
                        export_id=existing.id,
                        download_url=url,
                        expires_at=_signed_url_expiry(),
                        country=country,
                        role_template=role,
                        filename=filename,
                        format=ext,
                    )

        export_id = str(uuid.uuid4())
        storage_path = f"{user_id}/{export_id}.{ext}"

        def row(path: str = storage_path, **fields) -> ResumeExport:
            return ResumeExport(
                id=export_id,
                user_id=user_id,
                resume_document_id=resume_document_id,
                resume_version_id=request.resume_version_id,
                country=country.value,
                role_template=role.value,
                storage_path=path,
                **fields,
            )

        async def store(content: bytes) -> ExportResponse:
            # A fresh UUID names every export, so the client's no-overwrite upload cannot collide.
            try:
                stored_path = await run_in_threadpool(
                    get_storage().upload, user_id, export_id, content, f"export.{ext}"
                )
            except StorageUploadError as exc:
                raise ExternalServiceError("Export storage is unavailable; please retry") from exc
            try:
                url = await run_in_threadpool(_signed_url, stored_path)
                response = ExportResponse(
                    export_id=export_id,
                    download_url=url,
                    expires_at=_signed_url_expiry(),
                    country=country,
                    role_template=role,
                    filename=filename,
                    format=ext,
                )
                self.exports.add(row(stored_path, status="succeeded", file_size_bytes=len(content)))
                self.session.commit()
            except Exception as exc:
                # The credit is refunded by paid_operation; drop the unsaved row and the orphan file.
                self.session.rollback()
                await run_in_threadpool(_delete_quietly, stored_path)
                if isinstance(exc, StorageDownloadError):
                    raise ExternalServiceError("Export storage is unavailable; please retry") from exc
                raise
            return response

        with paid_operation(self.session, user_id, amount=1, reason="export"):
            try:
                content = await render_export(resume, country.value, role.value, ext)
            except (BlankPdfError, PdfRenderTimeout) as exc:
                self.exports.add(
                    row(
                        status="timed_out" if isinstance(exc, PdfRenderTimeout) else "errored",
                        error_message=str(exc),
                    )
                )
                raise RenderError(render_failure_detail(exc)) from exc

            # Shielded so a cancelled request cannot stop between upload and save: the export is
            # either fully stored and recorded or fully removed, and the charge matches that.
            return await asyncio.shield(store(content))

    def get(self, export_id: str, user_id: str) -> ExportResponse:
        row = self.exports.get_owned_succeeded(export_id, user_id)
        if not row:
            raise ResourceNotFoundError("Export not found")
        return ExportResponse(
            export_id=row.id,
            download_url=_signed_url(row.storage_path),
            expires_at=_signed_url_expiry(),
            country=row.country,
            role_template=row.role_template,
            format=_ext_of(row.storage_path),
        )

    def download(self, export_id: str, user_id: str) -> PdfDownload:
        row = self.exports.get_owned_succeeded(export_id, user_id)
        if not row:
            raise ResourceNotFoundError("Export not found")
        try:
            content = get_storage().download(row.storage_path)
        except Exception as exc:
            raise ResourceNotFoundError("Export file not found") from exc
        ext = _ext_of(row.storage_path)
        return PdfDownload(
            content=content,
            filename=sanitize_export_filename(f"resume-{export_id}", ext),
            media_type=media_type_for(ext),
        )

    def _resolve_request(
        self,
        request: ExportRequest,
        user_id: str,
    ) -> tuple[str, Country, RoleTemplate, ResumeDocumentJSON]:
        if request.resume_version_id:
            owned = self.resumes.get_owned_version(request.resume_version_id, user_id)
            if not owned:
                version = self.resumes.get_version(request.resume_version_id)
                detail = "Version not found" if not version else "Resume document not found"
                raise ResourceNotFoundError(detail)
            version, _ = owned
            if isinstance(version.change_set, dict) and "grounded" in version.change_set:
                raise InvalidOperationError("Download this Tailor version from the tailored résumé library.")
            try:
                country_value, role_value = parse_template_id(
                    request.template_id or version.template_id or "us-swe"
                )
            except ValueError as exc:
                raise InvalidOperationError(str(exc)) from exc
            return (
                version.resume_document_id,
                Country(country_value),
                RoleTemplate(role_value),
                ResumeDocumentJSON.model_validate(version.parsed_json),
            )

        if not (request.resume_document_id and request.country and request.role_template):
            raise InvalidOperationError(
                "Either resume_version_id OR "
                "(resume_document_id + country + role_template) required"
            )
        document = self.resumes.get_owned_ready(request.resume_document_id, user_id)
        if not document:
            raise ResourceNotFoundError("Resume document not found")
        return (
            request.resume_document_id,
            request.country,
            request.role_template,
            ResumeDocumentJSON.model_validate(document.parsed_json),
        )


async def render_export(resume: ResumeDocumentJSON, country: str, role: str, ext: str) -> bytes:
    """Render a resume to PDF on the shared render pool, or to DOCX in the threadpool."""
    if ext == "docx":
        return await run_in_threadpool(render_docx, resume)
    return await run_render(render_pdf_from_doc, resume, country=country, role=role)


def render_failure_detail(exc: Exception) -> str:
    if isinstance(exc, PdfRenderTimeout):
        return "PDF render timed out; please retry"
    return "PDF render produced a blank file; please retry"


def _signed_url(storage_path: str) -> str:
    return get_storage().signed_url(
        storage_path, expires_in=settings.SUPABASE_SIGNED_URL_TTL_SECONDS
    )


def _delete_quietly(storage_path: str) -> None:
    try:
        get_storage().delete(storage_path)
    except Exception:
        _log.warning("export_orphan_cleanup_failed", exc_info=True)


def _signed_url_expiry() -> datetime:
    return datetime.now(timezone.utc) + timedelta(
        seconds=settings.SUPABASE_SIGNED_URL_TTL_SECONDS
    )
