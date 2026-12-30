"""Choose the next banked question for an episode card, or stop. Pure rules; no model, no database."""

from dataclasses import dataclass, field

from .grader import GradeResult
from .packs import Pack, Question

SEEDED_BUDGET = 6     # research 2: hard stop at six questions when the card starts pre-filled
UNSEEDED_BUDGET = 10  # research 2, row 1: about ten detailed open questions fit a 15-minute sitting
SKIP_LIMIT = 2        # two skips in a row end the interview
_SECOND_FOLLOW_UP = {"core.number_no_baseline", "core.number_no_source"}


@dataclass(frozen=True)
class SlotState:
    grade: str = "empty"                          # empty | vague | complete
    status: str = "open"                          # open | skipped | not_available | not_measured
    reasons: tuple[str, ...] = ()
    probes: tuple[str, ...] = ()
    asked: tuple[str, ...] = ()                   # question ids already asked for this slot
    seeded: bool = False                          # filled from a document before any question


@dataclass(frozen=True)
class CardState:
    level: str
    slots: dict[str, SlotState] = field(default_factory=dict)
    questions_asked: int = 0
    skips_in_a_row: int = 0
    last_slot: str | None = None

    def slot(self, name: str) -> SlotState:
        return self.slots.get(name, SlotState())


@dataclass(frozen=True)
class Decision:
    action: str                 # ask | finish
    slot: str | None = None
    question: Question | None = None
    reason: str = ""            # first_question | follow_up | budget | skips | covered


def question_budget(state: CardState) -> int:
    seeded = sum(1 for slot in state.slots.values() if slot.seeded and slot.grade != "empty")
    return SEEDED_BUDGET if seeded >= 3 else UNSEEDED_BUDGET


def _follow_ups_allowed(slot: str, state: SlotState) -> int:
    if slot == "outcome_and_evidence" and _SECOND_FOLLOW_UP & set(state.reasons):
        return 2
    return 1


def _follow_ups_used(state: SlotState) -> int:
    # A seeded slot was never asked a first question, so every question to it is a follow-up.
    return len(state.asked) if state.seeded else max(len(state.asked) - 1, 0)


def _pick(pack: Pack, slot: str, state: SlotState, level: str) -> Question | None:
    available = [q for q in pack.questions[slot] if level in q.levels and q.id not in state.asked]
    for probe in state.probes:
        for question in available:
            if question.id == probe or probe in question.probes:
                return question
    return available[0] if available else None


def _can_follow_up(pack: Pack, slot: str, state: SlotState, level: str) -> Question | None:
    if state.status != "open" or state.grade != "vague":
        return None
    if _follow_ups_used(state) >= _follow_ups_allowed(slot, state):
        return None
    return _pick(pack, slot, state, level)


def next_step(pack: Pack, state: CardState) -> Decision:
    if state.questions_asked >= question_budget(state):
        return Decision("finish", reason="budget")
    if state.skips_in_a_row >= SKIP_LIMIT:
        return Decision("finish", reason="skips")
    required = [slot for slot in pack.slot_order if slot in pack.required_slots[state.level]]
    unasked = [slot for slot in required
               if state.slot(slot).status == "open" and state.slot(slot).grade == "empty" and not state.slot(slot).asked]
    # A follow-up may not use up a question that an unasked slot still needs.
    room_for_follow_up = question_budget(state) - state.questions_asked - 1 >= len(unasked)
    # 1. Stay on the slot just answered while its one follow-up is still owed.
    if room_for_follow_up and state.last_slot in required:
        question = _can_follow_up(pack, state.last_slot, state.slot(state.last_slot), state.level)
        if question:
            return Decision("ask", state.last_slot, question, "follow_up")
    # 2. Then the next slot that has had no answer at all.
    for slot in unasked:
        question = _pick(pack, slot, state.slot(slot), state.level)
        if question:
            return Decision("ask", slot, question, "first_question")
    # 3. Then vague slots that were filled from a document and never asked about.
    for slot in required:
        question = _can_follow_up(pack, slot, state.slot(slot), state.level)
        if question:
            return Decision("ask", slot, question, "follow_up")
    return Decision("finish", reason="covered")


def record_answer(state: CardState, slot: str, question_id: str, result: GradeResult) -> CardState:
    if result.grade == "empty":  # "skip", "n/a", "idk" typed as an answer is a plain skip
        return record_skip(state, slot, question_id)
    previous = state.slot(slot)
    updated = SlotState(result.grade, "open", result.reasons, result.probes, (*previous.asked, question_id), previous.seeded)
    return CardState(state.level, {**state.slots, slot: updated}, state.questions_asked + 1, 0, slot)


def record_skip(state: CardState, slot: str, question_id: str, status: str = "skipped") -> CardState:
    if status not in ("skipped", "not_available", "not_measured"):
        raise ValueError(f"unknown skip status {status}")
    previous = state.slot(slot)
    updated = SlotState(previous.grade, status, previous.reasons, previous.probes, (*previous.asked, question_id), previous.seeded)
    # "I never measured it" and "I don't have this" are answers, not avoidance: only a plain skip counts toward the limit.
    skips = state.skips_in_a_row + 1 if status == "skipped" else 0
    return CardState(state.level, {**state.slots, slot: updated}, state.questions_asked + 1, skips, slot)
