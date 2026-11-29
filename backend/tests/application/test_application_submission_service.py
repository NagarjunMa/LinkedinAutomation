"""Exercise the submission policy in the default suite without PostgreSQL row locks."""

from datetime import datetime, timezone
from hashlib import sha256
import json
from types import SimpleNamespace
from unittest.mock import Mock

import pytest
from cryptography.fernet import Fernet
from pydantic import SecretStr
from sqlalchemy.orm import Session

from app.application import application_submissions
from app.application.errors import ExternalServiceError, ResourceConflictError, ResourceNotFoundError
from app.core.config import settings
from app.schemas.application_submission import LinkApplicationSubmission
from app.schemas.career.common import SourceRef
from app.schemas.career.evidence import EvidenceRevisionRef
from app.schemas.resume_v2 import ResumeDocumentJSON


@pytest.fixture
def service(monkeypatch):
    db = Mock(spec=Session)
    db.get_bind.return_value.dialect.name = "postgresql"
    monkeypatch.setattr(application_submissions, "is_transactional_read_committed", lambda _: True)
    monkeypatch.setattr(settings, "CAREER_TRANSCRIPT_KEY", SecretStr(Fernet.generate_key().decode()))
    context = application_submissions.ApplicationSubmissionService(db, "owner-a")
    context.lineage = Mock()
    context.lineage.career.lock_owner_for_insert.return_value = True
    context.resumes = Mock()
    db.scalar.return_value = SimpleNamespace(
        id=5, job_listing=SimpleNamespace(company="Company at submission", title="Engineer"),
    )
    db.get.return_value = None
    db.add.side_effect = lambda row: setattr(row, "created_at", datetime.now(timezone.utc))
    source = SourceRef(source_id="jd-a", source_version=2)
    jd = "Release engineering"
    resume = ResumeDocumentJSON(contact={"name":"Synthetic Candidate"}, raw_text="Saved résumé").model_dump()
    version = SimpleNamespace(
        id="saved-v1", source_jd_text=jd, resume_document_id="doc-a", jd_evaluation_id="eval-a",
        change_set={"grounded":{"jd_source":source.model_dump()}}, parsed_json=resume,
        target_role_title="Release engineer", seniority="Senior",
    )
    context.resumes.get_owned_version.return_value = version, SimpleNamespace(id="doc-a")
    artifact = SimpleNamespace(
        status="eligible", kind="resume", target_id="target-a",
        claims=[SimpleNamespace(evidence_revisions=[EvidenceRevisionRef(evidence_id="proof", revision=4)])],
    )
    context.lineage.require_grounded_resume.return_value = artifact
    context.lineage.get_artifact.return_value = artifact
    context.lineage.career.get_source.return_value = SimpleNamespace(
        kind="job_description", content_sha256=sha256(jd.encode()).hexdigest(),
    )
    context.lineage.career.source_content.return_value = jd
    return context, version, artifact


def test_commit_replay_and_hide_changed_artifacts(service):
    context, version, artifact = service
    assert context.get(5) is None
    request = LinkApplicationSubmission(resume_version_id="saved-v1")
    saved = context.link(5, request)
    assert saved.availability == "available"
    assert saved.job_description.source_version == 2
    assert saved.evidence_revisions[0].revision == 4
    assert saved.resume and saved.resume.raw_text == "Saved résumé"
    context.db.commit.assert_called_once()
    row = context.db.add.call_args.args[0]
    assert "Company at submission" not in row.ciphertext
    context.db.get.return_value = row
    assert context.link(5, request) == saved
    context.db.get.assert_called_with(application_submissions.ApplicationSubmissionRow, ("owner-a", 5))
    with pytest.raises(ResourceConflictError, match="already has a saved submission"):
        context.link(5, LinkApplicationSubmission(resume_version_id="different"))
    artifact.status = "invalidated"
    assert context.get(5).resume is None
    assert context.get(5).evidence_revisions == []
    artifact.status = "eligible"
    version.parsed_json = json.loads(json.dumps(version.parsed_json))
    version.parsed_json["raw_text"] = "Changed résumé"
    assert context.get(5).availability == "unavailable"


def test_admission_and_damaged_references_fail_closed(service):
    context, version, _ = service
    request = LinkApplicationSubmission(resume_version_id="saved-v1")
    context.db.get_bind.return_value.dialect.name = "sqlite"
    with pytest.raises(ExternalServiceError, match="READ COMMITTED"):
        context.link(5, request)
    context.db.get_bind.return_value.dialect.name = "postgresql"
    context.lineage.career.lock_owner_for_insert.return_value = False
    with pytest.raises(ResourceNotFoundError):
        context.link(5, request)
    context.lineage.career.lock_owner_for_insert.return_value = True
    application = context.db.scalar.return_value
    context.db.scalar.return_value = None
    with pytest.raises(ResourceNotFoundError):
        context.get(5)
    context.db.scalar.return_value = application
    owned = context.resumes.get_owned_version.return_value
    context.resumes.get_owned_version.return_value = None
    with pytest.raises(ResourceNotFoundError):
        context.link(5, request)
    context.resumes.get_owned_version.return_value = owned
    version.source_jd_text = "Job description changed"
    with pytest.raises(ResourceConflictError, match="exact job description"):
        context.link(5, request)
    context.db.add.assert_not_called()
