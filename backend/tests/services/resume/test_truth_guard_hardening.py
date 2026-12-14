"""Truth-guard gaps: placeholder bypass, percent/format handling, skill and title claims."""
import os

os.environ.setdefault("OPENAI_API_KEY", "test")

import pytest

from app.services.resume.hallucination_guard import (
    HallucinationError,
    analyze_rewrite_truth,
    check_no_unprompted_numbers,
)


def _numbers(original: str, rewritten: str, placeholders: list[dict] | None = None) -> None:
    check_no_unprompted_numbers(original=original, rewritten=rewritten, placeholders=placeholders or [])


# --- Finding 3: placeholder bypass -------------------------------------------------

def test_placeholder_list_cannot_launder_real_numbers():
    with pytest.raises(HallucinationError):
        _numbers(
            "Built API",
            "Built API: cut latency 40% for 2M users",
            [{"token": "40%"}, {"token": "2M"}],
        )


def test_placeholder_with_digits_is_not_a_placeholder():
    with pytest.raises(HallucinationError):
        _numbers("Built API", "Built API serving [10M users]", [{"token": "[10M users]"}])


@pytest.mark.parametrize("token", ["[X%]", "[N users]", "[X]", "[team size]"])
def test_bracketed_tokens_without_digits_are_accepted(token):
    _numbers("Built API", f"Built API serving {token}", [{"token": token}])


def test_unlisted_bracket_token_without_digits_is_not_a_number():
    _numbers("Built API", "Cut latency by [X%]")


def test_placeholder_must_be_the_whole_bracketed_token():
    # A token that merely contains brackets plus a real number is not a placeholder.
    with pytest.raises(HallucinationError):
        _numbers("Built API", "Built API for 5M users [X]", [{"token": "5M users [X]"}])


# --- Finding 16: percent, separators, case -----------------------------------------

def test_percent_sign_counts():
    with pytest.raises(HallucinationError):
        _numbers("Closed 40 tickets", "Closed 40% of tickets")


def test_percent_in_original_allows_percent_in_rewrite():
    _numbers("Cut latency 40%", "Reduced latency by 40% across services")


def test_percent_followed_by_punctuation_counts():
    with pytest.raises(HallucinationError):
        _numbers("Improved speed", "Improved speed by 35%.")


def test_thousands_separator_is_normalised():
    _numbers("Served 1000 users", "Served 1,000 users")
    _numbers("Served 1,000 users", "Served 1000 users")


def test_different_thousands_value_still_fails():
    with pytest.raises(HallucinationError):
        _numbers("Served 1,000 users", "Served 10,000 users")


def test_suffix_case_is_normalised():
    _numbers("Scaled to 10M users", "Scaled to 10m users")


def test_letter_prefixed_identifiers_are_not_numbers():
    _numbers("Built on S3 and EC2", "Built on S3 and EC2 with Lambda")


# --- Finding 16: whole-word, case-insensitive skills -------------------------------

def _skills(original: str, rewritten: str, jd: list[str], supported: list[str]) -> dict:
    return analyze_rewrite_truth(
        original=original,
        rewritten=rewritten,
        placeholders=[],
        jd_skill_terms=jd,
        resume_supported_skill_terms=supported,
    )


def test_java_is_not_javascript():
    # JD wants Java; resume only evidences JavaScript. Mentioning Java must be rejected.
    with pytest.raises(HallucinationError):
        _skills("Built web apps", "Built Java web apps", ["Java"], ["JavaScript", "React"])


def test_javascript_in_rewrite_does_not_count_as_java():
    result = _skills("Built web apps", "Built JavaScript web apps", ["Java"], ["JavaScript"])
    assert result["new_skill_status"] == "none"


def test_go_is_not_google():
    with pytest.raises(HallucinationError):
        _skills("Built services", "Built Go services", ["Go"], ["Google Cloud"])


def test_skill_match_is_case_insensitive():
    with pytest.raises(HallucinationError):
        _skills("Built backend APIs", "Built KUBERNETES-backed APIs", ["kubernetes"], ["Python"])


def test_skill_with_symbols_matches_whole_term():
    with pytest.raises(HallucinationError):
        _skills("Wrote native code", "Wrote C++ native code", ["C++"], ["Python"])
    # "C" is not introduced by "C++"
    result = _skills("Wrote native code", "Wrote C++ native code", ["C"], ["Python"])
    assert result["new_skill_status"] == "none"


