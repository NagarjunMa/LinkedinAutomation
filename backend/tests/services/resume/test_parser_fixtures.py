"""Parse every committed synthetic fixture and compare it with hand-reviewed expectations.

`resumes/` is checked against `resume_parse_expectations.json`; `anydoc/` against the field
labels and checksums already recorded in its `manifest.json`. No real resume is involved.
"""

import hashlib
import json
from pathlib import Path

import pytest

from app.services.resume.parser import parse_resume

FIXTURES = Path(__file__).parent.parent.parent / "fixtures"
RESUMES = FIXTURES / "resumes"
ANYDOC = FIXTURES / "anydoc"
EXPECTATIONS = {
    key: value
    for key, value in json.loads((FIXTURES / "resume_parse_expectations.json").read_text()).items()
    if not key.startswith("_")
}
MANIFEST = json.loads((ANYDOC / "manifest.json").read_text())
READABLE_ANYDOC = [entry for entry in MANIFEST if entry["fields"]]


def _fixture_files(stem: str) -> list[Path]:
    return sorted(path for path in RESUMES.glob(f"{stem}.*") if path.suffix in (".pdf", ".docx"))


def _summary(doc) -> dict:
    return {
        "name": doc.contact.name,
        "experience": [
            {"role": e.role, "company": e.company, "dates": e.dates, "bullets": len(e.bullets)}
            for e in doc.experience
        ],
        "education": [{"school": e.school, "degree": e.degree} for e in doc.education],
        "skills": len(doc.skills.hard),
        "summary": bool(doc.summary),
    }


def _lookup(doc, dotted: str):
    value = doc
    for part in dotted.split("."):
        value = value[int(part)] if part.isdigit() else getattr(value, part)
    return value


def test_every_committed_resume_fixture_has_an_expectation():
    committed = {path.stem for path in RESUMES.iterdir() if path.suffix in (".pdf", ".docx")}

    assert committed == set(EXPECTATIONS)


@pytest.mark.parametrize("stem", sorted(EXPECTATIONS))
def test_resume_fixture_keeps_every_section_job_and_skill(stem):
    files = _fixture_files(stem)
    assert files, f"no fixture file for {stem}"

    for path in files:
        parsed = parse_resume(path.read_bytes(), path.name)
        assert _summary(parsed) == EXPECTATIONS[stem], path.name
        assert all(entry.bullets for entry in parsed.experience), path.name


@pytest.mark.parametrize("stem", sorted(EXPECTATIONS))
def test_pdf_and_docx_versions_of_a_fixture_parse_the_same(stem):
    files = _fixture_files(stem)
    if len(files) < 2:
        pytest.skip("only one format committed")

    summaries = [_summary(parse_resume(path.read_bytes(), path.name)) for path in files]

    assert all(summary == summaries[0] for summary in summaries)


@pytest.mark.parametrize("entry", READABLE_ANYDOC, ids=lambda entry: entry["file"])
def test_anydoc_fixture_matches_its_manifest_labels(entry):
    content = (ANYDOC / entry["file"]).read_bytes()
    assert hashlib.sha256(content).hexdigest() == entry["sha256"], "fixture changed; rebuild the manifest"

    parsed = parse_resume(content, entry["file"])

    for dotted, expected in entry["fields"].items():
        assert _lookup(parsed, dotted) == expected, dotted


def test_two_column_pdf_is_read_column_by_column():
    parsed = parse_resume((ANYDOC / "columns.pdf").read_bytes(), "columns.pdf")

    assert parsed.contact.name == "Alex Example"
    assert [e.school for e in parsed.education] == ["Example University"]
    assert parsed.skills.hard == ["Python", "SQL"]
    assert "EDUCATION" not in parsed.contact.name


def test_two_column_table_pdf_keeps_name_experience_and_skills():
    parsed = parse_resume((RESUMES / "with_table.pdf").read_bytes(), "with_table.pdf")

    assert parsed.contact.name == "Test User"
    assert [(e.role, e.company) for e in parsed.experience] == [("SWE", "Acme")]
    assert parsed.skills.hard == ["Python", "FastAPI", "PostgreSQL"]


def _plain_pdf(lines: list[tuple[int, int, str]], media_box: str = "0 0 612 792") -> bytes:
    """A one-page PDF with text at exact positions, built without any PDF library."""
    escape = lambda text: text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
    content = "BT /F1 10 Tf\n" + "".join(f"1 0 0 1 {x} {y} Tm ({escape(t)}) Tj\n" for x, y, t in lines) + "ET"
    objects = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        f"<< /Type /Page /Parent 2 0 R /MediaBox [{media_box}] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
        f"<< /Length {len(content)} >>\nstream\n{content}\nendstream",
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    out, offsets = "%PDF-1.4\n", []
    for number, body in enumerate(objects, 1):
        offsets.append(len(out))
        out += f"{number} 0 obj\n{body}\nendobj\n"
    xref = len(out)
    out += f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n" + "".join(f"{o:010d} 00000 n \n" for o in offsets)
    out += f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF"
    return out.encode("latin-1")


def test_single_column_resume_with_right_aligned_dates_is_not_split_into_columns():
    rows = [(36, 740, "Jane Doe"), (36, 716, "EXPERIENCE")]
    y = 692
    for role, company, dates in [
        ("Engineer", "Acme", "2020 - 2022"),
        ("Developer", "Globex", "2018 - 2020"),
        ("Analyst", "Initech", "2016 - 2018"),
    ]:
        rows += [(36, y, f"{role} | {company}"), (520, y, dates), (36, y - 16, "- Built APIs."), (36, y - 32, "- Fixed bugs.")]
        y -= 64

    parsed = parse_resume(_plain_pdf(rows), "one-column.pdf")

    assert [(e.role, e.company, e.dates) for e in parsed.experience] == [
        ("Engineer", "Acme", "2020 - 2022"),
        ("Developer", "Globex", "2018 - 2020"),
        ("Analyst", "Initech", "2016 - 2018"),
    ]
    assert [len(e.bullets) for e in parsed.experience] == [2, 2, 2]


def test_two_column_pdf_whose_page_box_does_not_start_at_zero_still_parses():
    left = ["Jane Doe", "EXPERIENCE", "Engineer | Acme | 2020-2022", "- Built it."]
    right = ["SKILLS", "Python, SQL", "EDUCATION", "BS CS | State U | 2012-2016"]
    rows = [(80, 740 - i * 24, text) for i, text in enumerate(left)]
    rows += [(330, 740 - i * 24, text) for i, text in enumerate(right)]

    parsed = parse_resume(_plain_pdf(rows, media_box="20 20 632 812"), "offset.pdf")

    assert parsed.contact.name == "Jane Doe"
    assert [e.company for e in parsed.experience] == ["Acme"]
    assert parsed.skills.hard == ["Python", "SQL"]
    assert [e.school for e in parsed.education] == ["State U"]
