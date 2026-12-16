import logging
from collections import Counter
from dataclasses import dataclass
from app.core.model_retry import retry_model_call
from app.schemas.resume_v2 import ResumeDocumentJSON
from app.schemas.jd import BulletDiff, BulletOption, JDExtraction, DiffPlan, BulletTruthCheck
from app.services.resume.changes import (
    all_bullets,
    filter_skills_order,
    normalise_bullet_ids,
    resume_job_titles,
    resume_supported_skill_terms,
    verify_summary,
)
from app.services.resume.hallucination_guard import analyze_rewrite_truth, HallucinationError
from app.services.resume.content_fit import enrich_diff_plan_with_content_fit
from app.core.config import settings
from app.core.llm_logging import measure, log_cost
from app.core.openai_client import ModelRuntime, get_model_runtime


logger = logging.getLogger("llm")

TAILOR_SYSTEM = """You tailor a candidate's resume to a specific JD as a senior recruiter would.

Return a DiffPlan JSON object with these EXACT fields (all required, even when empty):
- match_score: int 0-100
- must_have_coverage_found: ARRAY of skill name strings (empty array if none)
- must_have_coverage_missing: ARRAY of skill name strings (empty array if none)
- good_to_have_coverage_found: ARRAY of skill name strings (empty array if none)
- good_to_have_coverage_missing: ARRAY of skill name strings (empty array if none)
- bullets: ARRAY of BulletDiff objects {bullet_id, old, new, reason, placeholders: [], options: []} (empty array if no rewrites)
  - new must match the recommended option text for backward compatibility.
  - options must contain exactly 3 choices when rewriting a bullet:
    1. option_id "conservative": clear, low-risk rewrite close to the original evidence.
    2. option_id "impact": impact-focused rewrite using only verified metrics or placeholders.
    3. option_id "keyword": JD keyword-aligned rewrite using only resume-supported skills.
  - Every option object must be {option_id, text, reason, placeholders: []}.
- skills_reorder: OBJECT {new_order: [str], rationale: str} or null. Do NOT return the raw skills dict — use the new_order/rationale shape.
- summary_rewrite: OBJECT {old: str|null, new: str, reason: str} or null. Do NOT return a bare string — wrap in the object shape.
- suggested_additions: ARRAY of {section: str, item: str, reason: str} (empty array if none)

RULES:
- NEVER fabricate numbers/metrics. Use placeholders like [X%], [N users].
- NEVER add a skill the candidate has no evidence of. If JD requires Kubernetes and resume has zero K8s evidence, add to must_have_coverage_missing, NOT suggested_additions.
- Country-aware tone.
- Use empty arrays [] for empty coverage lists, NEVER omit fields."""

TAILOR_USER = """Resume JSON:
{resume_json}

JD Requirements JSON:
{jd_json}

Produce the DiffPlan."""

OPTIONS_SYSTEM = """You generate three safe alternatives for one resume bullet against one JD.

Return a BulletDiff JSON object with:
- bullet_id
- old
- new
- reason
- placeholders
- options

Rules:
- Return exactly three options with option_id values: conservative, impact, keyword.
- Set new to the recommended option text.
- NEVER fabricate numbers/metrics. Use placeholders like [X%], [N users].
- NEVER add a skill the candidate has no evidence of.
- Keep each option as one resume bullet."""

OPTIONS_USER = """Bullet id:
{bullet_id}

Original bullet:
{original}

Resume JSON:
{resume_json}

JD Requirements JSON:
{jd_json}

Generate exactly three alternatives."""


def jd_skill_terms(jd: JDExtraction) -> list[str]:
    return [req.skill for req in [*jd.must_have, *jd.good_to_have] if req.skill]


class TailorRejectedError(HallucinationError):
    """Nothing the model proposed survived verification.

    ``codes`` lists why, content-free, in the order the failures were seen.
    """

    def __init__(self, message: str, codes: list[str]):
        super().__init__(message)
        self.codes = list(dict.fromkeys(codes))
        self.code = self.codes[0] if len(self.codes) == 1 else "multiple_reasons"


