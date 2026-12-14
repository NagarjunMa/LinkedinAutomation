"""Requirement matching must see short skill names and ignore trailing punctuation."""
import pytest

from app.schemas.jd import JDExtraction, Requirement
from app.schemas.resume_v2 import Bullet, Contact, ExperienceEntry, ResumeDocumentJSON, Skills
from app.services.resume.content_fit import _tokens, score_bullet_fit


def _signal(skill: str, bullet: str):
    doc = ResumeDocumentJSON(
        contact=Contact(name="A"),
        experience=[ExperienceEntry(company="Acme", role="Engineer", bullets=[Bullet(id="b1", text=bullet, raw_text=bullet)])],
        skills=Skills(hard=[]),
        raw_text="short",
    )
    jd = JDExtraction(
        must_have=[Requirement(skill=skill, evidence_from_jd=skill, type="technical")],
        good_to_have=[], seniority="mid", primary_role_category="SWE", country_hint="US",
    )
    return score_bullet_fit(doc, jd)[0]


@pytest.mark.parametrize("skill", ["Go", "AI", "ML", "UI", "QA", "CI"])
def test_known_two_letter_skills_match(skill):
    assert _signal(skill, f"Built payment retries with {skill} tooling.").matched_requirements == [skill]


def test_c_sharp_matches():
    assert _signal("C#", "Wrote the billing worker in C#.").matched_requirements == ["C#"]


@pytest.mark.parametrize("bullet", [
    "Operated clusters on Kubernetes.",
    "Operated clusters on Kubernetes,",
    "Operated clusters on (Kubernetes)",
    "Operated clusters on Kubernetes-",
])
def test_trailing_punctuation_does_not_hide_a_skill(bullet):
    assert _signal("Kubernetes", bullet).matched_requirements == ["Kubernetes"]


def test_dotted_names_keep_their_inner_dot():
    assert _signal("Node.js", "Built APIs with Node.js.").matched_requirements == ["Node.js"]


def test_ordinary_lowercase_go_is_not_the_language():
    assert _signal("Go", "We go beyond the brief on every release.").matched_requirements == []


def test_other_short_words_are_not_tokens():
    assert _tokens("We go to it of an AI lab") == {"ai", "lab"}


def test_lowercase_js_and_ts_are_tokens():
    assert {"js", "ts"} <= _tokens("migrated js to ts")
