import pytest

from app.application.episode.model import LEVELS, SLOTS, WORK_FAMILIES, level_from_seniority


def test_vocabulary_is_fixed():
    assert SLOTS == (
        "problem_context", "personal_contribution", "scope_and_scale", "key_decisions_and_tradeoffs",
        "hardest_problem", "outcome_and_evidence", "reflection", "alignment_and_influence",
    )
    assert WORK_FAMILIES == ("software", "data", "project_management", "construction_management", "supply_chain")
    assert LEVELS == ("junior", "mid", "senior", "staff")


@pytest.mark.parametrize("text, level", [
    ("Senior", "senior"), ("Staff Engineer", "staff"), ("Junior", "junior"), (None, "mid"), ("", "mid"),
    ("Assistant Project Manager", "junior"), ("Manager", "senior"), ("Mid-level", "mid"), ("Director", "staff"),
    ("Sr. Analyst", "senior"), ("New graduate", "junior"),
])
def test_seniority_text_maps_to_a_level(text, level):
    assert level_from_seniority(text) == level
