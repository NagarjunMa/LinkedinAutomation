"""Verify preparation content and version policy without PostgreSQL-specific locks."""

from datetime import datetime, timezone
from hashlib import sha256
from types import SimpleNamespace
from unittest.mock import Mock
from uuid import uuid4

import pytest
from cryptography.fernet import Fernet
from pydantic import SecretStr
from sqlalchemy import event, literal, select, text
from sqlalchemy.orm import attributes

from app.application.career_artifacts import project_career_artifacts
from app.application.career_preparation import CareerPreparationService
from app.application.errors import ExternalServiceError, InvalidOperationError, ResourceConflictError, ResourceNotFoundError
from app.application.grounded_tailor import plan_grounded_bullets, wording_options
from app.core.config import settings
from app.models.career_lineage import CareerPreparationRow
from app.repositories.jd_repository import jd_extraction_digest
from app.schemas.career.artifacts import GenerateCareerPreparation
from app.schemas.career.evidence import CareerEvidenceItem
from app.schemas.career.jd_mapping import TargetJDMapping
from app.schemas.career.resume import ResumePolicyProfile


@pytest.fixture
def preparation():
    mapping = TargetJDMapping(
        schema_version=1, policy_version="jd-mapping-v1", target_id="target", jd_evaluation_id="evaluation",
        resume_document_id="resume", jd_text_sha256=sha256(b"Go").hexdigest(), extraction_sha256=jd_extraction_digest({}),
        jd_source={"source_id": "jd", "source_version": 1}, resume_comparable=True,
        requirements=[
            {
                "requirement": {"requirement_id": f"must_have-{index}", "revision": str(index) * 64,
                                "source_start": index, "source_end": index + 1},
                "priority": "must_have", "kind": "technical", "state": state, "reason_code": reason,
                "follow_up": None, "confirmed_label": label,
                "evidence": {"evidence_id": evidence_id, "revision": 2} if evidence_id else None,
            } for index, (label, state, reason, evidence_id) in enumerate([
                ("Go", "supported", "confirmed_application", "action"),
                ("Rust", "knowledge_gap", "learning_only", "study"),
                ("Ruby", "experience_gap", "no_matching_confirmed_evidence", None),
            ], 1)
        ],
    )
    common = {
        "schema_version": 1, "owner_id": "owner", "revision": 2, "lifecycle": "confirmed",
        "ownership": "individual", "scope": "release checker", "support": "candidate_statement",
        "sources": [{"source_id": "note", "source_version": 1, "relationship": "supports",
                     "locator": "chars:0-10", "excerpt_sha256": "f" * 64, "extraction": "candidate"}],
    }
    evidence = [CareerEvidenceItem(
        **dict(common, scope="action:action:2" if category in ("outcome", "requirement") else common["scope"]),
        evidence_id=key, category=category, claim=claim,
    ) for key, category, claim in [
        ("action", "action", "I used Go to check a rollout; context: manual review."),
        ("outcome", "outcome", "improved rollback validation."),
        ("constraint", "requirement", "Keep rollbacks reversible."),
        ("study", "skill", "I am learning Rust."),
    ]]
    return mapping, evidence


def test_story_projections_preserve_tailor_wording_and_cite_independent_blocks(preparation):
    mapping, evidence = preparation
    result = project_career_artifacts(mapping, mapping.jd_source, evidence)
    [story] = result.stories
    assert story.context == "manual review"
    assert story.constraint_evidence.evidence_id == "constraint"
    assert story.result_evidence.evidence_id == "outcome"
    assert [step.kind for step in result.learning_plan] == ["practice", "clarify_experience"]
    [bullet], _ = plan_grounded_bullets(mapping, evidence, ResumePolicyProfile(
        schema_version=1, profile_id="universal", policy_version="test", universal_rules_version="test",
        market_overlay="universal", page_limit=1,
    ), resume_version_id=None)
    assert wording_options(bullet)["action_first"] == "To check a rollout; context: manual review, used Go."
    other_action = evidence[0].model_copy(update={"evidence_id": "other-action"})
    with_other_action = project_career_artifacts(mapping, mapping.jd_source, [other_action, *evidence])
    assert with_other_action == result
    bad_qualifier = evidence[1].model_copy(update={"qualifiers": ["saved 30%"]})
    no_outcome = project_career_artifacts(mapping, mapping.jd_source, [evidence[0], bad_qualifier, *evidence[2:]])
    assert no_outcome.stories[0].result is None
    empty_context = evidence[0].model_copy(update={"claim": "I used Go to check a rollout; context:   ; implementation: added fallback."})
    assert project_career_artifacts(mapping, mapping.jd_source, [empty_context]).stories[0].context is None
    assert not project_career_artifacts(mapping, mapping.jd_source, evidence[1:]).stories


