import json

import pytest

from app.application.episode import packs
from app.application.episode.model import LEVELS, SLOTS, WORK_FAMILIES
from app.application.episode.packs import load_pack

COUNTS = {
    "software": (8, 9, 9, 10, 10, 11, 7, 8),
    "data": (6, 6, 6, 6, 8, 7, 5, 6),
    "project_management": (4, 7, 6, 5, 7, 7, 5, 6),
    "construction_management": (6, 8, 6, 5, 8, 8, 5, 8),
    "supply_chain": (6, 8, 7, 7, 7, 10, 6, 6),
}


@pytest.mark.parametrize("family", WORK_FAMILIES)
def test_every_family_loads_with_the_banked_questions(family):
    pack = load_pack(family)
    assert tuple(len(pack.questions[slot]) for slot in SLOTS) == COUNTS[family]
    assert set(pack.slot_order) == set(SLOTS)
    assert pack.opening_prompts


@pytest.mark.parametrize("family", WORK_FAMILIES)
def test_every_core_probe_has_a_question_at_every_required_level(family):
    pack = load_pack(family)
    for level in LEVELS:
        for slot in pack.required_slots[level]:
            for need in pack.needs[slot]:
                assert any(need.probe in q.probes for q in pack.questions[slot]), (slot, need.probe)


def test_known_questions_are_where_the_research_put_them():
    assert load_pack("software").question("software.personal_contribution.1").text == (
        "You said 'we'. Which parts did you write or decide yourself?")
    assert load_pack("data").question("data.key_decisions_and_tradeoffs.3").text == (
        "What does one row in your main table stand for?")
    assert load_pack("project_management").question("project_management.personal_contribution.3").text == (
        "What could you approve or reject on your own, and what had to go to someone above you?")
    assert load_pack("construction_management").question("construction_management.problem_context.5").text == (
        "Which side were you on: the owner, the general contractor, a subcontractor or a consultant?")
    assert load_pack("supply_chain").question("supply_chain.outcome_and_evidence.4").text == (
        "Was it a lower price than you paid before, or an increase you prevented?")


def test_management_asks_about_alignment_at_every_level_and_supply_chain_works_in_episodes():
    for family in ("project_management", "construction_management"):
        pack = load_pack(family)
        assert all("alignment_and_influence" in pack.required_slots[level] for level in LEVELS)
        assert pack.slot_order[0] == "scope_and_scale"
    assert "alignment_and_influence" not in load_pack("software").required_slots["mid"]
    assert load_pack("supply_chain").unit == "episode"
    assert load_pack("software").unit == "project"


def test_unknown_family_is_refused():
    with pytest.raises(ValueError, match="unknown work family"):
        load_pack("marketing")


def test_a_tell_pointing_at_a_missing_question_is_refused(tmp_path, monkeypatch):
    for name in ("core.json", "software.json"):
        (tmp_path / name).write_text((packs._DIR / name).read_text(encoding="utf-8"), encoding="utf-8")
    broken = json.loads((tmp_path / "software.json").read_text(encoding="utf-8"))
    broken["tells"] = [{"id": "software.bad", "slot": "reflection", "pattern": "x", "question": "software.reflection.99"}]
    (tmp_path / "software.json").write_text(json.dumps(broken), encoding="utf-8")
    monkeypatch.setattr(packs, "_DIR", tmp_path)
    load_pack.cache_clear()
    try:
        with pytest.raises(ValueError, match="missing question"):
            load_pack("software")
    finally:
        load_pack.cache_clear()
