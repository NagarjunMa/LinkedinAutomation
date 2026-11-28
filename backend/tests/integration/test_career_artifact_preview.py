"""Exercise the first career artifact projection against the saved JD and real ledger."""

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest
from alembic import command
from cryptography.fernet import Fernet
from fastapi.testclient import TestClient
from pydantic import SecretStr
from sqlalchemy import text, update
from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import Session

from app.application.career_service import CareerApplicationService
from app.application.errors import ResourceConflictError, ResourceNotFoundError
from app.application.evidence_service import EvidenceService
from app.application.grounded_tailor import plan_grounded_bullets
from app.application.linkedin_pdf_service import LinkedInPdfService
from app.application.linkedin_review import LinkedInReviewService
from app.core import auth
from app.core.config import settings
from app.db.session import get_db
from app.main import app
from app.models.jd_evaluation import JDEvaluation
from app.models.resume_document import ResumeDocument
from app.models.user import User
from app.schemas.career.evidence import EvidenceDecisionInput, EvidenceProposal
from app.schemas.career.persistence import CareerSourceCreate, CareerTargetInput
from app.schemas.career.resume import ResumePolicyProfile

pytestmark = pytest.mark.postgres


def test_artifact_preview_uses_exact_revisions_and_distinguishes_gaps(migrated_database, monkeypatch):
    engine, config = migrated_database
    command.upgrade(config, "head")
    owner, peer, document_id, evaluation_id = (str(uuid4()) for _ in range(4))
    monkeypatch.setattr(settings, "CAREER_TRANSCRIPT_KEY", SecretStr(Fernet.generate_key().decode()))
    jd_text = "Python\nGo\nTerraform\nRust"
    measured_claim = (
        "I used Python to check releases; context: manual review; implementation: added fallback; "
        "result: reduced manual review time by approximately 20%."
    )
    with Session(engine) as db:
        db.add_all([User(user_id=owner), User(user_id=peer)])
        db.flush()
        db.add(ResumeDocument(
            id=document_id, user_id=owner, original_filename="synthetic.pdf", file_path="synthetic",
            file_type="pdf", raw_text="", parsed_json={
                "contact": {"name": "Synthetic candidate"}, "raw_text": "", "experience": [{
                    "company": "Synthetic company", "role": "Engineer", "bullets": [{
                        "id": "b1", "text": measured_claim, "raw_text": measured_claim,
                    }],
                }],
            },
        ))
        db.flush()
        db.add(JDEvaluation(
            id=evaluation_id, user_id=owner, resume_document_id=document_id, jd_text=jd_text,
            extracted_requirements={
                "must_have": [{"skill": skill, "evidence_from_jd": skill, "type": "technical"}
                              for skill in jd_text.splitlines()],
                "good_to_have": [], "seniority": "mid", "primary_role_category": "SWE", "country_hint": "US",
            },
            diff_plan={}, match_score=0,
        ))
        service = CareerApplicationService(db, owner)
        jd_source = service.add_source(CareerSourceCreate(kind="job_description", content=jd_text)).source
        target = service.create_target(CareerTargetInput(
            role_family="Platform Engineer", seniority="mid", job_description=jd_source,
        ))
        measured = _confirm(
            db, owner, measured_claim,
            ownership="team", scope="release checker", qualifiers=["during the pilot"],
            measurement={"method": "sampled logs", "scope": "pilot releases", "estimated": True},
        )
        with monkeypatch.context() as fixed:
            fixed.setattr("app.application.evidence_service.uuid4", lambda: "00000000-0000-4000-8000-000000000000")
            _confirm(db, owner, "I used Go to increase throughput by 90%.")
        unknown = _confirm(db, owner, "I used Go to build a rollback checker.", scope="rollback checker")
        learning = _confirm(db, owner, "I am learning Terraform.", category="skill")
        _confirm(db, owner, "I used Rust to validate the private marker.", decision="mark_private")
        _confirm(db, peer, "I used Rust to validate the peer marker.")
        _confirm(db, owner, "I used Rust to validate a confidential marker.")

        preview = service.preview_career_artifacts(target.target_id, evaluation_id)
        assert (preview.target_id, preview.jd_evaluation_id, preview.jd_source) == (
            target.target_id, evaluation_id, jd_source,
        )
        first, second = preview.stories
        assert (first.evidence.evidence_id, first.evidence.revision) == (measured.evidence_id, measured.revision)
        assert first.action == "check releases"
        assert first.context == "manual review"
        assert first.implementation == "added fallback"
        assert first.ownership == "team" and first.ownership_scope == "release checker"
        assert first.qualifiers == ["during the pilot"]
        assert first.result.description == "reduced manual review time by approximately 20%"
        assert first.result.measurement_method == "sampled logs"
        assert first.metric.estimated and first.metric.value == 20
        assert second.evidence.evidence_id == unknown.evidence_id and second.result is None
        assert [(row.state, row.evidence) for row in preview.brief] == [
            ("supported", first.evidence), ("communication_gap", second.evidence),
            ("knowledge_gap", preview.learning_plan[0].evidence), ("experience_gap", None),
        ]
        assert [(step.kind, step.status) for step in preview.learning_plan] == [
            ("practice", "suggested"), ("clarify_experience", "suggested"),
        ]
        assert preview.learning_plan[0].evidence.evidence_id == learning.evidence_id
        assert preview.learning_plan[0].requirement_label == "Terraform"
        payload = preview.model_dump_json()
        for marker in ("private marker", "peer marker", "source excerpt marker", "confidential marker"):
            assert marker not in payload

        mapping, eligible = service.target_jd_context(target.target_id, evaluation_id, grounded=True)
        bullets, _ = plan_grounded_bullets(mapping, eligible, ResumePolicyProfile(
            schema_version=1, profile_id="universal", policy_version="test",
            universal_rules_version="test", market_overlay="universal", page_limit=1,
        ), resume_version_id=None)
        plan = next(bullet.plan for bullet in bullets if bullet.plan.evidence_revisions == [first.evidence])
        assert (plan.action, plan.method, plan.ownership, plan.outcome, plan.permitted_numbers, plan.qualifiers) == (
            f"{first.action}; context: {first.context}", first.method, first.ownership, first.result, [first.metric], first.qualifiers,
        )
        db.rollback()

        class Storage:
            def upload(self, user_id, file_id, content, filename):
                return f"{user_id}/{file_id}.pdf"

        profile = LinkedInPdfService(db, owner, Storage()).add(b"synthetic", ["Synthetic candidate"])
        suggestions = LinkedInReviewService(db, owner).recommendations(profile.source, target.target_id)
        copy = next(item for item in suggestions if item.evidence_revisions == [second.evidence])
        assert copy.text == f"I used {second.method} to {second.action}."
        db.rollback()

        list_eligible = EvidenceService.list_eligible
        monkeypatch.setattr(EvidenceService, "list_eligible", lambda self, **kw: list_eligible(self, **kw)[::-1])
        assert service.preview_career_artifacts(target.target_id, evaluation_id) == preview
        with pytest.raises(ResourceNotFoundError):
            CareerApplicationService(db, peer).preview_career_artifacts(target.target_id, evaluation_id)
        db.rollback()

        action_scope = f"action:{unknown.evidence_id}:{unknown.revision}"
        context_fact = _confirm(db, owner, "Manual rollbacks were hard to verify.", category="problem",
                                scope=action_scope)
        constraint = _confirm(db, owner, "Releases had to remain reversible.", category="requirement",
                              scope=action_scope)
        outcome = _confirm(db, owner, "reduced recovery time by approximately 15%", category="outcome",
                           ownership="team", scope=action_scope,
                           measurement={"method": "sampled logs", "scope": "pilot releases", "estimated": True})

        def request_session():
            with Session(engine) as session:
                yield session

        monkeypatch.setitem(app.dependency_overrides, get_db, request_session)
        monkeypatch.setattr(auth, "decode_supabase_jwt", lambda token: {"sub": {"owner": owner, "peer": peer}[token]})
        headers = {"Authorization": "Bearer owner"}
        peer_headers = {"Authorization": "Bearer peer"}
        path = f"/api/v1/career/targets/{target.target_id}/preparation/{evaluation_id}"
        request = {"request_id": str(uuid4()), "previous_version": None}
        client = TestClient(app)
        assert client.get(path, headers=peer_headers).status_code == 404
        assert client.post(path, json=request).status_code == 401

        def generate():
            return client.post(path, headers=headers, json=request)

        with ThreadPoolExecutor(max_workers=2) as pool:
            requests = [pool.submit(generate) for _ in range(2)]
            results = [item.result(timeout=12) for item in requests]
        assert [response.status_code for response in results] == [200, 200]
        assert all(response.headers["cache-control"] == "no-store" for response in results)
        saved = results[0].json()
        assert saved == results[1].json()
        assert saved["version"] == 1 and saved["reviewed_at"] is None
        assert saved["stories"][0]["evidence"] == first.evidence.model_dump()
        go_story = saved["stories"][1]
        assert go_story["context"] == "Manual rollbacks were hard to verify."
        assert go_story["context_evidence"]["evidence_id"] == context_fact.evidence_id
        assert go_story["constraint_evidence"]["evidence_id"] == constraint.evidence_id
        assert go_story["result"]["description"] == "reduced recovery time by approximately 15%"
        assert go_story["result_ownership"] == "team"
        assert go_story["result_evidence"]["evidence_id"] == outcome.evidence_id
        assert go_story["metric"]["evidence"] == go_story["result_evidence"]
        assert client.get(path + "/1", headers=headers).json() == saved
        assert client.get(path + "/1", headers=peer_headers).status_code == 404
        assert client.post(path + "/1/review", headers=peer_headers).status_code == 404
        with ThreadPoolExecutor(max_workers=2) as pool:
            reviews = [pool.submit(client.post, path + "/1/review", headers=headers) for _ in range(2)]
            reviewed, repeat = (job.result(timeout=12) for job in reviews)
        assert reviewed.status_code == repeat.status_code == 200 and reviewed.json()["reviewed_at"]
        assert reviewed.json() == repeat.json()
        assert client.post(path, headers=headers, json={**request, "request_id": str(uuid4())}).status_code == 409
        with Session(engine) as reader:
            ciphertext = reader.scalar(text("SELECT ciphertext FROM career_preparation_versions"))
            assert "manual review time" not in ciphertext
            with pytest.raises(DBAPIError, match="history is immutable"):
                reader.execute(text("UPDATE career_preparation_versions SET ciphertext = 'synthetic'"))

        with engine.begin() as writer:
            writer.execute(update(JDEvaluation).where(JDEvaluation.id == evaluation_id)
                           .values(jd_text="Different text for the same evaluation"))
        assert client.get(path + "/1", headers=headers).status_code == 409
        assert client.post(path, headers=headers, json=request).status_code == 409
        assert client.post(path + "/1/review", headers=headers).status_code == 409
        with engine.begin() as writer:
            writer.execute(update(JDEvaluation).where(JDEvaluation.id == evaluation_id).values(jd_text=jd_text))
        with pytest.raises(DBAPIError, match="Preserve saved career preparation"):
            command.downgrade(config, "2026_11_26_resume_review")

        load_context = service.target_jd_context

        def revoke_after_mapping(*args, **kwargs):
            context = load_context(*args, **kwargs)
            with Session(engine) as writer:
                EvidenceService(writer, owner).decide(measured.evidence_id, EvidenceDecisionInput(
                    revision=measured.revision, action="mark_private",
                ))
            return context

        with monkeypatch.context() as concurrent:
            concurrent.setattr(service, "target_jd_context", revoke_after_mapping)
            with pytest.raises(ResourceConflictError, match="Evidence changed"):
                service.preview_career_artifacts(target.target_id, evaluation_id)
        db.rollback()
        refreshed = service.preview_career_artifacts(target.target_id, evaluation_id)
        assert [story.evidence for story in refreshed.stories] == [second.evidence]
        assert "manual review time" not in refreshed.model_dump_json()
        db.rollback()
        historical = client.get(path + "/1", headers=headers).json()
        assert historical["omitted_entries"] == 2
        assert [story["evidence"] for story in historical["stories"]] == [second.evidence.model_dump()]
        assert "manual review time" not in str(historical)
        assert client.post(path + "/1/review", headers=headers).status_code == 409
        service.delete_source(outcome.sources[0].source_id)
        partial = client.get(path + "/1", headers=headers).json()
        assert partial["omitted_entries"] == 3
        assert partial["stories"][0]["context_evidence"]["evidence_id"] == context_fact.evidence_id
        assert partial["stories"][0]["result"] is None and partial["stories"][0]["metric"] is None
        assert client.post(path, headers=headers, json=request).json() == partial
        with ThreadPoolExecutor(max_workers=2) as pool:
            appends = [pool.submit(client.post, path, headers=headers, json={
                "request_id": str(uuid4()), "previous_version": 1,
            }) for _ in range(2)]
            next_versions = [job.result(timeout=12) for job in appends]
        assert sorted(response.status_code for response in next_versions) == [200, 409]
        assert next(result.json()["version"] for result in next_versions if result.status_code == 200) == 2
        assert [row["version"] for row in client.get(path, headers=headers).json()] == [2, 1]
        ledger = EvidenceService(db, owner)
        revised = ledger.decide(unknown.evidence_id, EvidenceDecisionInput(
            revision=unknown.revision, action="edit", claim="I used Go to document rollback checks.",
        ))
        reconfirmed = ledger.decide(unknown.evidence_id, EvidenceDecisionInput(
            revision=revised.revision, action="confirm",
        ))
        assert client.get(path + "/2", headers=headers).json()["stories"] == []
        regenerated = client.post(path, headers=headers, json={
            "request_id": str(uuid4()), "previous_version": 2,
        }).json()
        [new_story] = regenerated["stories"]
        assert regenerated["version"] == 3 and new_story["evidence"]["revision"] == reconfirmed.revision
        assert new_story["context"] is None and new_story["constraint"] is None
        service.delete_source(unknown.sources[0].source_id)
        assert service.preview_career_artifacts(target.target_id, evaluation_id).stories == []
        db.rollback()
        assert client.get(path + "/3", headers=headers).json()["stories"] == []
        service.delete_source(learning.sources[0].source_id)
        expiring = _confirm(db, owner, "I used Go to check an expiring release.",
                            expires_at=datetime.now(timezone.utc) + timedelta(seconds=1.5))
        lock_target = service._target
        def pause_on_locked_target(*args, **kwargs):
            row = lock_target(*args, **kwargs)
            if kwargs.get("lock"):
                assert ledger.eligible(expiring) is not None
                db.execute(text("SELECT pg_sleep(1.6)"))
            return row

        with monkeypatch.context() as expiry:
            expiry.setattr(service, "_target", pause_on_locked_target)
            with pytest.raises(ResourceConflictError, match="Evidence changed"):
                service.preview_career_artifacts(target.target_id, evaluation_id)
        db.rollback()
        gap_only = client.post(path, headers=headers, json={
            "request_id": str(uuid4()), "previous_version": 3,
        }).json()
        assert gap_only["version"] == 4 and gap_only["stories"] == []
        assert all(step["evidence"] is None for step in gap_only["learning_plan"])
        assert gap_only["learning_plan"]
        service.delete_source(jd_source.source_id)
        assert client.get(path + "/1", headers=headers).status_code == 409


