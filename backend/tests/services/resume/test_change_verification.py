"""Server-side verification of client-supplied accepted changes."""
import os

os.environ.setdefault("OPENAI_API_KEY", "test")

import pytest

from app.schemas.resume_v2 import (
    Bullet,
    ChangeItem,
    Contact,
    ExperienceEntry,
    ProjectEntry,
    ResumeDocumentJSON,
    Skills,
)
from app.services.resume.changes import (
    InvalidChangeError,
    apply_changes,
    normalise_bullet_ids,
    verify_changes,
)
from app.services.resume.hallucination_guard import HallucinationError


def _doc(**overrides) -> ResumeDocumentJSON:
    base = dict(
        contact=Contact(name="Test User", email="t@t.com"),
        summary="Backend engineer who cut latency 38% on payments APIs.",
        experience=[
            ExperienceEntry(
                company="Acme",
                role="Software Engineer",
                dates="2021 - 2024",
                bullets=[
                    Bullet(id="b1", text="Cut API latency 38% on the payments path.", raw_text="x"),
                    Bullet(id="b2", text="Built Python services for billing.", raw_text="x"),
                ],
            )
        ],
        projects=[ProjectEntry(name="Side", bullets=[Bullet(id="p1", text="Wrote a CLI in Go.", raw_text="x")])],
        skills=Skills(hard=["Python", "Go", "PostgreSQL"], soft=["Mentoring"]),
        raw_text="Backend engineer. Python, Go, PostgreSQL.",
    )
    base.update(overrides)
    return ResumeDocumentJSON(**base)


def _bullet(bullet_id: str, text: str) -> ChangeItem:
    return ChangeItem(type="bullet_update", bullet_id=bullet_id, new_text=text)


# --- Finding 1: bullets --------------------------------------------------------------

def test_truthful_bullet_rewrite_is_accepted():
    verified = verify_changes(_doc(), [_bullet("b1", "Reduced payments API latency by 38%.")])
    assert [c.new_text for c in verified] == ["Reduced payments API latency by 38%."]


def test_bullet_with_new_number_is_rejected():
    with pytest.raises(HallucinationError):
        verify_changes(_doc(), [_bullet("b1", "Cut latency 70%")])


def test_bullet_may_carry_placeholder_tokens():
    verify_changes(_doc(), [_bullet("b2", "Built Python services for billing serving [N users].")])


def test_unknown_bullet_id_is_rejected():
    with pytest.raises(InvalidChangeError, match="unknown bullet"):
        verify_changes(_doc(), [_bullet("nope", "Anything")])


def test_bullet_update_without_id_or_text_is_rejected():
    with pytest.raises(InvalidChangeError):
        verify_changes(_doc(), [ChangeItem(type="bullet_update", new_text="Text")])
    with pytest.raises(InvalidChangeError):
        verify_changes(_doc(), [ChangeItem(type="bullet_update", bullet_id="b1")])
    with pytest.raises(InvalidChangeError):
        verify_changes(_doc(), [_bullet("b1", "   ")])


def test_duplicate_bullet_updates_are_rejected():
    with pytest.raises(InvalidChangeError, match="more than once"):
        verify_changes(_doc(), [_bullet("b1", "Cut API latency 38%."), _bullet("b1", "Cut API latency 38% again.")])


def test_project_bullets_are_addressable():
    verify_changes(_doc(), [_bullet("p1", "Wrote a Go CLI.")])


def test_bullet_may_not_claim_a_jd_skill_the_resume_lacks():
    with pytest.raises(HallucinationError):
        verify_changes(_doc(), [_bullet("b2", "Built Kubernetes-hosted billing services.")], jd_skill_terms=["Kubernetes"])


def test_bullet_may_use_a_jd_skill_the_resume_evidences():
    verify_changes(_doc(), [_bullet("b2", "Built PostgreSQL-backed billing services.")], jd_skill_terms=["PostgreSQL"])


def test_bullet_may_not_claim_unearned_seniority():
    with pytest.raises(HallucinationError):
        verify_changes(_doc(), [_bullet("b2", "Built Python services as a Staff Engineer.")])


# --- Finding 1: summary --------------------------------------------------------------

def test_summary_with_invented_number_is_rejected():
    with pytest.raises(HallucinationError):
        verify_changes(_doc(), [ChangeItem(type="summary_update", new_summary="Senior Staff Engineer who grew revenue 300%")])


def test_summary_number_may_come_from_anywhere_in_the_resume():
    # 38% is in the summary and in a bullet; 2021 is in the dates.
    verify_changes(_doc(), [ChangeItem(type="summary_update", new_summary="Backend engineer since 2021; cut latency 38%.")])


def test_summary_may_not_claim_unearned_seniority():
    with pytest.raises(HallucinationError):
        verify_changes(_doc(), [ChangeItem(type="summary_update", new_summary="Principal Engineer focused on payments.")])


def test_empty_or_missing_summary_is_rejected():
    with pytest.raises(InvalidChangeError):
        verify_changes(_doc(), [ChangeItem(type="summary_update")])
    with pytest.raises(InvalidChangeError):
        verify_changes(_doc(), [ChangeItem(type="summary_update", new_summary="  ")])


