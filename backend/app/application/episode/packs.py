"""Load and check the role-family question packs. Packs are data: adding a family needs no code."""

import json
import re
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

from .model import LEVELS, SLOTS, WORK_FAMILIES

_DIR = Path(__file__).parent / "packs"


@dataclass(frozen=True)
class Question:
    id: str
    text: str
    levels: tuple[str, ...]
    probes: tuple[str, ...]


@dataclass(frozen=True)
class Tell:
    id: str
    slot: str
    pattern: re.Pattern[str]
    unless: str | None
    probe: str | None      # a probe kind, answered by any question tagged with it
    question: str | None   # or one exact question id


@dataclass(frozen=True)
class Need:
    feature: str
    probe: str


@dataclass(frozen=True)
class Pack:
    family: str
    label: str
    unit: str
    opening_prompts: tuple[str, ...]
    required_slots: dict[str, tuple[str, ...]]
    questions: dict[str, tuple[Question, ...]]
    tells: tuple[Tell, ...]
    slot_order: tuple[str, ...]
    empty_patterns: tuple[re.Pattern[str], ...]
    needs: dict[str, tuple[Need, ...]]

    def question(self, question_id: str) -> Question:
        for questions in self.questions.values():
            for question in questions:
                if question.id == question_id:
                    return question
        raise KeyError(question_id)


def _tell(raw: dict) -> Tell:
    if bool(raw.get("probe")) == bool(raw.get("question")):
        raise ValueError(f"tell {raw['id']} needs exactly one of probe or question")
    if raw["slot"] not in SLOTS:
        raise ValueError(f"tell {raw['id']} names unknown slot {raw['slot']}")
    return Tell(raw["id"], raw["slot"], re.compile(raw["pattern"], re.IGNORECASE),
                raw.get("unless"), raw.get("probe"), raw.get("question"))


@lru_cache(maxsize=None)
def load_pack(family: str) -> Pack:
    if family not in WORK_FAMILIES:
        raise ValueError(f"unknown work family {family}")
    core = json.loads((_DIR / "core.json").read_text(encoding="utf-8"))
    raw = json.loads((_DIR / f"{family}.json").read_text(encoding="utf-8"))
    if raw["family"] != family:
        raise ValueError(f"{family}.json declares family {raw['family']}")
    if raw["unit"] not in ("project", "episode"):
        raise ValueError(f"{family}: unit must be project or episode")
    if set(raw["slots"]) != set(SLOTS):
        raise ValueError(f"{family}: slots must be exactly {SLOTS}")
    if set(raw["required_slots"]) != set(LEVELS):
        raise ValueError(f"{family}: required_slots must list every level")
    questions: dict[str, tuple[Question, ...]] = {}
    seen: set[str] = set()
    for slot in SLOTS:
        items = []
        for number, item in enumerate(raw["slots"][slot]["questions"], start=1):
            expected = f"{family}.{slot}.{number}"
            if item["id"] != expected or item["id"] in seen:
                raise ValueError(f"{family}: question id {item['id']} should be {expected}")
            if not item["text"].strip() or not item["levels"] or not set(item["levels"]) <= set(LEVELS):
                raise ValueError(f"{family}: question {item['id']} needs text and known levels")
            seen.add(item["id"])
            items.append(Question(item["id"], item["text"].strip(), tuple(item["levels"]), tuple(item.get("probes", ()))))
        questions[slot] = tuple(items)
    for level, slots in raw["required_slots"].items():
        if not set(slots) <= set(SLOTS):
            raise ValueError(f"{family}: required_slots[{level}] names an unknown slot")
        for slot in slots:
            if not any(level in question.levels for question in questions[slot]):
                raise ValueError(f"{family}: no {slot} question for level {level}")
    # Family tells come first: their follow-up is more specific than a core one.
    tells = tuple(_tell(item) for item in [*raw.get("tells", []), *core["tells"]])
    for tell in tells:
        if tell.question and tell.question not in seen:
            raise ValueError(f"tell {tell.id} points at missing question {tell.question}")
    if len({tell.id for tell in tells}) != len(tells):
        raise ValueError(f"{family}: duplicate tell id")
    return Pack(
        family=family, label=raw["label"], unit=raw["unit"],
        opening_prompts=tuple(raw["opening_prompts"]),
        required_slots={level: tuple(slots) for level, slots in raw["required_slots"].items()},
        questions=questions, tells=tells,
        slot_order=tuple(raw.get("slot_order", core["slot_order"])),
        empty_patterns=tuple(re.compile(pattern, re.IGNORECASE) for pattern in core["empty_patterns"]),
        needs={slot: tuple(Need(n["feature"], n["probe"])
                           for n in [*core["features"][slot], *raw.get("features", {}).get(slot, [])]) for slot in SLOTS},
    )
