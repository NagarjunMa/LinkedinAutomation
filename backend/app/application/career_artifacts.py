"""Deterministic projections from the saved target mapping and eligible ledger."""

from collections import defaultdict

from app.application.grounded_tailor import Contribution, render_confirmed_result, render_contribution, safe_unmeasured_text
from app.schemas.career.artifacts import CareerArtifactPreview, HiringBriefEntry, InterviewStory, LearningStep
from app.schemas.career.common import SourceRef
from app.schemas.career.evidence import CareerEvidenceItem, EvidenceRevisionRef
from app.schemas.career.jd_mapping import TargetJDMapping

_LEARNING_STEPS = {
    "learning_only": ("practice", "Practice the requirement in a small exercise and note what you can demonstrate."),
    "no_matching_confirmed_evidence": (
        "clarify_experience", "Check for relevant experience. If this is a genuine gap, choose a practice exercise.",
    ),
    "qualification_unresolved": ("clarify_requirement", "Clarify the qualification before choosing what to practice."),
    "additional_qualification_unverified": (
        "clarify_requirement", "Identify which part of the qualification you can substantiate.",
    ),
}


def project_career_artifacts(
    mapping: TargetJDMapping, jd_source: SourceRef, eligible: list[CareerEvidenceItem],
) -> CareerArtifactPreview:
    items = {(item.evidence_id, item.revision): item for item in eligible}
    linked = defaultdict(list)
    for item in eligible:
        if item.scope and item.scope.startswith("action:"):
            linked[item.scope].append(item)
    stories: dict[tuple[str, int], InterviewStory] = {}
    brief = []
    learning_plan = []
    for row in mapping.requirements:
        ref = row.evidence
        key = (ref.evidence_id, ref.revision) if ref else None
        item = items.get(key) if key else None
        contribution = render_contribution(item) if item else None
        state, reason = row.state, row.reason_code
        claim_state = state in ("supported", "communication_gap", "partial")
        summary = contribution.text if contribution and claim_state else None
        if contribution and state in ("supported", "communication_gap"):
            if key not in stories:
                related = linked[f"action:{ref.evidence_id}:{ref.revision}"]
                stories[key] = _story(item, contribution, ref, related)
            stories[key].requirements.append(row.requirement)
        elif ref and (item is None or (claim_state and contribution is None)):
            state, reason, ref = "unresolved", "claim_needs_review", None

        brief.append(HiringBriefEntry(
            requirement=row.requirement, requirement_label=row.confirmed_label, priority=row.priority, state=state, reason=reason, evidence=ref,
            summary=summary,
        ))
        if (step := _LEARNING_STEPS.get(reason)) is not None:
            kind, suggestion = step
            learning_plan.append(LearningStep(
                requirement=row.requirement, requirement_label=row.confirmed_label, evidence=ref, kind=kind, suggestion=suggestion,
            ))
    return CareerArtifactPreview(
        schema_version=1, target_id=mapping.target_id, jd_evaluation_id=mapping.jd_evaluation_id,
        resume_document_id=mapping.resume_document_id, jd_source=jd_source, jd_text_sha256=mapping.jd_text_sha256, jd_extraction_sha256=mapping.extraction_sha256,
        stories=list(stories.values()),
        brief=brief, learning_plan=learning_plan,
    )


def _story(
    item: CareerEvidenceItem, contribution: Contribution, ref: EvidenceRevisionRef, related: list[CareerEvidenceItem],
) -> InterviewStory:
    action, _, context = contribution.action.partition("; context: ")
    context = context.strip()
    story = InterviewStory(
        evidence=ref, requirements=[], action=action if action and context else contribution.action,
        method=contribution.method, context=context or None, implementation=contribution.technical_depth,
        ownership=item.ownership, ownership_scope=item.scope if item.ownership in ("team", "shared") else None,
        qualifiers=item.qualifiers, result=contribution.outcome, metric=contribution.metric,
        result_ownership=item.ownership if contribution.outcome else None,
    )
    for category in ("problem", "requirement", "outcome"):
        candidates = [entry for entry in related if entry.category == category]
        if len(candidates) != 1:
            continue
        evidence = candidates[0]
        citation = EvidenceRevisionRef(evidence_id=evidence.evidence_id, revision=evidence.revision)
        if not all(safe_unmeasured_text(qualifier) for qualifier in evidence.qualifiers):
            continue
        if category == "outcome":
            if story.result or evidence.ownership == "unknown":
                continue
            result = render_confirmed_result(evidence, evidence.claim.rstrip(".。 "))
            if result is not None:
                story.result, story.metric, _ = result
                story.result_evidence = citation
                story.result_ownership = evidence.ownership
                story.result_qualifiers = evidence.qualifiers
        elif safe_unmeasured_text(evidence.claim):
            statement = " ".join([evidence.claim, *(f"({value})" for value in evidence.qualifiers)])
            if len(statement) <= 240 and statement.isprintable():
                if category == "problem" and not story.context:
                    story.context, story.context_evidence = statement, citation
                elif category == "requirement":
                    story.constraint, story.constraint_evidence = statement, citation
    return story
