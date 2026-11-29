"""Historical application context is private and resolves only exact live artifacts."""

from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from uuid import uuid4

import pytest
from alembic import command
from cryptography.fernet import Fernet
from fastapi.testclient import TestClient
from pydantic import SecretStr
from sqlalchemy import delete, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import Session

from app.application.career_service import CareerApplicationService
from app.application.career_encryption import career_cipher
from app.application.application_submissions import ApplicationSubmissionService
from app.application.evidence_service import EvidenceService
from app.application.lineage_service import LineageService
from app.core import auth
from app.core.config import settings
from app.db.session import get_db
from app.main import app
from app.models.career_lineage import CareerPreparationRow
from app.models.jd_evaluation import JDEvaluation
from app.models.job import JobApplication, JobListing
from app.models.resume_document import ResumeDocument, ResumeVersion
from app.models.user import User
from app.repositories.jd_repository import jd_extraction_digest
from app.schemas.career.artifacts import CareerArtifactPreview
from app.schemas.career.evidence import EvidenceDecisionInput, EvidenceProposal
from app.schemas.career.lineage import ArtifactInput
from app.schemas.career.persistence import CareerSourceCreate, CareerTargetInput
from app.schemas.resume_v2 import ResumeDocumentJSON

pytestmark = pytest.mark.postgres
PRIOR = "2026_11_29_career_source_import"


def seed(db, owner):
    document, version, evaluation = (str(uuid4()) for _ in range(3))
    jd_text = "Synthetic role for release engineering"
    resume = ResumeDocumentJSON(contact={"name": "Synthetic Candidate"}, raw_text="Reviewed exact résumé")
    job = JobListing(title="Release engineer", company="Original company", applied=True)
    db.add_all([
        job, ResumeDocument(id=document, user_id=owner, original_filename="resume.pdf", file_path="synthetic",
                            file_type="pdf", parsed_json=resume.model_dump(), raw_text=resume.raw_text),
    ])
    db.flush()
    application = JobApplication(job_id=job.id, user_id=owner, application_status="applied")
    db.add_all([application, JDEvaluation(id=evaluation, user_id=owner, resume_document_id=document,
                                         jd_text=jd_text, extracted_requirements={}, diff_plan={}, match_score=0)])
    db.commit()
    career = CareerApplicationService(db, owner)
    jd = career.add_source(CareerSourceCreate(kind="job_description", content=jd_text)).source
    target = career.create_target(CareerTargetInput(
        role_family="Release engineer", seniority="Senior", job_description=jd,
    ))
    note = career.add_source(CareerSourceCreate(kind="candidate_introduction", content="Reviewed safe rollouts")).source
    evidence = EvidenceService(db, owner)
    draft = evidence.propose(EvidenceProposal(
        claim="Reviewed safe rollouts", category="action", ownership="individual",
        sources=[{**note.model_dump(), "locator":"line-1", "relationship":"supports",
                  "excerpt":"Reviewed safe rollouts", "extraction":"candidate"}],
    ))
    item = evidence.decide(draft.evidence_id, EvidenceDecisionInput(revision=1, action="confirm"))
    lineage = LineageService(db, owner)
    lineage.stage_artifact(ArtifactInput(
        schema_version=1, kind="resume", target_id=target.target_id,
        generator={"schema_version":1,"application_commit":"test","generator_version":"test","policy_version":"test"},
        claims=[{"claim_id":"release", "evidence_revisions":[{"evidence_id":item.evidence_id,"revision":item.revision}]}],
    ), artifact_id=version)
    db.add(ResumeVersion(id=version, resume_document_id=document, jd_evaluation_id=evaluation,
                         change_set={"grounded": {"jd_source": jd.model_dump()}}, parsed_json=resume.model_dump(),
                         target_role_title="Exact release role", seniority="Senior", source_jd_text=jd_text))
    db.commit()
    return application.id, job.id, document, version, evaluation, target.target_id, jd, item.evidence_id


@pytest.fixture
def submissions(migrated_database, monkeypatch):
    engine, config = migrated_database
    command.upgrade(config, PRIOR)
    with engine.begin() as conn:
        conn.exec_driver_sql("ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT,INSERT,UPDATE,DELETE ON TABLES TO PUBLIC, authenticated")
    command.upgrade(config, "head")
    owners = [str(uuid4()), str(uuid4())]
    monkeypatch.setattr(settings, "PRISM_PRO_PUBLIC_PREVIEW_ONLY", False)
    monkeypatch.setattr(settings, "CAREER_TRANSCRIPT_KEY", SecretStr(Fernet.generate_key().decode()))
    with Session(engine) as db:
        db.add_all(User(user_id=owner) for owner in owners)
        db.commit()
        records = [seed(db, owner) for owner in owners]

    def sessions():
        with Session(engine) as db:
            yield db

    monkeypatch.setitem(app.dependency_overrides, get_db, sessions)
    monkeypatch.setattr(auth, "decode_supabase_jwt", lambda token: {"sub": owners[int(token[-1])], "role":"authenticated"})
    with TestClient(app) as client:
        yield engine, config, client, owners, records


