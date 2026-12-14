"""Pure resume-document transformations shared by resume and JD workflows."""

from collections.abc import Iterable
from itertools import chain

from app.schemas.resume_v2 import ChangeItem, ResumeDocumentJSON
from app.services.resume.hallucination_guard import (
    HallucinationError,
    UnsupportedSkillError,
    analyze_rewrite_truth,
)


MAX_CHANGES = 200
MAX_BULLET_CHARS = 600
MAX_SUMMARY_CHARS = 1200
MAX_SKILLS = 100
MAX_SKILL_CHARS = 80


class InvalidChangeError(ValueError):
    """A change is malformed or targets something that is not in the resume."""


def apply_changes(doc: ResumeDocumentJSON, changes: list[ChangeItem]) -> ResumeDocumentJSON:
    data = doc.model_dump()
    for change in changes:
        if change.type == "bullet_update" and change.bullet_id and change.new_text:
            for container in (data.get("experience", []), data.get("projects", [])):
                for entry in container:
                    for bullet in entry.get("bullets", []):
                        if bullet["id"] == change.bullet_id:
                            bullet["text"] = change.new_text
        elif change.type == "skills_reorder" and change.new_skills_order is not None:
            data["skills"]["hard"] = change.new_skills_order
        elif change.type == "summary_update" and change.new_summary is not None:
            data["summary"] = change.new_summary
    return ResumeDocumentJSON.model_validate(data)


def all_bullets(doc: ResumeDocumentJSON):
    return [bullet for item in chain(doc.experience, doc.projects) for bullet in item.bullets]


def find_bullet_text(doc: ResumeDocumentJSON, bullet_id: str) -> str | None:
    return next((bullet.text for bullet in all_bullets(doc) if bullet.id == bullet_id), None)


def normalise_bullet_ids(doc: ResumeDocumentJSON) -> ResumeDocumentJSON:
    """Return a copy in which every bullet id is unique.

    The first bullet keeps its id; later duplicates become ``<id>~2``, ``<id>~3``...
    Analysis and apply both normalise the stored document the same way, so the ids
    the browser sees are the ids the server resolves, and a change can never hit
    two bullets at once.
    """
    seen: set[str] = set()
    taken = {bullet.id for bullet in all_bullets(doc)}
    if len(taken) == len(all_bullets(doc)):
        return doc
    data = doc.model_dump()
    for entry in chain(data.get("experience", []), data.get("projects", [])):
        for bullet in entry.get("bullets", []):
            original = bullet["id"]
            candidate, n = original, 1
            while candidate in seen:
                n += 1
                candidate = f"{original}~{n}"
                while candidate in taken:
                    n += 1
                    candidate = f"{original}~{n}"
            seen.add(candidate)
            bullet["id"] = candidate
    return ResumeDocumentJSON.model_validate(data)


def resume_job_titles(doc: ResumeDocumentJSON) -> list[str]:
    return [entry.role for entry in doc.experience if entry.role]


def resume_supported_skill_terms(doc: ResumeDocumentJSON) -> list[str]:
    return [
        *doc.skills.hard,
        *doc.skills.soft,
        doc.raw_text or "",
        *(bullet.text for bullet in all_bullets(doc)),
    ]


def resume_evidence_text(doc: ResumeDocumentJSON) -> str:
    """Everything the resume itself says. Used as the source of truth for a summary."""
    parts: list[str] = [doc.summary or "", doc.raw_text or "", *doc.certifications]
    for entry in doc.experience:
        parts += [entry.company, entry.role, entry.dates or "", entry.location or ""]
    for entry in doc.education:
        parts += [entry.school, entry.degree or "", entry.dates or "", entry.location or ""]
    parts += [bullet.text for bullet in all_bullets(doc)]
    parts += [*doc.skills.hard, *doc.skills.soft]
    return "\n".join(part for part in parts if part)


def verify_summary(
    doc: ResumeDocumentJSON,
    new_summary: str,
    *,
    jd_skill_terms: Iterable[str] = (),
) -> None:
    """Raise HallucinationError if the summary adds numbers, skills or titles the resume lacks."""
    analyze_rewrite_truth(
        original=resume_evidence_text(doc),
        rewritten=new_summary,
        placeholders=[],
        jd_skill_terms=jd_skill_terms,
        resume_supported_skill_terms=resume_supported_skill_terms(doc),
        resume_job_titles=resume_job_titles(doc),
        # Only the summary's own words and real job titles earn a seniority claim.
        seniority_original=doc.summary or "",
    )


