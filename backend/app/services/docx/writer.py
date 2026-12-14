"""Write a ResumeDocumentJSON as a single-column, ATS-friendly Word document."""

import re
from io import BytesIO

from docx import Document
from docx.shared import Pt

from app.schemas.resume_v2 import ResumeDocumentJSON

DOCX_MEDIA_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"


# Word XML cannot hold these; text pulled from PDFs often carries form feeds and similar.
_XML_UNSAFE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]")


def _clean(text: str) -> str:
    return _XML_UNSAFE.sub(" ", text)


def _display_link(link: str) -> str:
    return link.split("://", 1)[-1]


def _join(*parts: str | None) -> str:
    return " · ".join(p for p in parts if p)


def render_docx(doc: ResumeDocumentJSON) -> bytes:
    out = Document()
    out.styles["Normal"].font.name = "Arial"
    out.styles["Normal"].font.size = Pt(10)
    for section in out.sections:
        section.left_margin = section.right_margin = Pt(54)
        section.top_margin = section.bottom_margin = Pt(50)

    out.add_heading(_clean(doc.contact.name), level=0)
    contact = _join(
        doc.contact.email, doc.contact.phone, *[_display_link(link) for link in doc.contact.links]
    )
    if contact:
        out.add_paragraph(_clean(contact))

    def heading(text: str) -> None:
        out.add_heading(_clean(text), level=1)

    def bullets(items: list[str]) -> None:
        for text in items:
            out.add_paragraph(_clean(text), style="List Bullet")

    def entry(title: str, detail: str) -> None:
        para = out.add_paragraph()
        para.paragraph_format.space_after = Pt(0)
        para.add_run(_clean(title)).bold = True
        if detail:
            para.add_run(_clean(f"  {detail}"))

    if doc.summary:
        heading("Summary")
        out.add_paragraph(_clean(doc.summary))

    groups = getattr(doc.skills, "groups", None)
    if groups or doc.skills.hard:
        heading("Technical Skills")
        if groups:
            for group in groups:
                para = out.add_paragraph()
                para.add_run(_clean(f"{group.label}: ")).bold = True
                para.add_run(_clean(", ".join(group.items)))
        else:
            out.add_paragraph(_clean(", ".join(doc.skills.hard)))

    if doc.experience:
        heading("Work Experience")
        for job in doc.experience:
            entry(_join(job.role, job.company), _join(job.dates, job.location))
            bullets([b.text for b in job.bullets])

    if doc.projects:
        heading("Projects")
        for project in doc.projects:
            if project.name:
                entry(project.name, "")
            bullets([b.text for b in project.bullets])

    if doc.education:
        heading("Education")
        for ed in doc.education:
            entry(_join(ed.degree, ed.school), _join(ed.dates, f"GPA {ed.gpa}" if ed.gpa else None))

    if doc.certifications:
        heading("Certifications")
        bullets(doc.certifications)

    buffer = BytesIO()
    out.save(buffer)
    return buffer.getvalue()