@dataclass(frozen=True)
class _Evidence:
    jd_terms: list[str]
    resume_terms: list[str]
    titles: list[str]


def _evidence(doc: ResumeDocumentJSON, jd: JDExtraction) -> _Evidence:
    return _Evidence(jd_skill_terms(jd), resume_supported_skill_terms(doc), resume_job_titles(doc))


def _source_bullets(doc: ResumeDocumentJSON) -> dict[str, str]:
    """Bullet text by id. ``doc`` must come from ``normalise_bullet_ids`` so ids are unique."""
    return {bullet.id: bullet.text for bullet in all_bullets(doc)}


def _screen_options(diff: BulletDiff, original: str, evidence: _Evidence) -> list[str]:
    """Attach a truth check to each option and drop the ones that fail.

    Returns the reason codes of dropped options. ``diff.options`` ends up holding
    only verified options, and ``diff.new`` always equals one of them; if nothing
    survives, ``diff.options`` is empty and the caller drops the bullet.
    """
    if not diff.options:
        diff.options = [
            BulletOption(option_id="recommended", text=diff.new, reason=diff.reason, placeholders=diff.placeholders)
        ]
    kept: list[BulletOption] = []
    codes: list[str] = []
    for option in diff.options:
        try:
            truth = analyze_rewrite_truth(
                original=original,
                rewritten=option.text,
                placeholders=[p.model_dump() for p in option.placeholders],
                jd_skill_terms=evidence.jd_terms,
                resume_supported_skill_terms=evidence.resume_terms,
                resume_job_titles=evidence.titles,
            )
        except HallucinationError as exc:
            codes.append(exc.code)
            continue
        option.truth_check = BulletTruthCheck.model_validate(truth)
        kept.append(option)
    diff.options = kept
    if kept:
        chosen = next((option for option in kept if option.text == diff.new), None)
        if chosen is None:
            chosen = kept[0]
            diff.new, diff.reason = chosen.text, chosen.reason
        diff.placeholders = chosen.placeholders
        diff.truth_check = chosen.truth_check
    return codes


def _screen_plan(plan: DiffPlan, doc: ResumeDocumentJSON, evidence: _Evidence) -> None:
    """Keep only the parts of the model's plan that the resume supports.

    Failing options are dropped; a bullet goes only when no option survives. A
    summary or skills proposal is offered only if it adds nothing the resume lacks.
    Raises ``TailorRejectedError`` when something was proposed and none of it survived.
    """
    bullets = _source_bullets(doc)
    rejected: list[str] = []
    proposals = accepted = 0

    kept: list[BulletDiff] = []
    seen: set[str] = set()
    for diff in plan.bullets:
        if diff.bullet_id in seen:
            continue
        proposals += 1
        if diff.bullet_id not in bullets:
            rejected.append("unknown_bullet")
            continue
        original = bullets[diff.bullet_id]
        # The model's claimed original is not evidence, including in the UI diff.
        diff.old = original
        rejected += _screen_options(diff, original, evidence)
        if diff.options:
            kept.append(diff)
            seen.add(diff.bullet_id)
            accepted += 1
    plan.bullets = kept

    if plan.skills_reorder is not None:
        proposals += 1
        ordered = filter_skills_order(doc, plan.skills_reorder.new_order)
        if not ordered:
            rejected.append("unsupported_skill")
            plan.skills_reorder = None
        else:
            # A reorder never loses a skill: anything not mentioned follows in its current order.
            ordered += [skill for skill in doc.skills.hard if skill not in ordered]
            if ordered == doc.skills.hard:
                plan.skills_reorder = None
            else:
                plan.skills_reorder.new_order = ordered
                accepted += 1

    if plan.summary_rewrite is not None:
        proposals += 1
        try:
            if not plan.summary_rewrite.new.strip():
                raise HallucinationError("Summary rewrite is empty")
            verify_summary(doc, plan.summary_rewrite.new, jd_skill_terms=evidence.jd_terms)
        except HallucinationError as exc:
            rejected.append(exc.code)
            plan.summary_rewrite = None
        else:
            plan.summary_rewrite.old = doc.summary
            accepted += 1

    if rejected:
        logger.info("tailor_unverified_proposals_dropped", extra={"reasons": dict(Counter(rejected))})
    if proposals and not accepted and rejected:
        raise TailorRejectedError("Nothing the model proposed could be verified against the resume", rejected)