def _confirm(db, owner, claim, *, category="action", ownership="individual", decision="confirm",
             measurement=None, expires_at=None, **kwargs):
    career = CareerApplicationService(db, owner)
    source = career.add_source(CareerSourceCreate(
        kind="candidate_introduction", content="source excerpt marker", retention_expires_at=expires_at,
    )).source
    ledger = EvidenceService(db, owner)
    sources = [{**source.model_dump(), "relationship": "supports", "locator": "fixture",
                "excerpt": "source excerpt marker", "extraction": "candidate"}]
    proposed = ledger.propose(EvidenceProposal(
        claim=claim, category=category, ownership=ownership, sources=sources, **kwargs,
    ))
    if measurement is not None:
        proposed = ledger.decide(proposed.evidence_id, EvidenceDecisionInput(
            revision=proposed.revision, action="edit", measurement=measurement,
        ))
    return ledger.decide(proposed.evidence_id, EvidenceDecisionInput(revision=proposed.revision, action=decision))


def test_preparation_migration_revokes_default_api_grants_and_reopens_empty_schema(migrated_database):
    engine, config = migrated_database
    base = "2026_11_26_resume_review"
    command.upgrade(config, base)
    with engine.begin() as db:
        db.exec_driver_sql("ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO PUBLIC, authenticated")
    command.upgrade(config, "head")
    with engine.begin() as db:
        assert db.scalar(text("""
            SELECT relrowsecurity FROM pg_class WHERE oid = 'public.career_preparation_versions'::regclass
        """))
        assert not db.scalar(text("""
            SELECT has_table_privilege('authenticated', 'public.career_preparation_versions', 'SELECT, INSERT, UPDATE')
        """))
    command.downgrade(config, base)
    with engine.begin() as db:
        assert db.scalar(text("SELECT to_regclass('public.career_preparation_versions')")) is None
        assert db.scalar(text("SELECT to_regclass('public.career_generated_artifacts')")) is not None
    command.upgrade(config, "head")