def url(record):
    return f"/api/v1/jobs/applications/{record[0]}/submission"


A = {"Authorization":"Bearer synthetic-0"}
B = {"Authorization":"Bearer synthetic-1"}


def test_owned_application_and_resume_and_exact_history(submissions):
    engine, _, client, owners, (a, b) = submissions
    assert client.get(url(a)).status_code == 401
    assert client.get(url(a), headers=A).json() is None
    assert client.get(url(a), headers=B).status_code == 404
    assert client.put(url(a), headers=B, json={"resume_version_id":b[3]}).status_code == 404
    assert client.put(url(a), headers=A, json={"resume_version_id":b[3]}).status_code == 404
    request = {"resume_version_id":a[3]}
    saved = client.put(url(a), headers=A, json=request)
    assert saved.status_code == 200, saved.text
    assert "no-store" in saved.headers["cache-control"]
    record = saved.json()
    assert record["resume_version_id"] == a[3]
    assert record["target_id"] == a[5]
    assert record["job_description"] == a[6].model_dump()
    assert record["evidence_revisions"] == [{"evidence_id":a[7],"revision":2}]
    assert record["company"] == "Original company"
    assert record["resume"]["raw_text"] == "Reviewed exact résumé"
    assert client.put(url(b), headers=B, json={"resume_version_id":b[3]}).status_code == 200

    with Session(engine) as db:
        db.get(JobListing, a[1]).company = "Renamed company"
        db.commit()
        career = CareerApplicationService(db, owners[0])
        revised = career.add_source(CareerSourceCreate(kind="job_description", content="Different JD")).source
        career.update_target(a[5], CareerTargetInput(role_family="Different role", seniority="Senior", job_description=revised))
    assert client.get(url(a), headers=A).json() == record
    assert client.put(url(a), headers=A, json=request).json() == record
    assert client.put(url(a), headers=A, json={"resume_version_id":"another-version"}).status_code == 409
    assert client.get(url(a), headers=B).status_code == 404

    with Session(engine) as db:
        EvidenceService(db, owners[0]).decide(a[7], EvidenceDecisionInput(revision=2, action="mark_private"))
    revoked = client.get(url(a), headers=A).json()
    assert revoked["availability"] == "unavailable"
    assert revoked["evidence_revisions"] == [] and revoked["resume"] is None
    assert revoked["resume_version_id"] == a[3]
    assert client.get(url(b), headers=B).json()["availability"] == "available"


def test_same_job_applications_have_distinct_submission_links(submissions):
    engine, _, client, owners, (a, _) = submissions
    with Session(engine) as db:
        duplicate = JobApplication(job_id=a[1], user_id=owners[0], application_status="applied")
        db.add(duplicate)
        db.commit()
        duplicate_id = duplicate.id
    recent = client.get("/api/v1/jobs/recent-applications", headers=A).json()
    assert {item["application_id"] for item in recent if item["id"] == a[1]} == {a[0], duplicate_id}
    distinct_url = url((duplicate_id,))
    assert client.put(distinct_url, headers=A, json={"resume_version_id":a[3]}).json()["application_id"] == duplicate_id
    assert client.get(url(a), headers=A).json() is None


