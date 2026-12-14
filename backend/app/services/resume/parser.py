import uuid
import re
from itertools import islice
from io import BytesIO
import pdfplumber
from docx import Document as DocxDocument
from docx.oxml.ns import qn
from app.core.config import settings
from app.schemas.resume_v2 import (
    ResumeDocumentJSON, Contact, ExperienceEntry, EducationEntry,
    Skills, SkillGroup, Bullet, ProjectEntry,
)
from app.services.resume.file_security import (
    ResumeFileComplexityError,
    ResumeFileError,
    validate_resume_bytes,
)


def parse_resume(content: bytes, filename: str) -> ResumeDocumentJSON:
    ext = filename.lower().rsplit(".", 1)[-1]
    validate_resume_bytes(content, ext)
    try:
        if ext == "pdf":
            return _parse_pdf(content)
        if ext == "docx":
            return _parse_docx(content)
    except ResumeFileError:
        raise
    except Exception as exc:
        raise ResumeFileError("Resume could not be parsed") from exc
    raise ResumeFileError("Only PDF and DOCX files are supported")


# ── PDF ──────────────────────────────────────────────────────────────────────

def _parse_pdf(content: bytes) -> ResumeDocumentJSON:
    with pdfplumber.open(BytesIO(content)) as pdf:
        if len(pdf.pages) > settings.MAX_PDF_PAGES:
            raise ResumeFileComplexityError("PDF exceeds the maximum page count")
        pages: list[str] = []
        extracted_chars = 0
        for page in pdf.pages:
            text = _extract_page_text(page)
            extracted_chars += len(text)
            if extracted_chars > settings.MAX_EXTRACTED_TEXT_CHARS:
                raise ResumeFileComplexityError("Resume text exceeds the processing limit")
            pages.append(text)
    raw_text = "\n".join(pages)
    if not raw_text.strip():
        raise ResumeFileError("Resume does not contain readable text")
    return _structure_from_text(raw_text)


def _extract_page_text(page) -> str:
    """Read a two-column page one column at a time so lines are not interleaved."""
    gutter = _column_gutter(page)
    if gutter is None:
        return page.extract_text() or ""
    # Some PDFs have a page box that does not start at (0, 0); crop inside the page's own box.
    x0, top, x1, bottom = page.bbox
    try:
        left_box = page.crop((x0, top, gutter, bottom))
        right_box = page.crop((gutter, top, x1, bottom))
    except ValueError:
        return page.extract_text() or ""
    left = left_box.extract_text() or ""
    right = right_box.extract_text() or ""
    # Read the column that starts higher first: a name or title often tops one column.
    left_top = min((float(w["top"]) for w in left_box.extract_words()), default=0.0)
    right_top = min((float(w["top"]) for w in right_box.extract_words()), default=0.0)
    if right_top + 10 < left_top:
        left, right = right, left
    return f"{left}\n{right}"


_DATEISH_WORD_RE = re.compile(
    r"^(?:\d{1,4}|\d{1,2}[/.]\d{4}|[-–—]|to|present|current|now|"
    r"(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?)$",
    re.I,
)