def test_only_one_summary_change_is_allowed():
    change = ChangeItem(type="summary_update", new_summary="Backend engineer.")
    with pytest.raises(InvalidChangeError, match="more than once"):
        verify_changes(_doc(), [change, change])


# --- Finding 1: skills ---------------------------------------------------------------

def test_skills_reorder_may_permute_and_drop_existing_skills():
    verified = verify_changes(_doc(), [ChangeItem(type="skills_reorder", new_skills_order=["Go", "Python"])])
    assert verified[0].new_skills_order == ["Go", "Python"]


def test_skills_reorder_with_skill_not_in_resume_is_rejected():
    with pytest.raises(HallucinationError, match="On-call experience"):
        verify_changes(_doc(), [ChangeItem(type="skills_reorder", new_skills_order=["Python", "On-call experience"])])


def test_skills_reorder_matches_case_insensitively_and_uses_resume_spelling():
    verified = verify_changes(_doc(), [ChangeItem(type="skills_reorder", new_skills_order=["postgresql", "PYTHON"])])
    assert verified[0].new_skills_order == ["PostgreSQL", "Python"]


def test_skills_reorder_with_duplicates_is_rejected():
    with pytest.raises(InvalidChangeError, match="duplicate"):
        verify_changes(_doc(), [ChangeItem(type="skills_reorder", new_skills_order=["Python", "python"])])


def test_missing_or_empty_skills_order_is_rejected():
    with pytest.raises(InvalidChangeError):
        verify_changes(_doc(), [ChangeItem(type="skills_reorder")])
    with pytest.raises(InvalidChangeError):
        verify_changes(_doc(), [ChangeItem(type="skills_reorder", new_skills_order=[])])


def test_only_one_skills_change_is_allowed():
    change = ChangeItem(type="skills_reorder", new_skills_order=["Python"])
    with pytest.raises(InvalidChangeError, match="more than once"):
        verify_changes(_doc(), [change, change])


def test_no_changes_is_valid():
    assert verify_changes(_doc(), []) == []


# --- Finding 14: duplicate bullet ids do not make a resume untailorable ----------------

def test_normalise_bullet_ids_makes_ids_unique_and_keeps_first():
    doc = _doc(
        experience=[
            ExperienceEntry(
                company="A", role="Engineer",
                bullets=[Bullet(id="b1", text="One 1", raw_text="x"), Bullet(id="b1", text="Two 2", raw_text="x")],
            ),
            ExperienceEntry(company="B", role="Engineer", bullets=[Bullet(id="b1", text="Three 3", raw_text="x")]),
        ],
        projects=[],
    )
    fixed = normalise_bullet_ids(doc)
    ids = [b.id for e in fixed.experience for b in e.bullets]
    assert len(set(ids)) == 3
    assert ids[0] == "b1"
    # Deterministic: the same document always yields the same ids.
    assert ids == [b.id for e in normalise_bullet_ids(doc).experience for b in e.bullets]
    # Text is untouched and the input is not mutated.
    assert [b.text for e in fixed.experience for b in e.bullets] == ["One 1", "Two 2", "Three 3"]
    assert [b.id for e in doc.experience for b in e.bullets] == ["b1", "b1", "b1"]


def test_normalise_bullet_ids_leaves_unique_ids_alone():
    doc = _doc()
    assert normalise_bullet_ids(doc) == doc


def test_apply_changes_after_normalising_updates_only_the_targeted_duplicate():
    doc = normalise_bullet_ids(_doc(
        experience=[
            ExperienceEntry(
                company="A", role="Engineer",
                bullets=[Bullet(id="b1", text="One", raw_text="x"), Bullet(id="b1", text="Two", raw_text="x")],
            )
        ],
        projects=[],
    ))
    second_id = doc.experience[0].bullets[1].id
    result = apply_changes(doc, [_bullet(second_id, "Two, reworded")])
    assert [b.text for b in result.experience[0].bullets] == ["One", "Two, reworded"]



# --- Review round: size limits and summary titles ------------------------------------------

def test_oversized_or_multiline_bullet_text_is_rejected():
    with pytest.raises(InvalidChangeError):
        verify_changes(_doc(), [_bullet("b2", "Built Python services. " * 200)])
    with pytest.raises(InvalidChangeError):
        verify_changes(_doc(), [_bullet("b2", "Built Python services.\n- injected bullet")])


def test_oversized_summary_and_skills_are_rejected():
    with pytest.raises(InvalidChangeError):
        verify_changes(_doc(), [ChangeItem(type="summary_update", new_summary="Backend engineer. " * 200)])
    with pytest.raises(InvalidChangeError):
        verify_changes(_doc(), [ChangeItem(type="skills_reorder", new_skills_order=["Python"] * 500)])


def test_too_many_changes_are_rejected():
    many = [_bullet("b1", "Cut API latency 38% on the payments path.")] * 500
    with pytest.raises(InvalidChangeError):
        verify_changes(_doc(), many)


def test_summary_title_is_checked_against_job_titles_only():
    doc = _doc(raw_text="Mentored senior engineers at Acme Senior Living.")
    with pytest.raises(HallucinationError):
        verify_changes(doc, [ChangeItem(type="summary_update", new_summary="Senior Software Engineer building APIs")])