def test_supported_skill_requires_whole_word_evidence():
    # "Java" appears in resume evidence only as part of "JavaScript": not supported.
    with pytest.raises(HallucinationError):
        _skills("Built apps", "Built Java apps", ["Java"], ["JavaScript developer"])


# --- Finding 16: seniority claims --------------------------------------------------

def _title(original: str, rewritten: str, titles: list[str]) -> dict:
    return analyze_rewrite_truth(
        original=original,
        rewritten=rewritten,
        placeholders=[],
        resume_job_titles=titles,
    )


@pytest.mark.parametrize("claim", [
    "Senior Engineer", "Staff Engineer", "Principal Engineer", "Lead Engineer",
    "senior software engineer", "Staff Software Engineer", "Sr. Engineer", "Lead Backend Developer",
])
def test_seniority_title_not_in_resume_is_rejected(claim):
    with pytest.raises(HallucinationError):
        _title("Built APIs", f"Built APIs as a {claim}", ["Software Engineer"])


def test_seniority_title_in_resume_is_allowed():
    _title("Built APIs", "Built APIs as a Senior Engineer", ["Senior Software Engineer"])


def test_seniority_word_already_in_original_is_allowed():
    _title("Senior Engineer on payments", "Senior Engineer who shipped payments", ["Engineer"])


def test_lead_as_verb_is_not_a_title_claim():
    _title("Migrated services", "Lead migration of services to the cloud", ["Software Engineer"])
    _title("Migrated services", "Led a team to migrate services", ["Software Engineer"])


def test_seniority_check_is_skipped_without_titles_argument():
    # Existing callers that pass no titles keep their current behaviour.
    analyze_rewrite_truth(original="Built APIs", rewritten="Built APIs as a Senior Engineer", placeholders=[])


# --- Review round: units glued to digits, digits after punctuation -----------------------

@pytest.mark.parametrize("claim", [
    "Cut latency to 40ms", "Stored 5TB of data", "Mentored 3yrs interns", "Ranked 1st of all",
    "Cut p95 by 40ms", "Saved 20pct", "Cut costs,60% yearly", "Grew users.500",
])
def test_digits_with_units_or_after_punctuation_are_numbers(claim):
    with pytest.raises(HallucinationError):
        _numbers("Built API for users", claim)


def test_unit_numbers_from_the_original_are_allowed():
    _numbers("Cut latency to 40ms", "Reduced latency to 40ms across services")


def test_identifiers_with_letter_prefix_still_skipped():
    _numbers("Built on S3", "Built on S3, EC2 and p99 dashboards")


# --- Review round: seniority --------------------------------------------------------------

@pytest.mark.parametrize("claim", [
    "Head of Engineering", "Director of Engineering", "VP of Engineering", "Tech Lead",
    "Technical Lead", "Team Lead", "Engineering Manager", "Sr Backend Dev", "Chief Architect",
])
def test_more_title_claims_are_rejected(claim):
    with pytest.raises(HallucinationError):
        _title("Built APIs", f"Built APIs as {claim}", ["Software Engineer"])


@pytest.mark.parametrize("text", [
    "Mentored senior engineers on API design",
    "Worked with Senior Engineers to ship payments",
    "Presented to Staff Engineers and Principal Engineers",
])
def test_other_peoples_titles_are_not_claims(text):
    _title("Built APIs", text, ["Software Engineer"])


def test_summary_seniority_is_checked_against_titles_not_whole_resume():
    from app.services.resume.hallucination_guard import UnearnedTitleError
    with pytest.raises(UnearnedTitleError):
        analyze_rewrite_truth(
            original="Mentored senior engineers. Acme Senior Living.",
            rewritten="Senior Software Engineer building APIs",
            placeholders=[],
            resume_job_titles=["Software Engineer"],
            seniority_original="",
        )


def test_flexible_skill_spelling_counts_as_the_same_term():
    with pytest.raises(HallucinationError):
        _skills("Built models", "Built machine-learning models", ["Machine Learning"], ["Python"])
    with pytest.raises(HallucinationError):
        _skills("Built models", "Built machine  learning models", ["Machine Learning"], ["Python"])


# --- Review round 2 -------------------------------------------------------------------

def test_space_before_percent_is_the_same_number():
    _numbers("Reduced p99 by 30%", "Reduced p99 latency by 30 %")
    _numbers("Reduced p99 by 30 %", "Reduced p99 latency by 30%")


def test_spaced_percent_still_differs_from_a_plain_count():
    with pytest.raises(HallucinationError):
        _numbers("Closed 40 tickets", "Closed 40 % of tickets")