def test_saved_version_replays_review_and_redacts_before_returning(db_session, preparation, monkeypatch):
    mapping, evidence = preparation
    service = CareerPreparationService(db_session, "owner", "target", "evaluation")
    CareerPreparationRow.__table__.create(db_session.connection())

    @event.listens_for(db_session, "before_flush")
    def set_test_timestamp(session, *_):
        for row in session.new:
            if isinstance(row, CareerPreparationRow):
                row.created_at = datetime.now(timezone.utc)

    @event.listens_for(db_session, "loaded_as_persistent")
    def restore_timestamps(_, row):
        if isinstance(row, CareerPreparationRow):
            for name in ("created_at", "reviewed_at"):
                value = getattr(row, name)
                if value is not None and value.tzinfo is None:
                    attributes.set_committed_value(row, name, value.replace(tzinfo=timezone.utc))

    refresh = db_session.refresh

    def refresh_utc(row, fields):
        refresh(row, fields)
        restore_timestamps(db_session, row)

    monkeypatch.setattr(db_session, "refresh", refresh_utc)
    monkeypatch.setattr(settings, "CAREER_TRANSCRIPT_KEY", SecretStr(Fernet.generate_key().decode()))
    preview = project_career_artifacts(mapping, mapping.jd_source, evidence)
    active = {item.evidence_id for item in evidence}
    service.career = Mock()
    service.career.preview_career_artifacts.return_value = preview
    service.career.repo.get_target.return_value = SimpleNamespace(status="active", jd_source_id="jd", jd_source_version=1)
    service.career.repo.get_source.return_value = SimpleNamespace(content_sha256=preview.jd_text_sha256)
    service.evidence = Mock(owner="owner")
    service.evidence.eligible_keys.side_effect = lambda _: select(literal("action"), literal(2)).where(
        literal("action" in active),
    ).union_all(*(select(literal(key), literal(2)) for key in sorted(active - {"action"})))
    evaluation = SimpleNamespace(resume_document_id="resume", jd_text="Go", extracted_requirements={})
    monkeypatch.setattr("app.application.career_preparation.JDEvaluationRepository.current_owned",
                        lambda *args, **kwargs: evaluation)

    request = GenerateCareerPreparation(request_id=uuid4(), previous_version=None)
    first = service.generate(request)
    assert first.version == 1 and first.reviewed_at is None
    assert service.generate(request) == first
    assert len(service.history(None)) == 1
    assert service.history(1) == []
    with pytest.raises(ResourceConflictError):
        service.generate(request.model_copy(update={"request_id": uuid4()}))
    with pytest.raises(ResourceNotFoundError):
        service.get(2)
    reviewed = service.get(1, review=True)
    assert reviewed.reviewed_at is not None
    assert service.get(1, review=True).reviewed_at == reviewed.reviewed_at

    active.remove("outcome")
    redacted = service.get(1)
    assert redacted.omitted_entries == 1
    assert redacted.stories[0].result_evidence is None
    assert redacted.stories[0].constraint_evidence.evidence_id == "constraint"
    service.evidence.lock_eligible_revisions.side_effect = InvalidOperationError("revoked")
    with pytest.raises(ResourceConflictError, match="Preparation evidence changed"):
        service.get(1, review=True)
    evaluation.jd_text = "Different JD"
    with pytest.raises(ResourceConflictError, match="job analysis changed"):
        service.get(1)
    db_session.execute(text("UPDATE career_preparation_versions SET ciphertext = 'bad'"))
    db_session.commit()
    with pytest.raises(ExternalServiceError):
        service.get(1)