@retry_model_call()
async def tailor_resume_to_jd(
    doc: ResumeDocumentJSON,
    jd: JDExtraction,
    user_id: str | None = None,
    *,
    runtime: ModelRuntime | None = None,
) -> DiffPlan:
    """Tailor a resume to a JD via schema-enforced parse() API."""
    doc = normalise_bullet_ids(doc)
    runtime = runtime or get_model_runtime()
    manifest = runtime.manifests["tailor"]
    user = TAILOR_USER.format(
        resume_json=doc.model_dump_json(exclude={"raw_text"}),
        jd_json=jd.model_dump_json(),
    )
    async with measure("tailor", manifest=manifest):
        # A full plan is the longest generation in the product; it gets its own time budget.
        client = runtime.single_attempt_client(timeout=settings.OPENAI_TAILOR_TIMEOUT_SECONDS)
        resp = await client.chat.completions.parse(
            model=manifest.model_snapshot,
            response_format=DiffPlan,
            messages=[{"role": "system", "content": TAILOR_SYSTEM},
                      {"role": "user", "content": user}],
            **manifest.parameters.request_options(),
        )
        log_cost("tailor", resp.usage, manifest=manifest, response_model=getattr(resp, "model", None))
        plan = resp.choices[0].message.parsed
        if plan is None:
            raise ValueError("OpenAI returned no parsed content for JD tailor")
        _screen_plan(plan, doc, _evidence(doc, jd))
        return enrich_diff_plan_with_content_fit(doc, jd, plan)


@retry_model_call()
async def generate_bullet_options(
    *,
    doc: ResumeDocumentJSON,
    jd: JDExtraction,
    bullet_id: str,
    original: str,
    user_id: str | None = None,
    runtime: ModelRuntime | None = None,
) -> BulletDiff:
    """Generate three JD-aware alternatives for one bullet."""
    doc = normalise_bullet_ids(doc)
    bullet_lookup = _source_bullets(doc)
    if bullet_id not in bullet_lookup:
        raise HallucinationError("Options request references an unknown source bullet")
    if original != bullet_lookup[bullet_id]:
        raise HallucinationError("Original bullet does not match the stored source")
    original = bullet_lookup[bullet_id]
    runtime = runtime or get_model_runtime()
    manifest = runtime.manifests["tailor_options"]
    user = OPTIONS_USER.format(
        bullet_id=bullet_id,
        original=original,
        resume_json=doc.model_dump_json(exclude={"raw_text"}),
        jd_json=jd.model_dump_json(),
    )
    async with measure("tailor_options", manifest=manifest):
        resp = await runtime.single_attempt_client().chat.completions.parse(
            model=manifest.model_snapshot,
            response_format=BulletDiff,
            messages=[{"role": "system", "content": OPTIONS_SYSTEM},
                      {"role": "user", "content": user}],
            **manifest.parameters.request_options(),
        )
        log_cost("tailor_options", resp.usage, manifest=manifest, response_model=getattr(resp, "model", None))
        diff = resp.choices[0].message.parsed
        if diff is None:
            raise ValueError("OpenAI returned no parsed content for bullet options")
        if diff.bullet_id != bullet_id:
            raise HallucinationError("Options response does not match the requested source bullet")
        diff.old = original
        codes = _screen_options(diff, original, _evidence(doc, jd))
        if not diff.options:
            raise TailorRejectedError("None of the generated options could be verified against the resume", codes)
        return diff