def test_application_submission_is_private_immutable_and_follows_deletion(submissions):
    engine, config, client, _, (a, _) = submissions
    command.downgrade(config, PRIOR)
    command.upgrade(config, "head")
    request = {"resume_version_id":a[3]}
    with ThreadPoolExecutor(max_workers=2) as pool:
        responses = list(pool.map(lambda _: client.put(url(a), headers=A, json=request), range(2)))
    assert all(response.status_code == 200 for response in responses), [r.text for r in responses]
    assert responses[0].json() == responses[1].json()
    with engine.begin() as conn:
        assert conn.scalar(text("SELECT relrowsecurity FROM pg_class WHERE oid='public.application_submissions'::regclass"))
        assert not conn.scalar(text("SELECT has_table_privilege('authenticated','public.application_submissions','SELECT,INSERT,UPDATE,DELETE')"))
        encrypted = conn.scalar(text("SELECT ciphertext FROM public.application_submissions"))
        assert "Original company" not in encrypted
    with pytest.raises(DBAPIError, match="immutable"), engine.begin() as conn:
        conn.execute(text("UPDATE public.application_submissions SET ciphertext='other'"))
    with pytest.raises(DBAPIError, match="Preserve saved application submissions"):
        command.downgrade(config, PRIOR)
    with Session(engine) as db, db.begin():
        db.execute(delete(ResumeVersion).where(ResumeVersion.id == a[3]))
    assert client.get(url(a), headers=A).json()["availability"] == "unavailable"
    with Session(engine) as db, db.begin():
        db.execute(delete(JobApplication).where(JobApplication.id == a[0]))
    assert client.get(url(a), headers=A).status_code == 404
    with engine.connect() as conn:
        assert conn.scalar(text("SELECT count(*) FROM public.application_submissions")) == 0
    command.downgrade(config, PRIOR)


def test_application_retrieves_only_its_pinned_preparation_version(submissions, monkeypatch):
    engine, _, client, owners, (a, b) = submissions
    with Session(engine) as db:
        source = CareerApplicationService(db, owners[0]).add_source(CareerSourceCreate(
            kind="candidate_introduction", content="Led a synthetic interview example",
        )).source
        evidence = EvidenceService(db, owners[0])
        draft = evidence.propose(EvidenceProposal(
            claim="Led a synthetic interview example", category="action", ownership="individual",
            sources=[{**source.model_dump(), "locator":"line-1", "relationship":"supports",
                      "excerpt":"Led a synthetic interview example", "extraction":"candidate"}],
        ))
        prep_only = evidence.decide(draft.evidence_id, EvidenceDecisionInput(revision=1, action="confirm"))
    with Session(engine) as db, db.begin():
        for owner, record, versions in ((owners[0], a, (1, 2)), (owners[1], b, (3,))):
            evaluation = db.get(JDEvaluation, record[4])
            snapshot = CareerArtifactPreview(
                schema_version=1, target_id=record[5], jd_evaluation_id=evaluation.id,
                resume_document_id=record[2], jd_source=record[6],
                jd_text_sha256=sha256(evaluation.jd_text.encode()).hexdigest(),
                jd_extraction_sha256=jd_extraction_digest(evaluation.extracted_requirements),
                stories=[{
                    "evidence":{"evidence_id":prep_only.evidence_id,"revision":prep_only.revision},
                    "requirements":[], "action":"lead a synthetic example", "method":"review",
                    "implementation":None, "ownership":"individual", "ownership_scope":None,
                    "qualifiers":[], "result":None, "metric":None,
                }] if owner == owners[0] else [], brief=[], learning_plan=[],
            )
            for version in versions:
                db.add(CareerPreparationRow(
                    user_id=owner, target_id=record[5], evaluation_id=evaluation.id, version=version,
                    request_id=uuid4(), ciphertext=career_cipher(scope="Career preparation").encrypt(
                        snapshot.model_dump_json().encode(),
                    ).decode(),
                ))
    assert client.put(url(a), headers=A, json={
        "resume_version_id":a[3], "preparation_version":3,
    }).status_code == 409
    assert client.get(url(a), headers=A).json() is None
    prepare = ApplicationSubmissionService._preparation
    attempted_revocation = False

    def revoke_during_link(self, snapshot, **kwargs):
        nonlocal attempted_revocation
        result = prepare(self, snapshot, **kwargs)
        if not attempted_revocation:
            attempted_revocation = True
            with Session(engine) as other:
                other.execute(text("SET LOCAL lock_timeout = '200ms'"))
                with pytest.raises(DBAPIError) as blocked:
                    EvidenceService(other, owners[0]).decide(prep_only.evidence_id, EvidenceDecisionInput(
                        revision=prep_only.revision, action="mark_private",
                    ))
                assert blocked.value.orig.pgcode == "55P03"
        return result

    monkeypatch.setattr(ApplicationSubmissionService, "_preparation", revoke_during_link)
    saved = client.put(url(a), headers=A, json={"resume_version_id":a[3], "preparation_version":1})
    assert saved.status_code == 200
    assert saved.json()["preparation"]["version"] == 1
    with Session(engine) as db, db.begin():
        db.execute(delete(CareerPreparationRow).where(CareerPreparationRow.user_id == owners[0],
                                                      CareerPreparationRow.version == 1))
    saved = client.get(url(a), headers=A).json()
    assert saved["preparation_version"] == 1
    assert saved["preparation"] is None
    assert saved["availability"] == "available"
