"""Persistence operations for resume export audit records."""

from sqlalchemy.orm import Session

from app.models.resume_export import ResumeExport


class ResumeExportRepository:
    def __init__(self, session: Session):
        self.session = session

    def get_owned_succeeded(self, export_id: str, user_id: str) -> ResumeExport | None:
        row = self.session.get(ResumeExport, export_id)
        if not row or row.user_id != user_id or row.status != "succeeded":
            return None
        return row

    def add(self, export: ResumeExport) -> None:
        self.session.add(export)

    def find_reusable(
        self, user_id: str, version_id: str, country: str, role: str, ext: str
    ) -> ResumeExport | None:
        """Newest stored, succeeded export of this version, template and file type."""
        return (
            self.session.query(ResumeExport)
            .filter(
                ResumeExport.user_id == user_id,
                ResumeExport.resume_version_id == version_id,
                ResumeExport.country == country,
                ResumeExport.role_template == role,
                ResumeExport.status == "succeeded",
                ResumeExport.storage_path.like(f"%.{ext}"),
            )
            .order_by(ResumeExport.created_at.desc())
            .first()
        )
