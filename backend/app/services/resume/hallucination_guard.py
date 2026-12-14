"""Hallucination guard for resume bullet rewrites.

This module detects when a rewritten bullet introduces numeric quantities that
were not present in the original text, which is a strong signal that the LLM
fabricated metrics.

Known limitation — written-number bypass:
    Numbers spelled out as words (e.g. "fifty percent", "a million users") are
    NOT caught by the regex here.  The LLM system prompts (evaluator, tailor,
    rewriter) include explicit instructions forbidding written-out numbers, so
    the primary defence for that class of hallucination must live at the prompt
    level rather than in this post-hoc regex check.
"""
import re
from typing import Iterable, List, Optional


class HallucinationError(Exception):
    """A rewrite claims something the resume does not support. ``code`` names the kind."""

    code = "unsupported_claim"


class FabricatedNumberError(HallucinationError):
    code = "fabricated_number"


class UnsupportedSkillError(HallucinationError):
    code = "unsupported_skill"


class UnearnedTitleError(HallucinationError):
    code = "unearned_title"


# Matches numeric tokens including:
#   - plain integers and decimals:  42, 3.14, 1,000
#   - scientific notation:          1e6, 2.5e7, 3E-2
#   - common metric suffixes:       5k, 10M, 2B, 30%
#   - multiplier suffix:            3x, 10X
# A number glued to a letter before it ("S3", "EC2", "p99") is an identifier, not a
# metric. A unit after it ("40ms", "5TB", "3yrs", "1st", "20pct") is part of the metric.
_NUMBER_RE = re.compile(
    r"(?<![A-Za-z_\d])\d+(?:[.,]\d+)*(?:[eE][+-]?\d+)?(?:\s?%|[A-Za-z]+)?"
)
_THOUSANDS_RE = re.compile(r"(?<=\d),(?=\d{3}(?!\d))")

# A placeholder is a bracketed label with no digits, e.g. "[X%]" or "[N users]".
# Anything else a model lists as a placeholder is a leaked number, not a token.
_PLACEHOLDER_RE = re.compile(r"^\[[^\]\d]*\]$")

_ROLE_NOUN = r"(?:engineer|developer|dev|architect|scientist|analyst|manager|consultant|programmer|designer|sde|swe|sre)(?![A-Za-z0-9])"
_MODIFIERS = (
    r"(?:(?:software|backend|back-end|frontend|front-end|full[- ]?stack|data|platform|ml|machine learning|"
    r"site reliability|devops|mobile|cloud|security|systems|infrastructure|qa|test|web|application|"
    r"solutions?|engineering|product|technical)\s+){0,2}"
)
# (key, pattern). A claim is a title attached to a role, never a bare word, so verbs
# such as "Lead migration of..." pass.
_TITLE_CLAIMS = (
    ("senior", rf"(?:senior|sr\.?)[\s-]+{_MODIFIERS}{_ROLE_NOUN}"),
    ("staff", rf"staff[\s-]+{_MODIFIERS}{_ROLE_NOUN}"),
    ("principal", rf"principal[\s-]+{_MODIFIERS}{_ROLE_NOUN}"),
    ("lead", rf"lead[\s-]+{_MODIFIERS}{_ROLE_NOUN}"),
    ("lead", r"(?:tech(?:nical)?|team|engineering)[\s-]+lead(?![A-Za-z0-9])"),
    ("head", r"head\s+of\s+\w+"),
    ("director", r"director(?:\s+of\s+\w+)?"),
    ("vp", r"(?:vp|vice\s+president)(?:\s+of\s+\w+)?"),
    ("chief", r"chief\s+\w+"),
    ("manager", r"engineering\s+manager"),
)
_TITLE_CLAIM_RES = [
    (key, re.compile(rf"(?<![A-Za-z0-9]){pattern}", re.IGNORECASE)) for key, pattern in _TITLE_CLAIMS
]
_ALIASES = {"senior": ("senior", "sr"), "vp": ("vp", "vice president"), "manager": ("manager",)}
# "mentored senior engineers", "worked with Staff Engineers": someone else's title.
_OTHERS_CONTEXT_RE = re.compile(
    r"\b(?:mentor(?:ed|ing)?|coach(?:ed|ing)?|with|under|for|to|alongside|by|from)\s+(?:the\s+|our\s+|a\s+|an\s+)?$",
    re.IGNORECASE,
)


def _normalise_number(token: str) -> str:
    return _THOUSANDS_RE.sub("", token).replace(" ", "").lower()


def _extract_numbers(text: str) -> set:
    return {_normalise_number(m.group(0)) for m in _NUMBER_RE.finditer(text)}


