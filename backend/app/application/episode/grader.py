"""Grade one slot answer as empty, vague or complete, using text rules only. No model is called."""

import re
from dataclasses import dataclass
from typing import Callable

from .packs import Pack

_NUMBER = re.compile(
    r"\d|\b(half|double|doubled|tripled|twice|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|dozen|zero)\b",
    re.IGNORECASE,
)
_FIRST_PERSON = re.compile(r"\b(I|I'm|I've|I'd)\b", re.IGNORECASE)
_REJECTED = re.compile(
    r"\b(over|instead of|rather than|versus|vs\.?|rejected|ruled out|considered|and not|did not|didn't|kept)\b", re.IGNORECASE
)
_COST = re.compile(
    r"\b(cost|trade-?off|downside|gave up|give up|meant|at the expense|lost|lose|slower|more expensive|risk|behind"
    r"|no replay|limitation|drawback|could not|couldn't|cannot|can't|no concurrent)\b",
    re.IGNORECASE,
)
_CHANGE = re.compile(r"\b(from|before|was|were|went|fell|dropped|rose|grew|down|up)\b.{0,200}?\bto\b", re.IGNORECASE | re.DOTALL)
_SOURCE = re.compile(
    r"\b(dashboard|logs?|report|query|tests?|survey|invoice|history|bill|billing|measured|counted|count|audit|benchmark"
    r"|profil\w+|analytics|scorecard|sign-ins?|tickets?|read from|according to|checked)\b",
    re.IGNORECASE,
)
_AUTHORITY = re.compile(
    r"\b(approv\w+|sign\w*|reject\w*|escalat\w+|authori[sz]\w+|decided|my call|final say|stop[- ]work|reported to|could not approve)\b",
    re.IGNORECASE,
)
_MONEY = re.compile(r"[$€£₹]|\b(usd|eur|gbp|inr|dollars?|euros?|rupees?|lakh|crore)\b", re.IGNORECASE)
_SERVICE = re.compile(r"\b(service|otif|fill rate|stock-?outs?|on[- ]time|quality|availability)\b", re.IGNORECASE)

MAX_ANSWER_CHARS = 4000  # answers are untrusted; cap them so no pattern can be made to run long
_QUOTES = str.maketrans({"\u2019": "'", "\u2018": "'", "\u201c": '"', "\u201d": '"'})

_FEATURES: dict[str, Callable[[str], bool]] = {
    "number": lambda text: bool(_NUMBER.search(text)),
    "first_person": lambda text: bool(_FIRST_PERSON.search(text)),
    "rejected_option": lambda text: bool(_REJECTED.search(text)),
    "cost_named": lambda text: bool(_COST.search(text)),
    "baseline": lambda text: bool(_CHANGE.search(text)) or len(re.findall(r"\d+(?:[.,]\d+)?", text)) >= 2,
    "source": lambda text: bool(_SOURCE.search(text)),
    "authority": lambda text: bool(_AUTHORITY.search(text)),
    "money": lambda text: bool(_MONEY.search(text)),
    "service_named": lambda text: bool(_SERVICE.search(text)),
}


def has_feature(name: str, text: str) -> bool:
    if name.startswith("min_words_"):
        return len(text.split()) >= int(name.rsplit("_", 1)[1])
    return _FEATURES[name](text)


@dataclass(frozen=True)
class GradeResult:
    grade: str                  # empty | vague | complete
    reasons: tuple[str, ...]    # tell ids and "missing:<feature>", in the order found
    probes: tuple[str, ...]     # probe kinds or question ids that would fix it, most important first


def grade_answer(pack: Pack, slot: str, text: str) -> GradeResult:
    text = " ".join(text.translate(_QUOTES).split())[:MAX_ANSWER_CHARS]
    if any(pattern.search(text) for pattern in pack.empty_patterns):
        return GradeResult("empty", (), ())
    reasons: list[str] = []
    probes: list[str] = []
    for tell in pack.tells:
        if tell.slot != slot or not tell.pattern.search(text):
            continue
        if tell.unless and has_feature(tell.unless, text):
            continue
        reasons.append(tell.id)
        probes.append(tell.question or tell.probe or "")
    for need in pack.needs[slot]:
        if not has_feature(need.feature, text):
            reasons.append(f"missing:{need.feature}")
            probes.append(need.probe)
    return GradeResult("vague" if reasons else "complete", tuple(reasons), tuple(dict.fromkeys(probes)))