def _column_gutter(page) -> float | None:
    """x position of a blank vertical gutter between two text columns, or None.

    Adapted from the ATS simulator's column detection. That detector asks whether a
    layout is multi-column for scoring; this one needs the split position, and must also
    fire on short pages with few words per line, so it looks for a band that no word
    crosses and then checks both sides really are columns with aligned left edges.
    """
    words = page.extract_words()
    if len(words) < 12:
        return None
    width = float(page.width)
    low, high = width * 0.25, width * 0.75
    spans = sorted(
        (max(float(w["x0"]), low), min(float(w["x1"]), high))
        for w in words
        if float(w["x1"]) > low and float(w["x0"]) < high
    )
    free: list[tuple[float, float]] = []
    cursor = low
    for start, end in spans:
        if start - cursor > 0:
            free.append((cursor, start))
        cursor = max(cursor, end)
    if high - cursor > 0:
        free.append((cursor, high))
    if not free:
        return None
    gap_start, gap_end = max(free, key=lambda g: g[1] - g[0])
    if gap_end - gap_start < max(10.0, width * 0.02):
        return None
    gutter = (gap_start + gap_end) / 2

    def line_starts(side: list[dict]) -> list[float]:
        rows: dict[int, float] = {}
        for word in side:
            key = round(float(word["top"]) / 3)
            rows[key] = min(rows.get(key, float("inf")), float(word["x0"]))
        return list(rows.values())

    left_rows = line_starts([w for w in words if float(w["x1"]) <= gap_start])
    right_words = [w for w in words if float(w["x0"]) >= gap_end]
    right_rows = line_starts(right_words)
    if len(left_rows) < 3 or len(right_rows) < 3:
        return None
    # Dates right-aligned beside a single column of text are not a second column.
    dateish = sum(1 for w in right_words if _DATEISH_WORD_RE.match(w["text"]))
    if dateish / len(right_words) >= 0.7:
        return None
    # A real column starts its lines at one x. Right-aligned dates in a single column do not.
    ordered = sorted(right_rows)
    median = ordered[len(ordered) // 2]
    aligned = sum(1 for x in right_rows if abs(x - median) <= 8)
    if aligned / len(right_rows) < 0.6:
        return None
    return gutter


# ── DOCX ─────────────────────────────────────────────────────────────────────

_MAX_TABLE_DEPTH = 4
# python-docx resolves "same as previous" headers recursively, so reading every section of a
# file with thousands of them exhausts the stack. A resume's header lives in the first few.
_MAX_HEADER_SECTIONS = 5
_W_P, _W_TBL, _W_TR, _W_TC = (qn(tag) for tag in ("w:p", "w:tbl", "w:tr", "w:tc"))
_W_PPR, _W_PSTYLE, _W_NUMPR, _W_NUMID, _W_VAL = (
    qn(tag) for tag in ("w:pPr", "w:pStyle", "w:numPr", "w:numId", "w:val")
)


def _docx_paragraph_lines(paragraph) -> list[str]:
    text = paragraph.text.replace("\t", "  ").replace("\xa0", " ")
    parts = [part.strip() for part in text.split("\n") if part.strip()]
    if not parts:
        return []
    ppr = paragraph.find(_W_PPR)
    is_bullet = False
    if ppr is not None:
        style = ppr.find(_W_PSTYLE)
        style_id = (style.get(_W_VAL) if style is not None else "") or ""
        numpr = ppr.find(_W_NUMPR)
        num_id = numpr.find(_W_NUMID) if numpr is not None else None
        in_list = numpr is not None and (num_id is None or num_id.get(_W_VAL) != "0")
        is_bullet = in_list or "list" in style_id.lower() or "bullet" in style_id.lower()
    if is_bullet and not BULLET_RE.match(parts[0]):
        parts[0] = f"• {parts[0]}"
    return parts


def _docx_container_lines(container, depth: int = 0) -> list[str]:
    """Walk paragraphs and tables in document order, including text inside table cells."""
    lines: list[str] = []
    for child in container.iterchildren():
        if child.tag == _W_P:
            lines.extend(_docx_paragraph_lines(child))
        elif child.tag == _W_TBL and depth < _MAX_TABLE_DEPTH:
            for row in child.iterchildren(_W_TR):
                for cell in row.iterchildren(_W_TC):
                    lines.extend(_docx_container_lines(cell, depth + 1))
    return lines


def _docx_lines(doc) -> list[str]:
    header_lines: list[str] = []
    seen: set[tuple[str, ...]] = set()
    for section in islice(doc.sections, _MAX_HEADER_SECTIONS):
        headers = [section.header]
        if section.different_first_page_header_footer:
            headers.append(section.first_page_header)
        for header in headers:
            lines = _docx_container_lines(header._element)
            key = tuple(lines)
            if lines and key not in seen:
                seen.add(key)
                header_lines.extend(lines)
    return header_lines + _docx_container_lines(doc.element.body)


def _parse_docx(content: bytes) -> ResumeDocumentJSON:
    doc = DocxDocument(BytesIO(content))
    raw_text = "\n".join(_docx_lines(doc))
    if len(raw_text) > settings.MAX_EXTRACTED_TEXT_CHARS:
        raise ResumeFileComplexityError("Resume text exceeds the processing limit")
    if not raw_text.strip():
        raise ResumeFileError("Resume does not contain readable text")
    return _structure_from_text(raw_text)


# ── Sections ─────────────────────────────────────────────────────────────────

def _structure_from_text(raw_text: str) -> ResumeDocumentJSON:
    """Heuristic section splitter. Good enough for v1; LLM-augmented later."""
    sections = _split_sections(raw_text)
    contact = _extract_contact(sections.get("header", raw_text[:500]))
    education_block = sections.get("education", "")
    certification_block = sections.get("certifications", "")
    combined = sections.get("education_certs", "")
    if combined:
        education_lines, certification_lines = _split_education_and_certifications(combined)
        education_block = "\n".join(filter(None, [education_block, *education_lines]))
        certification_block = "\n".join(filter(None, [certification_block, *certification_lines]))
    return ResumeDocumentJSON(
        contact=contact,
        summary=sections.get("summary") or None,
        experience=_extract_experience(sections.get("experience", "")),
        education=_extract_education(education_block),
        skills=_extract_skills(sections.get("skills", "")),
        projects=_extract_projects(sections.get("projects", "")),
        certifications=_extract_certifications(certification_block),
        raw_text=raw_text,
    )


SECTION_HEADERS = {
    "experience": [
        "experience", "work experience", "employment", "professional experience", "work history",
        "employment history", "career history", "relevant experience", "professional background",
    ],
    "education": ["education", "academic", "academics", "academic background", "education and training"],
    "skills": [
        "skills", "technical skills", "core competencies", "skills and tools", "skills and technologies",
        "tools and technologies", "technologies", "technical proficiencies", "technical expertise",
        "key skills", "top skills", "areas of expertise",
    ],
    "summary": ["summary", "profile", "objective", "professional summary", "career summary", "about", "about me"],
    "projects": [
        "projects", "notable projects", "selected projects", "personal projects",
        "academic projects", "side projects",
    ],
    "certifications": [
        "certifications", "certification", "licenses", "licenses and certifications",
        "certifications and licenses", "licences and certifications",
    ],
}
# Sections the structure has no slot for. They still end the previous section so their
# lines are not glued onto its last bullet; the text stays in raw_text.
_SINK_HEADERS = {
    "awards", "honors", "honours", "awards and honors", "honors and awards", "publications",
    "languages", "interests", "hobbies", "volunteer", "volunteering", "volunteer experience",
    "activities", "extracurricular activities", "references", "additional information",
    "achievements", "patents", "speaking",
}
_SIDEBAR_HEADERS = {"contact", "contact information"}
_STANDALONE_ONLY_HEADINGS = {"technologies"}
_TAIL_WORDS = {"tools": "skills", "tool": "skills", "technologies": "skills", "technology": "skills",
               "training": "education", "awards": "other", "honors": "other"}
_ALIAS_TO_SECTION = {alias: section for section, aliases in SECTION_HEADERS.items() for alias in aliases}


def _normalise_heading(text: str) -> str:
    text = text.replace("&", " and ").replace("/", " and ").lower()
    text = re.sub(r"[^a-z\s]", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def _heading_section(head: str) -> str | None:
    if head in _ALIAS_TO_SECTION:
        return _ALIAS_TO_SECTION[head]
    if head in _SINK_HEADERS:
        return "other"
    if head in _SIDEBAR_HEADERS:
        return "header"
    parts = [part.strip() for part in head.split(" and ")]
    if len(parts) < 2:
        return None
    sections: list[str] = []
    for part in parts:
        section = _ALIAS_TO_SECTION.get(part) or _TAIL_WORDS.get(part) or ("other" if part in _SINK_HEADERS else None)
        if section is None:
            return None
        sections.append(section)
    if "education" in sections and "certifications" in sections:
        return "education_certs"
    return sections[0]


def _match_heading(line: str) -> tuple[str, str, str] | None:
    """Return (section, inline text after a colon, normalised heading) when the line is a heading."""
    text = line.strip()
    if not text or len(text) > 90 or BULLET_RE.match(text):
        return None
    head, colon, rest = text.partition(":")
    inline = rest.strip() if colon else ""
    normalised = _normalise_heading(head)
    if not normalised or len(normalised.split()) > 5:
        return None
    section = _heading_section(normalised)
    if section is None:
        return None
    if inline:
        # "Experience: 5 years of Python" is a sentence, and "Languages: Python" is a skills row.
        if section in ("experience", "other", "header"):
            return None
        # "Technologies: Python, AWS" is a stack line under a job or project, not a new section.
        if normalised in _STANDALONE_ONLY_HEADINGS:
            return None
    return section, inline, normalised


_NAME_TOKEN_RE = re.compile(r"^[A-Z][A-Za-z.'’-]*$")
_ROLE_WORD_RE = re.compile(
    r"\b(?:engineer|developer|manager|analyst|scientist|intern|internship|lead|director|consultant|"
    r"architect|designer|specialist|associate|officer|administrator|coordinator|researcher|programmer|"
    r"founder|president|assistant|technician|trainee|sde|swe|head|vp|owner|strategist|advisor|"
    r"representative|executive|writer|editor|teacher|professor|instructor)\b",
    re.I,
)


def _is_name_like(text: str) -> bool:
    tokens = text.split()
    return 2 <= len(tokens) <= 4 and all(_NAME_TOKEN_RE.match(t) for t in tokens) and not _match_heading(text)


def _is_name_line(lines: list[str], index: int) -> bool:
    """A person's name followed by a headline, as in the top block of a LinkedIn PDF."""
    if not _is_name_like(lines[index].strip()) or index + 1 >= len(lines):
        return False
    headline = lines[index + 1].strip()
    return bool(_ROLE_WORD_RE.search(headline) or " at " in headline.lower() or "|" in headline)


def _split_sections(raw: str) -> dict[str, str]:
    lines = raw.splitlines()
    out: dict[str, list[str]] = {"header": []}
    current = "header"
    sidebar = False  # LinkedIn PDFs put Contact / Top Skills before the name.
    for index, line in enumerate(lines):
        heading = _match_heading(line)
        if heading and heading[0] == "other" and current == "skills":
            continue  # "Languages" / "Tools" style sub-headings inside Skills; keep the skills below them
        if heading:
            current, inline, normalised = heading
            if normalised in _SIDEBAR_HEADERS or normalised == "top skills":
                sidebar = True
            elif current in ("experience", "education", "summary", "projects"):
                sidebar = False
            out.setdefault(current, [])
            if inline:
                out[current].append(inline)
            continue
        if sidebar and current in ("skills", "other", "certifications") and out.get(current) and _is_name_line(lines, index):
            current = "header"
            sidebar = False
        out.setdefault(current, []).append(line)
    return {k: "\n".join(v).strip() for k, v in out.items()}


# ── Contact ──────────────────────────────────────────────────────────────────

_EMAIL_RE = re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+")
_PHONE_RE = re.compile(r"[\+\d][\d\s\-\(\)]{7,}")


def _name_from_line(line: str) -> str:
    candidate = re.split(r"\s+[|·•]\s+|\s*\|\s*", line, maxsplit=1)[0]
    email = _EMAIL_RE.search(candidate)
    if email:
        candidate = candidate[: email.start()]
    phone = _PHONE_RE.search(candidate)
    if phone:
        candidate = candidate[: phone.start()]
    return candidate.strip(" ,;-–—")


def _find_name(lines: list[str]) -> str:
    if not lines:
        return "Unknown"
    first = _name_from_line(lines[0])
    first_normalised = _normalise_heading(first)
    if first and "@" not in first and not re.search(r"\d", first) and first_normalised not in (
        _SIDEBAR_HEADERS | {"top skills", "languages", "certifications"}
    ):
        return first
    for index, line in enumerate(lines):
        if _is_name_line(lines, index) or (_is_name_like(line.strip()) and "@" not in line):
            return line.strip()
    return first or "Unknown"


def _extract_contact(header_block: str) -> Contact:
    lines = [line.strip() for line in header_block.splitlines() if line.strip()]
    name = _find_name(lines)
    email_match = _EMAIL_RE.search(header_block)
    email = email_match.group(0) if email_match else None
    phone_m = _PHONE_RE.search(header_block)
    links = _extract_links(header_block)
    return Contact(name=name, email=email, phone=phone_m.group(0).strip() if phone_m else None, links=links)


_LINK_RE = re.compile(
    r"(?:(?:https?://|www\.)[^\s|,;]+|(?:linkedin\.com|github\.com)/[^\s|,;]+)",
    re.I,
)


def _extract_links(header_block: str) -> list[str]:
    """Return de-duplicated portfolio links without trailing sentence punctuation."""
    links: list[str] = []
    for match in _LINK_RE.finditer(header_block):
        link = match.group(0).rstrip(".])}")
        if link.lower().startswith("www."):
            link = f"https://{link}"
        elif "://" not in link:
            link = f"https://{link}"
        if link not in links:
            links.append(link)
    return links


# ── Dates, bullets and shared line helpers ───────────────────────────────────

MONTH = r"(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?"
_DATE_TOKEN = rf"(?:(?:{MONTH}\s+)?\d{{4}}|\d{{1,2}}\s*[/.]\s*\d{{4}}|\d{{4}}\s*[/.]\s*\d{{1,2}})"
_DATE_END = rf"(?:{_DATE_TOKEN}|present|current|now|today|ongoing)"
DATE_RANGE_RE = re.compile(
    rf"(?<![\w/])(?P<dates>{_DATE_TOKEN}(?:\s+(?:to|until|through)\s+|\s*[-–—]\s*){_DATE_END})(?![\w])",
    re.I,
)
# Bullet glyphs, including Word's Symbol-font private-use bullets (U+F0xx). Dash-like markers
# and asterisks must be followed by a space so "-5%" or "—" inside text is not a bullet.
BULLET_RE = re.compile(
    r"^\s*(?:[•●◦▪■□○➢➤▶►‣⁃∙✓✔-]\s*"
    r"|[\-\*–—·]\s+)"
    r"[​﻿]?\s*(?P<text>.+)"
)


def _extract_date(text: str) -> tuple[str, str | None]:
    match = DATE_RANGE_RE.search(text)
    if not match:
        return text.strip(), None
    dates = match.group("dates").strip()
    remaining = f"{text[:match.start()]} {text[match.end():]}".strip(" |,-")
    return re.sub(r"\s{2,}", " ", remaining).strip(), dates


def _clean_remaining(text: str) -> str:
    """Tidy what is left of a line after its dates are removed."""
    text = re.sub(r"\(\s*\)|\[\s*\]", "", text)
    text = re.sub(r"\s{2,}", " ", text)
    return text.strip(" |,;-–—·")


def _ends_sentence(text: str) -> bool:
    return text.rstrip().endswith((".", "!", "?"))


def _new_bullet(text: str) -> Bullet:
    return Bullet(id=str(uuid.uuid4())[:8], text=text, raw_text=text)


def _append_to_bullet(bullet: Bullet, extra: str) -> None:
    bullet.text = f"{bullet.text} {extra}"
    bullet.raw_text = f"{bullet.raw_text} {extra}"


def _split_pipe_parts(line: str) -> list[str]:
    return [p.strip() for p in re.split(r"\s+\|\s+", line) if p.strip()]


def _split_standard_parts(line: str) -> list[str]:
    """Split legacy pipe rows and canonical export rows without losing location text."""
    if re.search(r"\s+\|\s+", line):
        return _split_pipe_parts(line)
    return [part.strip() for part in re.split(r"\s+·\s+", line) if part.strip()]


def _split_name_location(value: str, *, allow_single_location: bool = False) -> tuple[str, str | None]:
    parts = [part.strip() for part in value.split(",") if part.strip()]
    if len(parts) >= 3:
        return ", ".join(parts[:-2]), ", ".join(parts[-2:])
    if allow_single_location and len(parts) == 2:
        return parts[0], parts[1]
    return value.strip(), None


# ── Experience ───────────────────────────────────────────────────────────────

def _split_job_text(text: str) -> tuple[str | None, str | None, str | None]:
    """Split a job line (dates already removed) into (role, company, location).

    A part that is None means the line did not say; the caller may pair it with a neighbour.
    """
    parts = _split_standard_parts(text)
    if len(parts) >= 3:
        return parts[0], parts[1], " | ".join(parts[2:])
    if len(parts) == 2:
        company, location = _split_name_location(parts[1])
        return parts[0], company, location

    at_parts = re.split(r"\s+at\s+", text, maxsplit=1, flags=re.I)
    if len(at_parts) == 2:
        company, location = _split_name_location(at_parts[1])
        return at_parts[0].strip(), company, location

    pair = re.split(r"\s+[—–-]\s+", text, maxsplit=1)
    if len(pair) == 1 and "," in text:
        pair = [piece.strip() for piece in text.split(",", 1)]
    if len(pair) == 2 and all(pair):
        first, second = pair
        first_is_role = bool(_ROLE_WORD_RE.search(first))
        second_is_role = bool(_ROLE_WORD_RE.search(second))
        if second_is_role and not first_is_role:
            company, location = _split_name_location(first)
            return second, company, location
        if first_is_role or not second_is_role:
            company, location = _split_name_location(second)
            return first, company, location

    return (text, None, None) if _ROLE_WORD_RE.search(text) else (None, text, None)


def _is_job_line(line: str) -> bool:
    if len(line) > 160 or not DATE_RANGE_RE.search(line):
        return False
    if line[0].islower() or len(line.split()) > 24:
        return False
    separated = " | " in line or " · " in line
    return separated or not _ends_sentence(line)


def _is_plain_header_candidate(line: str) -> bool:
    return len(line) <= 70 and not BULLET_RE.match(line) and not _is_job_line(line) and not _ends_sentence(line)


def _pair_role_company(first: str, second: str | None) -> tuple[str | None, str | None]:
    """Order two header lines. Role words decide; otherwise the first line is the role."""
    if second is None:
        return (first, None) if _ROLE_WORD_RE.search(first) else (None, first)
    first_is_role = bool(_ROLE_WORD_RE.search(first))
    second_is_role = bool(_ROLE_WORD_RE.search(second))
    if second_is_role and not first_is_role:
        return second, first
    return first, second


def _parse_experience_header(line: str) -> ExperienceEntry:
    remaining, dates = _extract_date(line)
    role, company, location = _split_job_text(_clean_remaining(remaining))
    return ExperienceEntry(
        company=company or "Unknown", role=role or "Unknown", dates=dates, location=location, bullets=[]
    )


def _extract_experience(block: str) -> list[ExperienceEntry]:
    """Each entry = a line with a date range plus the bullets that follow until the next one.

    The role and company may share the date line, or sit on the one or two plain lines
    next to it (as in LinkedIn exports and many Word templates).
    """
    if not block:
        return []
    lines = [line.strip() for line in block.splitlines() if line.strip()]
    count = len(lines)
    is_job = [_is_job_line(line) and not BULLET_RE.match(line) for line in lines]
    consumed: set[int] = set()
    entries_at: dict[int, ExperienceEntry] = {}

    for index in range(count):
        if not is_job[index]:
            continue
        remaining, dates = _extract_date(lines[index])
        remaining = _clean_remaining(remaining)
        previous = [
            i for i in (index - 2, index - 1)
            if i >= 0 and i not in consumed and _is_plain_header_candidate(lines[i]) and not is_job[i]
        ]
        if previous and previous[-1] != index - 1:
            previous = []
        following = index + 1 if index + 1 < count and _is_plain_header_candidate(lines[index + 1]) and not is_job[index + 1] and not _looks_like_job_continuation(lines, index + 1) else None

        if not remaining:
            texts = [lines[i] for i in previous]
            role, company = _pair_role_company(*(texts if len(texts) == 2 else [texts[0], None])) if texts else (None, None)
            consumed.update(previous)
            location = None
        else:
            role, company, location = _split_job_text(remaining)
            if role is None or company is None:
                other_index = following if following is not None else (previous[-1] if previous else None)
                # Borrow a neighbour only when a role word says the two lines belong together;
                # otherwise a short bullet above or below would be taken as the role or company.
                if other_index is not None and not (
                    _ROLE_WORD_RE.search(lines[other_index]) or _ROLE_WORD_RE.search(remaining)
                ):
                    other_index = None
                if other_index is not None:
                    other = lines[other_index]
                    if role is not None:
                        company, location = _split_name_location(other)
                    else:
                        role = other if _ROLE_WORD_RE.search(other) else None
                        if role is None:
                            role, company = _pair_role_company(other, company)
                    consumed.add(other_index)
        entries_at[index] = ExperienceEntry(
            company=company or "Unknown", role=role or "Unknown", dates=dates, location=location, bullets=[]
        )

    entries: list[ExperienceEntry] = []
    current_bullet: Bullet | None = None
    bullet_from_plain_line = False
    previous_length = 0
    current: ExperienceEntry | None = None
    for index, line in enumerate(lines):
        if index in entries_at:
            current = entries_at[index]
            entries.append(current)
            current_bullet = None
            continue
        if index in consumed or current is None:
            continue
        bullet_match = BULLET_RE.match(line)
        if bullet_match:
            current_bullet = _new_bullet(bullet_match.group("text").strip())
            current.bullets.append(current_bullet)
            bullet_from_plain_line = False
        elif current_bullet is None:
            # Word and LinkedIn exports often drop the glyph on the first line under a job.
            current_bullet = _new_bullet(line)
            current.bullets.append(current_bullet)
            bullet_from_plain_line = True
        elif _starts_new_sentence(line) and (
            _ends_sentence(current_bullet.text) or (bullet_from_plain_line and previous_length < 60)
        ):
            current_bullet = _new_bullet(line)
            current.bullets.append(current_bullet)
            bullet_from_plain_line = True
        else:
            _append_to_bullet(current_bullet, line)
        previous_length = len(line)
    return entries


def _starts_new_sentence(line: str) -> bool:
    return line[:1].isupper() or line[:1].isdigit()


def _looks_like_job_continuation(lines: list[str], index: int) -> bool:
    """True when a plain line is really the first sentence under a job, not a header half."""
    return _ends_sentence(lines[index]) or len(lines[index].split()) > 8


# ── Education ────────────────────────────────────────────────────────────────

_SCHOOL_RE = re.compile(
    r"\b(?:university|college|institute|school|academy|polytechnic|iit|nit|iiit|bits|iim|board)\b", re.I
)
_DEGREE_RE = re.compile(
    r"(?<![A-Za-z])(?:b\.?\s?(?:tech|e|s|a|sc|eng)|m\.?\s?(?:tech|e|s|a|sc|eng|ba)|mba|ph\.?\s?d|bachelors?|masters?|"
    r"associate|diploma|doctorate|degree|class\s+x{1,2}i{0,2}|high school)(?![A-Za-z])",
    re.I,
)
_CERT_RE = re.compile(r"certif|licen[sc]e|certificate", re.I)
_COURSEWORK_RE = re.compile(r"^(?:relevant\s+|selected\s+)?course\s?work\b|^courses\s*:", re.I)
_GPA_RE = re.compile(r"\s*[·|,]?\s*\b(?:CGPA|GPA)\s*:?\s*[\d.]+(?:\s*/\s*[\d.]+)?", re.I)


def _split_education_and_certifications(block: str) -> tuple[list[str], list[str]]:
    education: list[str] = []
    certifications: list[str] = []
    for line in (line.strip() for line in block.splitlines() if line.strip()):
        if not _CERT_RE.search(line) and (_SCHOOL_RE.search(line) or _DEGREE_RE.search(line)):
            education.append(line)
        else:
            certifications.append(line)
    return education, certifications


def _extract_education(block: str) -> list[EducationEntry]:
    if not block:
        return []
    out: list[EducationEntry] = []
    skipping_coursework = False
    for line in (line.strip() for line in block.splitlines() if line.strip()):
        if _COURSEWORK_RE.match(line):
            skipping_coursework = True
            continue
        if skipping_coursework:
            # A wrapped coursework list is comma-separated prose without a school, degree or year.
            if "," in line and not (_SCHOOL_RE.search(line) or _DEGREE_RE.search(line) or re.search(r"\d{4}", line)):
                continue
            if not (_SCHOOL_RE.search(line) or _DEGREE_RE.search(line) or re.search(r"\d", line)) and len(line.split()) <= 4:
                continue
            skipping_coursework = False

        gpa_match = re.search(r"\b(?:CGPA|GPA)\s*:?\s*([\d.]+(?:\s*/\s*[\d.]+)?)", line, re.I)
        gpa = gpa_match.group(1).replace(" ", "") if gpa_match else None
        line_without_gpa = _GPA_RE.sub("", line).strip()
        line_without_dates, dates = _extract_date(line_without_gpa)
        line_without_dates = _clean_remaining(line_without_dates)

        if out and not line_without_dates:
            # A line with only a GPA or only dates belongs to the entry above it.
            if gpa and not out[-1].gpa:
                out[-1].gpa = gpa
            if dates and not out[-1].dates:
                out[-1].dates = dates
            continue

        parts = _split_standard_parts(line_without_dates)
        if len(parts) >= 3:
            degree, school, location = parts[0], parts[1], " | ".join(parts[2:])
        elif len(parts) == 2:
            degree = parts[0]
            school, location = _split_name_location(parts[1], allow_single_location=True)
        else:
            comma_parts = [p.strip() for p in line_without_dates.split(",") if p.strip()]
            if len(comma_parts) >= 2:
                degree, school, location = comma_parts[0], comma_parts[1], None
            elif out and out[-1].school and not out[-1].degree and _DEGREE_RE.search(line_without_dates) and not _SCHOOL_RE.search(line_without_dates):
                # School on one line, degree on the next (LinkedIn exports).
                out[-1].degree = line_without_dates
                out[-1].dates = out[-1].dates or dates
                out[-1].gpa = out[-1].gpa or gpa
                continue
            else:
                degree, school, location = None, line_without_dates, None
        if not school:
            continue
        out.append(EducationEntry(school=school, degree=degree, location=location, dates=dates, gpa=gpa))
    return out


# ── Skills ───────────────────────────────────────────────────────────────────

_SKILL_LABEL_RE = re.compile(r"^(?P<label>[A-Za-z][A-Za-z0-9 &/+.#'()-]{0,38}?)\s*:\s*(?P<rest>.*)$")
_SKILL_SEPARATORS = ",;|•·\n"
_WRAP_LENGTH = 55  # A line this long that ends without a separator was wrapped by the page width.


def _strip_bullet(line: str) -> str:
    match = BULLET_RE.match(line)
    return match.group("text").strip() if match else line.strip()


def _split_skill_items(lines: list[str]) -> list[str]:
    """Join wrapped lines, then split on separators outside brackets."""
    text = ""
    previous = ""
    for line in lines:
        if not text:
            text = line
        elif previous.rstrip().endswith(tuple(_SKILL_SEPARATORS)) or len(previous) >= _WRAP_LENGTH:
            text = f"{text} {line}"
        else:
            text = f"{text}\n{line}"
        previous = line
    items: list[str] = []
    depth = 0
    buffer: list[str] = []
    for char in text:
        if char in "([":
            depth += 1
        elif char in ")]":
            depth = max(0, depth - 1)
        if char in _SKILL_SEPARATORS and depth == 0:
            items.append("".join(buffer))
            buffer = []
        else:
            buffer.append(char)
    items.append("".join(buffer))
    return [item.strip() for item in items if item.strip()]


def _extract_skills(block: str) -> Skills:
    if not block:
        return Skills()
    lines = [_strip_bullet(line) for line in block.splitlines() if line.strip()]
    groups: list[tuple[str, list[str]]] = []
    unlabelled: list[str] = []
    for line in lines:
        match = _SKILL_LABEL_RE.match(line)
        label = match.group("label").strip() if match else ""
        if match and len(label.split()) <= 5 and label.lower() not in ("http", "https") and not match.group("rest").startswith("//"):
            groups.append((label, [match.group("rest").strip()] if match.group("rest").strip() else []))
        elif groups:
            groups[-1][1].append(line)  # wrapped continuation of the open group
        else:
            unlabelled.append(line)

    if groups and not unlabelled:
        built = [SkillGroup(label=label, items=_split_skill_items(rows)) for label, rows in groups]
        built = [group for group in built if group.items]
        # "Python: Advanced" lines name the skill in the label; keep them whole instead of grouping.
        if built and any(len(group.items) > 1 for group in built):
            return Skills(hard=[item for group in built for item in group.items], soft=[], groups=built)
        return Skills(hard=_split_skill_items(lines), soft=[])
    flat_lines = unlabelled + [row for _, rows in groups for row in rows]
    return Skills(hard=_split_skill_items(flat_lines), soft=[])


# ── Projects and certifications ──────────────────────────────────────────────

def _is_title_like(line: str) -> bool:
    return len(line) <= 90 and len(line.split()) <= 12 and not _ends_sentence(line)


_PROJECT_META_RE = re.compile(
    r"^(?:technologies|tech(?:nology)? stack|stack|tools|built with|links?|github|url|demo)\s*:", re.I
)


def _extract_projects(block: str) -> list[ProjectEntry]:
    if not block:
        return []
    projects: list[ProjectEntry] = []
    current_project: ProjectEntry | None = None
    current_bullet: Bullet | None = None
    for line in [line.strip() for line in block.splitlines() if line.strip()]:
        bullet_match = BULLET_RE.match(line)
        if bullet_match:
            if current_project is None:
                current_project = ProjectEntry(name="Projects", bullets=[])
                projects.append(current_project)
            current_bullet = _new_bullet(bullet_match.group("text").strip())
            current_project.bullets.append(current_bullet)
            continue
        if current_project is not None and _PROJECT_META_RE.match(line):
            # "Technologies: ..." / "Link: ..." describe the project above; they are not a new one.
            current_bullet = _new_bullet(line)
            current_project.bullets.append(current_bullet)
            continue
        separated = (" | " in line or " · " in line) and _starts_new_sentence(line)
        if (
            current_bullet is None
            and not separated
            and current_project is not None
            and not current_project.bullets
            and not _is_title_like(line)
        ):
            # A sentence under a bare project title is its description, not another project.
            current_bullet = _new_bullet(line)
            current_project.bullets.append(current_bullet)
        elif current_bullet is None or separated:
            current_project = ProjectEntry(name=line, bullets=[])
            projects.append(current_project)
            current_bullet = None
        elif _ends_sentence(current_bullet.text) and _starts_new_sentence(line):
            if _is_title_like(line):
                current_project = ProjectEntry(name=line, bullets=[])
                projects.append(current_project)
                current_bullet = None
            else:
                current_bullet = _new_bullet(line)
                current_project.bullets.append(current_bullet)
        else:
            _append_to_bullet(current_bullet, line)
    return projects


def _extract_certifications(block: str) -> list[str]:
    """One certification per line; only a lowercase-start line is a wrapped continuation."""
    if not block:
        return []
    certifications: list[str] = []
    for line in [line.strip() for line in block.splitlines() if line.strip()]:
        text = _strip_bullet(line)
        if certifications and text[:1].islower():
            certifications[-1] = f"{certifications[-1]} {text}"
        else:
            certifications.append(text)
    return certifications