def _contains_phrase(text: str, phrase: str) -> bool:
    """Whole-term, case-insensitive match ("Java" is not in "JavaScript", "Go" is not in "Google").

    Spaces and hyphens inside the term are interchangeable ("machine learning" = "machine-learning").
    """
    words = phrase.strip().split()
    if not words:
        return False
    body = r"[\s-]+".join(re.escape(word).replace(r"\-", "-") for word in words)
    return re.search(rf"(?<![A-Za-z0-9+#]){body}(?![A-Za-z0-9+#])", text, re.IGNORECASE) is not None


def _real_placeholder_tokens(placeholders: List[dict]) -> list[str]:
    return [
        token
        for ph in placeholders
        if isinstance(token := ph.get("token"), str) and _PLACEHOLDER_RE.match(token)
    ]


def _redact_placeholders(text: str, placeholders: List[dict]) -> str:
    for token in _real_placeholder_tokens(placeholders):
        text = text.replace(token, "")
    return text


def check_no_unprompted_numbers(
    original: str,
    rewritten: str,
    placeholders: List[dict],
) -> None:
    """Raise HallucinationError if rewritten introduces digits not in original
    and not protected by a placeholder token."""
    redacted = _redact_placeholders(rewritten, placeholders)
    leaked = _extract_numbers(redacted) - _extract_numbers(original)
    if leaked:
        raise FabricatedNumberError(
            f"Rewritten bullet introduced numbers not in original: {sorted(leaked)}"
        )


def _holds_title(text: str, key: str) -> bool:
    return any(_contains_phrase(text, alias) for alias in _ALIASES.get(key, (key,)))


def check_no_unearned_seniority(
    original: str,
    rewritten: str,
    resume_job_titles: Iterable[str],
) -> None:
    """Raise if rewritten claims a title the resume does not hold.

    Deliberately small: it looks for a title word attached to a role ("Senior
    Engineer", "Head of X"), skips other people's titles ("mentored senior
    engineers") and accepts anything already in ``original`` or a held job title.
    """
    titles = [title for title in resume_job_titles if title]
    claimed: list[str] = []
    for key, pattern in _TITLE_CLAIM_RES:
        for match in pattern.finditer(rewritten):
            if _OTHERS_CONTEXT_RE.search(rewritten[: match.start()]):
                continue
            if key not in claimed:
                claimed.append(key)
    for key in claimed:
        if _holds_title(original, key) or any(_holds_title(title, key) for title in titles):
            continue
        raise UnearnedTitleError(f"Rewritten text claims a '{key}' title that is not in the resume")


def analyze_rewrite_truth(
    *,
    original: str,
    rewritten: str,
    placeholders: List[dict],
    jd_skill_terms: Iterable[str] = (),
    resume_supported_skill_terms: Iterable[str] = (),
    resume_job_titles: Optional[Iterable[str]] = None,
    seniority_original: Optional[str] = None,
) -> dict:
    """Return truth-check metadata or raise on unsupported claims.

    This intentionally stays conservative. It proves only the things the app can
    verify cheaply at rewrite time: numeric claims, explicit JD skill names and,
    when ``resume_job_titles`` is given, seniority titles. ``None`` skips the
    title check; an empty list means the resume holds no titles at all.
    Unsupported broader claims still rely on the LLM prompt and user review.
    """
    check_no_unprompted_numbers(
        original=original,
        rewritten=rewritten,
        placeholders=placeholders,
    )
    if resume_job_titles is not None:
        check_no_unearned_seniority(
            original if seniority_original is None else seniority_original, rewritten, resume_job_titles
        )

    placeholder_tokens = _real_placeholder_tokens(placeholders)
    redacted = _redact_placeholders(rewritten, placeholders)

    orig_nums = _extract_numbers(original)
    new_nums = _extract_numbers(redacted)
    verified_numbers = sorted(new_nums & orig_nums)
    numeric_claims = "placeholder_used" if placeholder_tokens else "verified"

    supported = {term for term in resume_supported_skill_terms if term}
    introduced_skills = [
        term
        for term in jd_skill_terms
        if term and _contains_phrase(rewritten, term) and not _contains_phrase(original, term)
    ]
    unsupported_skills = [
        term
        for term in introduced_skills
        if not any(_contains_phrase(supported_term, term) for supported_term in supported)
    ]
    if unsupported_skills:
        raise UnsupportedSkillError(
            f"Rewritten bullet introduced unsupported JD skills: {sorted(set(unsupported_skills))}"
        )

    return {
        "numeric_claims": numeric_claims,
        "new_skill_status": "resume_supported" if introduced_skills else "none",
        "unsupported_claims": [],
        "placeholders_used": placeholder_tokens,
        "source_evidence": [original] if original else [],
        "verified_numbers": verified_numbers,
        "verified_skills": sorted(set(introduced_skills)),
    }
