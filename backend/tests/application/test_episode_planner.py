import pytest

from app.application.episode.grader import GradeResult, grade_answer
from app.application.episode.model import LEVELS, WORK_FAMILIES
from app.application.episode.packs import load_pack
from app.application.episode.planner import (
    SEEDED_BUDGET, UNSEEDED_BUDGET, CardState, SlotState, next_step, question_budget, record_answer, record_skip,
)

COMPLETE = GradeResult("complete", (), ())


def run(pack, level, answer):
    """Answer every question the planner asks with the same text; return the asked (slot, reason) pairs and the stop reason."""
    state, asked = CardState(level), []
    while True:
        step = next_step(pack, state)
        if step.action == "finish":
            return asked, step.reason
        asked.append((step.slot, step.reason))
        state = record_answer(state, step.slot, step.question.id, grade_answer(pack, step.slot, answer))


def test_complete_answers_get_one_question_per_required_slot_in_pack_order():
    pack = load_pack("software")
    state, slots = CardState("senior"), []
    while (step := next_step(pack, state)).action == "ask":
        slots.append(step.slot)
        state = record_answer(state, step.slot, step.question.id, COMPLETE)
    assert slots == list(pack.slot_order)
    assert step.reason == "covered"


@pytest.mark.parametrize("family", WORK_FAMILIES)
@pytest.mark.parametrize("level", LEVELS)
def test_vague_answers_never_pass_the_budget_and_still_reach_every_required_slot(family, level):
    pack = load_pack(family)
    asked, reason = run(pack, level, "We improved things a lot.")
    assert len(asked) <= UNSEEDED_BUDGET
    assert {slot for slot, _ in asked} == set(pack.required_slots[level])
    assert reason in ("budget", "covered")


def test_a_vague_answer_gets_its_follow_up_straight_away_when_there_is_room():
    pack = load_pack("software")
    state = CardState("mid")
    first = next_step(pack, state)
    assert (first.slot, first.reason) == ("personal_contribution", "first_question")
    state = record_answer(state, first.slot, first.question.id,
                          grade_answer(pack, first.slot, "I helped with the migration."))
    second = next_step(pack, state)
    assert (second.slot, second.reason) == ("personal_contribution", "follow_up")
    assert second.question.id != first.question.id
    state = record_answer(state, second.slot, second.question.id,
                          grade_answer(pack, second.slot, "I helped with the migration."))
    assert next_step(pack, state).slot == "outcome_and_evidence"  # one follow-up only


def test_a_number_without_baseline_or_source_earns_a_second_follow_up():
    pack = load_pack("software")
    vague = grade_answer(pack, "outcome_and_evidence", "Reduced latency by 40%.")
    state = record_answer(CardState("mid"), "outcome_and_evidence", "software.outcome_and_evidence.1", vague)
    first = next_step(pack, state)
    state = record_answer(state, first.slot, first.question.id, vague)
    second = next_step(pack, state)
    state = record_answer(state, second.slot, second.question.id, vague)
    assert [first.slot, second.slot] == ["outcome_and_evidence"] * 2
    assert next_step(pack, state).slot != "outcome_and_evidence"


def test_the_follow_up_question_matches_what_was_missing():
    pack = load_pack("project_management")
    vague = grade_answer(pack, "personal_contribution", "I wrote the plan and ran the weekly steering meeting.")
    assert vague.probes == ("authority",)
    state = record_answer(CardState("mid"), "personal_contribution", "project_management.personal_contribution.1", vague)
    assert next_step(pack, state).question.id == "project_management.personal_contribution.3"


def test_two_skips_in_a_row_end_the_interview_but_not_measured_does_not_count():
    pack = load_pack("software")
    state = CardState("mid")
    for _ in range(2):
        step = next_step(pack, state)
        state = record_skip(state, step.slot, step.question.id)
    assert next_step(pack, state).reason == "skips"

    state = CardState("mid")
    for _ in range(3):
        step = next_step(pack, state)
        state = record_skip(state, step.slot, step.question.id, "not_measured")
    assert next_step(pack, state).action == "ask"


def test_a_skipped_slot_is_not_asked_again():
    pack = load_pack("software")
    step = next_step(pack, CardState("mid"))
    state = record_skip(CardState("mid"), step.slot, step.question.id, "not_available")
    asked = []
    while (nxt := next_step(pack, state)).action == "ask":
        asked.append(nxt.slot)
        state = record_answer(state, nxt.slot, nxt.question.id, COMPLETE)
    assert step.slot not in asked


def test_a_card_seeded_from_a_document_has_the_short_budget_and_is_asked_only_about_gaps():
    pack = load_pack("software")
    seeded = {slot: SlotState("complete", seeded=True)
              for slot in ("problem_context", "scope_and_scale", "key_decisions_and_tradeoffs", "hardest_problem")}
    seeded["personal_contribution"] = SlotState("vague", reasons=("core.hedge_verb",), probes=("own_part",), seeded=True)
    state = CardState("mid", seeded)
    assert question_budget(state) == SEEDED_BUDGET
    first = next_step(pack, state)
    assert (first.slot, first.reason) == ("outcome_and_evidence", "first_question")
    state = record_answer(state, first.slot, first.question.id, COMPLETE)
    second = next_step(pack, state)
    assert (second.slot, second.reason) == ("personal_contribution", "follow_up")
    assert second.question.id == "software.personal_contribution.1"
    state = record_answer(state, second.slot, second.question.id, COMPLETE)
    assert next_step(pack, state).reason == "covered"


def test_an_unknown_skip_status_is_refused():
    with pytest.raises(ValueError, match="unknown skip status"):
        record_skip(CardState("mid"), "reflection", "software.reflection.1", "bored")


def test_an_empty_graded_answer_is_recorded_as_a_skip():
    pack = load_pack("software")
    empty = grade_answer(pack, "personal_contribution", "skip")
    assert empty.grade == "empty"
    state = CardState("mid")
    assert record_answer(state, "personal_contribution", "q1", empty) == record_skip(state, "personal_contribution", "q1")


def test_two_empty_graded_answers_in_a_row_end_the_card_like_two_skips():
    pack = load_pack("software")
    empty = grade_answer(pack, "personal_contribution", "n/a")
    state = CardState("mid")
    for _ in range(2):
        step = next_step(pack, state)
        assert step.action == "ask"
        state = record_answer(state, step.slot, step.question.id, empty)
    assert next_step(pack, state) == next_step(pack, _two_skips(pack))


def _two_skips(pack):
    state = CardState("mid")
    for _ in range(2):
        step = next_step(pack, state)
        state = record_skip(state, step.slot, step.question.id)
    return state
