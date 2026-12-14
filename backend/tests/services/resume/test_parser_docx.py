"""DOCX structure the old parser ignored: tables, section headers and numPr bullets.

Documents are built in-test with python-docx from invented text; no real resume is used.
"""

from io import BytesIO

from docx import Document
from docx.oxml import OxmlElement
from docx.oxml.ns import qn

from app.services.resume.parser import parse_resume


def _to_bytes(doc) -> bytes:
    stream = BytesIO()
    doc.save(stream)
    return stream.getvalue()


def _numbered(paragraph, num_id: str = "1"):
    """Mark a paragraph as a list item the way Word does, without any bullet glyph in the text."""
    ppr = paragraph._p.get_or_add_pPr()
    num_pr = OxmlElement("w:numPr")
    ilvl = OxmlElement("w:ilvl")
    ilvl.set(qn("w:val"), "0")
    num = OxmlElement("w:numId")
    num.set(qn("w:val"), num_id)
    num_pr.append(ilvl)
    num_pr.append(num)
    ppr.append(num_pr)
    return paragraph


def test_numpr_paragraphs_become_bullets_even_without_a_list_style():
    doc = Document()
    for line in ("Jane Doe", "EXPERIENCE", "Engineer | Acme | 2020-2022"):
        doc.add_paragraph(line)
    _numbered(doc.add_paragraph("Built payment APIs."))
    _numbered(doc.add_paragraph("Reduced latency by 40%."))

    parsed = parse_resume(_to_bytes(doc), "resume.docx")

    assert [b.text for b in parsed.experience[0].bullets] == ["Built payment APIs.", "Reduced latency by 40%."]


def test_numid_zero_means_no_list():
    doc = Document()
    for line in ("Jane Doe", "EXPERIENCE", "Engineer | Acme | 2020-2022", "Built things."):
        doc.add_paragraph(line)
    _numbered(doc.add_paragraph("Not a list item"), num_id="0")

    parsed = parse_resume(_to_bytes(doc), "resume.docx")

    assert parsed.experience[0].bullets[0].text.startswith("Built things.")
    assert "•" not in parsed.raw_text


def test_text_inside_table_cells_is_read_in_document_order():
    doc = Document()
    doc.add_paragraph("Jane Doe")
    table = doc.add_table(rows=2, cols=2)
    table.cell(0, 0).text = "EXPERIENCE"
    table.cell(0, 1).text = "Engineer | Acme | 2020-2022"
    table.cell(1, 0).text = "SKILLS"
    table.cell(1, 1).text = "Python, Go"
    doc.add_paragraph("EDUCATION")
    doc.add_paragraph("BS CS | State U | 2012-2016")

    parsed = parse_resume(_to_bytes(doc), "resume.docx")

    assert parsed.contact.name == "Jane Doe"
    assert [(e.role, e.company) for e in parsed.experience] == [("Engineer", "Acme")]
    assert parsed.skills.hard == ["Python", "Go"]
    assert [e.school for e in parsed.education] == ["State U"]


def test_a_resume_that_is_entirely_a_table_still_parses():
    doc = Document()
    table = doc.add_table(rows=1, cols=2)
    left, right = table.rows[0].cells
    left.text = "Jane Doe\njane@example.com\nSKILLS\nPython, Go"
    right.text = "EXPERIENCE\nEngineer | Acme | 2020-2022\n• Built APIs."

    parsed = parse_resume(_to_bytes(doc), "resume.docx")

    assert parsed.contact.name == "Jane Doe"
    assert parsed.contact.email == "jane@example.com"
    assert parsed.experience[0].bullets[0].text == "Built APIs."
    assert parsed.skills.hard == ["Python", "Go"]


def test_nested_tables_are_read():
    doc = Document()
    doc.add_paragraph("Jane Doe")
    outer = doc.add_table(rows=1, cols=1)
    inner = outer.cell(0, 0).add_table(rows=1, cols=1)
    inner.cell(0, 0).text = "SKILLS"
    outer.cell(0, 0).add_paragraph("Python, Go")

    parsed = parse_resume(_to_bytes(doc), "resume.docx")

    assert parsed.skills.hard == ["Python", "Go"]


def test_contact_details_in_the_section_header_are_read():
    doc = Document()
    doc.sections[0].header.paragraphs[0].text = "Jane Doe | jane@example.com | +1 555 0100"
    doc.add_paragraph("SUMMARY")
    doc.add_paragraph("Backend engineer.")

    parsed = parse_resume(_to_bytes(doc), "resume.docx")

    assert parsed.contact.name == "Jane Doe"
    assert parsed.contact.email == "jane@example.com"
    assert parsed.summary == "Backend engineer."


def test_a_header_repeated_across_sections_is_read_once():
    doc = Document()
    doc.sections[0].header.paragraphs[0].text = "Jane Doe"
    doc.add_paragraph("SUMMARY")
    doc.add_paragraph("Backend engineer.")
    doc.add_section()
    doc.add_paragraph("More text.")

    parsed = parse_resume(_to_bytes(doc), "resume.docx")

    assert parsed.raw_text.count("Jane Doe") == 1


def test_tab_separated_dates_stay_on_the_job_line():
    doc = Document()
    for line in ("Jane Doe", "EXPERIENCE", "Engineer | Acme\tJan 2020 - Present"):
        doc.add_paragraph(line)
    doc.add_paragraph("Built APIs.", style="List Bullet")

    parsed = parse_resume(_to_bytes(doc), "resume.docx")

    assert parsed.experience[0].dates == "Jan 2020 - Present"
    assert parsed.experience[0].bullets[0].text == "Built APIs."


def test_a_document_with_very_many_sections_still_parses():
    doc = Document()
    doc.add_paragraph("Jane Doe")
    doc.add_paragraph("SUMMARY")
    doc.add_paragraph("Backend engineer.")
    for _ in range(1200):
        doc.add_section()

    parsed = parse_resume(_to_bytes(doc), "many-sections.docx")

    assert parsed.contact.name == "Jane Doe"
    assert parsed.summary == "Backend engineer."
