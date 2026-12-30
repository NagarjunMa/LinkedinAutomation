"""Shared vocabulary for the evidence interview: one card per work episode, eight slots."""

import re
from typing import Literal, get_args

from app.schemas.profile import WorkFamily

Slot = Literal[
    "problem_context", "personal_contribution", "scope_and_scale", "key_decisions_and_tradeoffs",
    "hardest_problem", "outcome_and_evidence", "reflection", "alignment_and_influence",
]
SLOTS: tuple[str, ...] = get_args(Slot)
WORK_FAMILIES: tuple[str, ...] = get_args(WorkFamily)
Level = Literal["junior", "mid", "senior", "staff"]
LEVELS: tuple[str, ...] = get_args(Level)
Grade = Literal["empty", "vague", "complete"]
# How a slot ended when the user chose not to answer. "open" means it can still be asked about.
SlotStatus = Literal["open", "skipped", "not_available", "not_measured"]

_STAFF = {"staff", "principal", "director", "head", "vp", "executive", "chief", "distinguished"}
_SENIOR = {"senior", "sr", "lead"}
_JUNIOR = {"intern", "junior", "jr", "entry", "graduate", "associate", "trainee", "student", "coordinator", "assistant"}


def level_from_seniority(text: str | None) -> Level:
    """Map the free-text seniority on the career target to a level. Unknown text reads as mid."""
    words = set(re.findall(r"[a-z]+", (text or "").lower()))
    if words & _STAFF:
        return "staff"
    if words & _SENIOR:
        return "senior"
    if words & _JUNIOR:
        return "junior"
    if "manager" in words:
        return "senior"
    return "mid"
