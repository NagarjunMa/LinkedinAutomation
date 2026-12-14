from io import BytesIO

from docx import Document

from app.schemas.resume_v2 import Bullet, ExperienceEntry
from app.services.docx.writer import render_docx
from tests.fixtures.resume_doc_json import make_resume


def _read(doc):
    return Document(BytesIO(render_docx(doc)))


def test_docx_has_real_headings_and_list_bullets():
    parsed = _read(make_resume())
    heading_texts = [p.text for p in parsed.paragraphs if p.style.name.startswith("Heading")]
    assert "Work Experience" in heading_texts
    bullets = [p.text for p in parsed.paragraphs if p.style.name == "List Bullet"]
    assert "Cut p99 latency 38% by rewriting the auth path." in bullets
    assert not parsed.tables  # single column, no layout tables


def test_docx_prints_links_without_scheme_and_keeps_contact():
    text = "\n".join(p.text for p in _read(make_resume()).paragraphs)
    assert "jane@example.com" in text
    assert "github.com/janedoe" in text
    assert "https://" not in text


def test_docx_skips_empty_sections():
    doc = make_resume()
    doc.summary = None
    doc.experience = [ExperienceEntry(company="A", role="B", bullets=[Bullet(id="x", text="t", raw_text="t")])]
    doc.projects, doc.certifications, doc.education = [], [], []
    headings = [p.text for p in _read(doc).paragraphs if p.style.name.startswith("Heading")]
    assert "Summary" not in headings and "Projects" not in headings


def test_docx_survives_control_characters_from_pdf_text():
    doc = make_resume()
    doc.summary = "Builder\x0cof systems\x00"
    doc.contact.name = "Jane\x0bDoe"
    doc.experience[0].bullets[0].text = "Cut latency\x0c38%"
    doc.skills.hard = ["Py\x1fthon"]
    text = "\n".join(p.text for p in _read(doc).paragraphs)
    assert "Cut latency 38%" in text and "\x0c" not in text