def _match_skills(doc: ResumeDocumentJSON, order: Iterable[str]) -> tuple[list[str], list[str], list[str]]:
    """Split ``order`` into (kept, unknown, repeated) against the resume's own skills.

    ``kept`` uses the resume's spelling, once each, in the order given.
    """
    known = {skill.strip().casefold(): skill for skill in doc.skills.hard if skill.strip()}
    kept: list[str] = []
    unknown: list[str] = []
    repeated: list[str] = []
    for skill in order:
        match = known.get(skill.strip().casefold())
        if match is None:
            unknown.append(skill)
        elif match in kept:
            repeated.append(skill)
        else:
            kept.append(match)
    return kept, unknown, repeated


def filter_skills_order(doc: ResumeDocumentJSON, order: Iterable[str]) -> list[str]:
    """Keep only skills the resume already lists, once each, in the resume's spelling."""
    return _match_skills(doc, order)[0]


def verify_skills_order(doc: ResumeDocumentJSON, order: Iterable[str]) -> list[str]:
    """Return ``order`` in the resume's own spelling, or raise if it adds or repeats a skill."""
    kept, unknown, repeated = _match_skills(doc, order)
    if repeated:
        raise InvalidChangeError(f"Skills order has a duplicate entry: {repeated[0]!r}")
    if unknown:
        raise UnsupportedSkillError(f"Skills order includes skills not in the resume: {unknown}")
    return kept


def verify_changes(
    doc: ResumeDocumentJSON,
    changes: list[ChangeItem],
    *,
    jd_skill_terms: Iterable[str] = (),
) -> list[ChangeItem]:
    """Check client-supplied changes against the stored resume before they are saved.

    The browser is not a trusted author of resume facts. Returns the changes to
    apply (skill names restored to the resume's own spelling); raises
    ``InvalidChangeError`` for malformed or untargetable changes and
    ``HallucinationError`` for content the resume does not support.
    """
    jd_skill_terms = list(jd_skill_terms)
    bullets = {bullet.id: bullet.text for bullet in all_bullets(doc)}
    titles = resume_job_titles(doc)
    supported = resume_supported_skill_terms(doc)
    seen_bullets: set[str] = set()
    seen_singletons: set[str] = set()
    verified: list[ChangeItem] = []
    if len(changes) > MAX_CHANGES:
        raise InvalidChangeError("Too many changes in one request")

    for change in changes:
        if change.type == "bullet_update":
            bullet_id = (change.bullet_id or "").strip()
            text = (change.new_text or "").strip()
            if not bullet_id or not text:
                raise InvalidChangeError("A bullet change needs a bullet id and new text")
            if len(text) > MAX_BULLET_CHARS or "\n" in text or "\r" in text:
                raise InvalidChangeError("A bullet must be a single line of reasonable length")
            if bullet_id not in bullets:
                raise InvalidChangeError(f"Change references an unknown bullet: {bullet_id!r}")
            if bullet_id in seen_bullets:
                raise InvalidChangeError(f"Bullet {bullet_id!r} is changed more than once")
            seen_bullets.add(bullet_id)
            try:
                analyze_rewrite_truth(
                    original=bullets[bullet_id],
                    rewritten=text,
                    placeholders=[],
                    jd_skill_terms=jd_skill_terms,
                    resume_supported_skill_terms=supported,
                    resume_job_titles=titles,
                )
            except HallucinationError as exc:
                raise type(exc)(f"Bullet {bullet_id}: {exc}") from exc
            verified.append(change.model_copy(update={"bullet_id": bullet_id, "new_text": text}))
            continue

        if change.type in seen_singletons:
            raise InvalidChangeError(f"{change.type} is applied more than once")
        seen_singletons.add(change.type)

        if change.type == "summary_update":
            summary = (change.new_summary or "").strip()
            if not summary:
                raise InvalidChangeError("A summary change needs new text")
            if len(summary) > MAX_SUMMARY_CHARS:
                raise InvalidChangeError("The summary is too long")
            verify_summary(doc, summary, jd_skill_terms=jd_skill_terms)
            verified.append(change.model_copy(update={"new_summary": summary}))
        else:
            if not change.new_skills_order:
                raise InvalidChangeError("A skills change needs a non-empty skills order")
            if len(change.new_skills_order) > MAX_SKILLS or any(len(k) > MAX_SKILL_CHARS for k in change.new_skills_order):
                raise InvalidChangeError("The skills order is too long")
            verified.append(change.model_copy(update={"new_skills_order": verify_skills_order(doc, change.new_skills_order)}))
    return verified
