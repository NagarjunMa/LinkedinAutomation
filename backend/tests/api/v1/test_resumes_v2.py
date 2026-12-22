"""Tests for resumes_v2 API endpoints (Tasks 14-17)."""
import os
os.environ.setdefault("OPENAI_API_KEY", "test")

import json
import uuid
import pytest
import respx
import httpx
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch
from fastapi.testclient import TestClient

FIXTURE = Path(__file__).parent.parent.parent / "fixtures/resumes/simple.pdf"
OPENAI_URL = "https://api.openai.com/v1/chat/completions"


def _configure_storage(storage: MagicMock) -> None:
    def path_for(user_id, file_id, filename):
        extension = filename.rsplit(".", 1)[-1].lower()
        return f"{user_id}/{file_id}.{extension}"

    storage.path_for.side_effect = path_for
    storage.upload.side_effect = lambda user_id, file_id, content, filename: path_for(
        user_id, file_id, filename
    )


# ---------------------------------------------------------------------------
# Task 14: POST /api/v1/resumes/upload  (Phase 4: uses Supabase Storage)
# ---------------------------------------------------------------------------

@patch("app.application.resume_service.get_storage")
def test_upload_resume_creates_document(mock_get_storage, client: TestClient, auth_headers):
    storage = MagicMock()
    _configure_storage(storage)
    mock_get_storage.return_value = storage
    with FIXTURE.open("rb") as f:
        resp = client.post(
            "/api/v1/resumes/upload",
            files={"file": ("simple.pdf", f, "application/pdf")},
            headers=auth_headers,
        )
    assert resp.status_code == 201, resp.text
    data = resp.json()
    assert "resume_document_id" in data
    assert data["contact"]["name"]
    storage.upload.assert_called_once()


def test_upload_resume_rejects_unsupported_type(client: TestClient, auth_headers):
    resp = client.post(
        "/api/v1/resumes/upload",
        files={"file": ("resume.txt", b"some text", "text/plain")},
        headers=auth_headers,
    )
    assert resp.status_code == 400


@patch("app.application.resume_service.get_storage")
def test_upload_resume_rejects_mismatched_media_type_before_storage(
    mock_get_storage, client: TestClient, auth_headers
):
    storage = MagicMock()
    mock_get_storage.return_value = storage

    response = client.post(
        "/api/v1/resumes/upload",
        files={"file": ("resume.pdf", b"%PDF-1.4", "application/octet-stream")},
        headers=auth_headers,
    )

    assert response.status_code == 400
    storage.upload.assert_not_called()


@patch("app.application.resume_service.get_storage")
def test_upload_resume_rejects_invalid_signature_before_storage(
    mock_get_storage, client: TestClient, auth_headers
):
    storage = MagicMock()
    mock_get_storage.return_value = storage

    response = client.post(
        "/api/v1/resumes/upload",
        files={"file": ("resume.pdf", b"not a pdf", "application/pdf")},
        headers=auth_headers,
    )

    assert response.status_code == 400
    storage.upload.assert_not_called()


@patch("app.application.resume_service.get_storage")
def test_list_and_get_resume_documents_for_profile_page(mock_get_storage, client: TestClient, auth_headers):
    storage = MagicMock()
    _configure_storage(storage)
    mock_get_storage.return_value = storage

    with FIXTURE.open("rb") as f:
        upload = client.post(
            "/api/v1/resumes/upload",
            files={"file": ("simple.pdf", f, "application/pdf")},
            headers=auth_headers,
        )
    assert upload.status_code == 201, upload.text
    doc_id = upload.json()["resume_document_id"]

    list_response = client.get("/api/v1/resumes/list", headers=auth_headers)

    assert list_response.status_code == 200, list_response.text
    list_data = list_response.json()
    assert list_data["total_count"] == 1
    assert list_data["resumes"][0]["id"] == doc_id
    assert list_data["resumes"][0]["resume_document_id"] == doc_id
    assert list_data["resumes"][0]["original_filename"] == "simple.pdf"
    assert list_data["resumes"][0]["evaluation_status"] == "pending"

    detail_response = client.get(f"/api/v1/resumes/{doc_id}", headers=auth_headers)

    assert detail_response.status_code == 200, detail_response.text
    detail_data = detail_response.json()
    assert detail_data["resume"]["id"] == doc_id
    assert detail_data["evaluation"] is None


@patch("app.application.resume_service.get_storage")
def test_delete_resume_document_removes_v2_rows(mock_get_storage, client: TestClient, auth_headers):
    storage = MagicMock()
    _configure_storage(storage)
    mock_get_storage.return_value = storage

    with FIXTURE.open("rb") as f:
        upload = client.post(
            "/api/v1/resumes/upload",
            files={"file": ("simple.pdf", f, "application/pdf")},
            headers=auth_headers,
        )
    assert upload.status_code == 201, upload.text
    doc_id = upload.json()["resume_document_id"]

    delete_response = client.delete(f"/api/v1/resumes/{doc_id}", headers=auth_headers)

    assert delete_response.status_code == 204, delete_response.text
    storage.delete.assert_called_once()
    assert storage.delete.call_args.args[0].startswith("test-user-1/")
    assert storage.delete.call_args.args[0].endswith(".pdf")
    list_response = client.get("/api/v1/resumes/list", headers=auth_headers)
    assert list_response.status_code == 200
    assert list_response.json()["total_count"] == 0


@patch("app.application.resume_service.get_storage")
def test_delete_resume_document_removes_dependent_rows(
    mock_get_storage, client: TestClient, auth_headers, db_session, test_user_id
):
    from app.models.jd_evaluation import JDEvaluation
    from app.models.resume_document import ResumeVersion
    from app.models.resume_evaluation_v2 import ResumeEvaluationV2
    from app.models.resume_export import ResumeExport

    storage = MagicMock()
    _configure_storage(storage)
    mock_get_storage.return_value = storage

    with FIXTURE.open("rb") as f:
        upload = client.post(
            "/api/v1/resumes/upload",
            files={"file": ("simple.pdf", f, "application/pdf")},
            headers=auth_headers,
        )
    assert upload.status_code == 201, upload.text
    doc_id = upload.json()["resume_document_id"]
    parsed_json = upload.json()
    parsed_json.pop("resume_document_id")

    jd_id = str(uuid.uuid4())
    version_id = str(uuid.uuid4())
    export_id = str(uuid.uuid4())
    evaluation_id = str(uuid.uuid4())
    db_session.add(
        ResumeEvaluationV2(
            id=evaluation_id,
            resume_document_id=doc_id,
            user_id=test_user_id,
            overall_score=92,
            bullet_flags=[],
            format_issues=[],
            summary_critique=None,
            ats_parseability=96,
            ats_raw_text="Resume text",
            model_version="test",
        )
    )
    db_session.add(
        JDEvaluation(
            id=jd_id,
            user_id=test_user_id,
            resume_document_id=doc_id,
            jd_text="Backend engineer role",
            extracted_requirements={
                "must_have": [],
                "good_to_have": [],
                "soft_skills": [],
                "seniority": "senior",
                "primary_role_category": "SWE",
                "country_hint": "US",
                "red_flags": [],
            },
            diff_plan={
                "match_score": 88,
                "must_have_coverage_found": [],
                "must_have_coverage_missing": [],
                "good_to_have_coverage_found": [],
                "good_to_have_coverage_missing": [],
                "bullets": [],
                "skills_reorder": None,
                "summary_rewrite": None,
                "suggested_additions": [],
            },
            match_score=88,
        )
    )
    db_session.add(
        ResumeVersion(
            id=version_id,
            resume_document_id=doc_id,
            change_set=[],
            parsed_json=parsed_json,
            jd_evaluation_id=jd_id,
            template_id="us-swe",
            company_name="Acme",
        )
    )
    db_session.add(
        ResumeExport(
            id=export_id,
            user_id=test_user_id,
            resume_document_id=doc_id,
            resume_version_id=version_id,
            country="US",
            role_template="swe",
            storage_path=None,
            status="succeeded",
            file_size_bytes=1234,
        )
    )
    db_session.commit()

    delete_response = client.delete(f"/api/v1/resumes/{doc_id}", headers=auth_headers)

    assert delete_response.status_code == 204, delete_response.text
    assert db_session.get(ResumeEvaluationV2, evaluation_id) is None
    assert db_session.get(ResumeExport, export_id) is None
    assert db_session.get(ResumeVersion, version_id) is None
    assert db_session.get(JDEvaluation, jd_id) is None


# ---------------------------------------------------------------------------
# Helpers for OpenAI mocking
# ---------------------------------------------------------------------------

def mock_openai_eval():
    """Register a respx route returning a canned evaluation payload."""
    mock_payload = {
        "id": "x",
        "object": "chat.completion",
        "created": 0,
        "model": "gpt-4o-2024-08-06",
        "choices": [{
            "index": 0,
            "finish_reason": "stop",
            "message": {
                "role": "assistant",
                "content": json.dumps({
                    "overall_score": 60,
                    "readiness_label": "minor_edits",
                    "score_breakdown": {
                        "content_quality": 70,
                        "role_fit": 65,
                        "evidence_strength": 55,
                        "recruiter_readability": 68,
                    },
                    "score_explanation": [
                        {
                            "category": "evidence_strength",
                            "score": 55,
                            "reason": "Most bullets lack measurable outcomes.",
                            "evidence": ["Built API", "Improved performance 30%"],
                            "before_applying_action": "Add verified scope or outcome to weak bullets.",
                        }
                    ],
                    "top_actions_before_applying": ["Add verified scope or outcome to weak bullets."],
                    "parser_confidence": "high",
                    "bullet_flags": [
                        {
                            "bullet_id": "b1",
                            "severity": "critical",
                            "reason": "no quantification, vague verb",
                            "category": "quantification",
                        }
                    ],
                    "format_issues": [],
                    "summary_critique": None,
                    "skill_gaps": [],
                }),
            },
        }],
        "usage": {"prompt_tokens": 100, "completion_tokens": 50, "total_tokens": 150},
    }
    respx.route(url=OPENAI_URL).mock(
        return_value=httpx.Response(200, json=mock_payload)
    )


def mock_openai_rewrite():
    """Register a respx route returning a canned RewriteResult payload."""
    mock_payload = {
        "id": "x",
        "object": "chat.completion",
        "created": 0,
        "model": "gpt-4o-2024-08-06",
        "choices": [{
            "index": 0,
            "finish_reason": "stop",
            "message": {
                "role": "assistant",
                "content": json.dumps({
                    "rewritten": "Engineered an event-driven pipeline serving [N events/day], reducing latency by [X%]",
                    "placeholders": [
                        {"token": "[N events/day]", "what": "daily event volume"},
                        {"token": "[X%]", "what": "latency reduction"},
                    ],
                    "applied_changes": ["XYZ structure", "stronger verb 'Engineered'"],
                }),
            },
        }],
        "usage": {"prompt_tokens": 100, "completion_tokens": 50, "total_tokens": 150},
    }
    respx.route(url=OPENAI_URL).mock(
        return_value=httpx.Response(200, json=mock_payload)
    )


# ---------------------------------------------------------------------------
# Task 15: POST /api/v1/resumes/{id}/evaluate
# ---------------------------------------------------------------------------

@respx.mock
def test_evaluate_resume_returns_report_and_debits(
    client: TestClient, auth_headers, db_session, test_user_id
):
    # Grant credits so the debit doesn't fail with 402
    from app.services.credits.ledger import grant_monthly
    grant_monthly(db_session, test_user_id, 20)
    db_session.commit()

    # Upload first
    with FIXTURE.open("rb") as f:
        up = client.post(
            "/api/v1/resumes/upload",
            files={"file": ("simple.pdf", f, "application/pdf")},
            headers=auth_headers,
        )
    assert up.status_code == 201, up.text
    doc_id = up.json()["resume_document_id"]

    # Mock OpenAI and call evaluate
    mock_openai_eval()
    resp = client.post(
        f"/api/v1/resumes/{doc_id}/evaluate",
        json={"target_role": "SWE"},
        headers=auth_headers,
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert "overall_score" in data
    assert data["readiness_label"] == "minor_edits"
    assert data["score_breakdown"]["evidence_strength"] == 55
    assert data["top_actions_before_applying"]
    assert "ats_parseability" in data
    assert "ats_raw_text" in data


@respx.mock
def test_grounded_review_keeps_parser_failure_out_of_candidate_findings(
    client, auth_headers, db_session, test_user_id, monkeypatch,
):
    from cryptography.fernet import Fernet
    from pydantic import SecretStr

    from app.application.evidence_service import EvidenceService
    from app.core.config import settings
    from app.models.career import CareerTargetRow
    from app.repositories.career_repository import CareerRepository
    from app.schemas.career.evidence import CareerEvidenceItem
    from app.services.credits.ledger import grant_monthly
    from app.services.resume.ats_simulator import ATSResult

    monkeypatch.setattr(settings, "CAREER_TRANSCRIPT_KEY", SecretStr(Fernet.generate_key().decode()))
    grant_monthly(db_session, test_user_id, 20)
    target = CareerTargetRow(
        user_id=test_user_id, id="scheduler-target", role_family="Software Engineer",
        seniority="mid", desired_work=["Python"], exclusions=[], status="active",
    )
    monkeypatch.setattr(CareerRepository, "get_target", lambda repo, key, **_options: (
        target if (repo.user_id, key) == (test_user_id, target.id) else None
    ))
    db_session.commit()
    claim = CareerEvidenceItem(
        schema_version=1, owner_id=test_user_id, evidence_id="proof", revision=2,
        claim="I used Python to build a scheduler with my team.", category="action", ownership="team",
        lifecycle="confirmed", support="candidate_statement",
        sources=[{
            "source_id": "note", "source_version": 1, "relationship": "supports",
            "locator": "Synthetic project", "excerpt": "Synthetic source text", "extraction": "candidate",
        }],
    )
    monkeypatch.setattr(EvidenceService, "list_eligible", lambda *_args, **_kwargs: [claim])
    with FIXTURE.open("rb") as file:
        upload = client.post("/api/v1/resumes/upload", files={"file": ("simple.pdf", file)}, headers=auth_headers)
    assert upload.status_code == 201
    path = f"/api/v1/resumes/{upload.json()['resume_document_id']}/evaluate"
    mock_openai_eval()
    body = {"target_id": "scheduler-target"}
    responses = []
    for raw_text in ("Machine-readable résumé", ""):
        monkeypatch.setattr(
            "app.application.resume_service.simulate_ats_isolated",
            AsyncMock(return_value=ATSResult(parseability_score=100, raw_text=raw_text, format_issues=[])),
        )
        response = client.post(path, json=body, headers=auth_headers)
        assert response.status_code == 200, response.text
        responses.append(response.json())

    readable, unreadable = (item["grounded_review"] for item in responses)
    assert readable["mode"] == unreadable["mode"] == "evidence_grounded"
    candidate_categories = {"evidence", "communication", "defensibility", "role_clarity"}
    candidates = [row for row in readable["findings"] if row["category"] in candidate_categories]
    assert candidates
    assert candidates == [row for row in unreadable["findings"] if row["category"] in candidate_categories]
    assert {"evidence_id": "proof", "revision": 2} in candidates[0]["evidence_revisions"]
    assert all(finding["focus_label"] == "Python" for finding in candidates)
    assert any(row["category"] == "parseability" for row in unreadable["findings"])
    assert "Synthetic source text" not in response.text


@respx.mock
def test_document_only_review_cites_communication_in_the_exact_saved_version(
    client, auth_headers, db_session, test_user_id, monkeypatch,
):
    from cryptography.fernet import Fernet
    from pydantic import SecretStr

    from app.core.config import settings
    from app.services.credits.ledger import grant_monthly

    monkeypatch.setattr(settings, "CAREER_TRANSCRIPT_KEY", SecretStr(Fernet.generate_key().decode()))
    grant_monthly(db_session, test_user_id, 20)
    db_session.commit()
    with FIXTURE.open("rb") as file:
        upload = client.post("/api/v1/resumes/upload", files={"file": ("simple.pdf", file)}, headers=auth_headers)
    assert upload.status_code == 201
    document = upload.json()
    doc_id = document["resume_document_id"]
    bullet_id = document["experience"][0]["bullets"][0]["id"]
    version = client.post(f"/api/v1/resumes/{doc_id}/versions", json={
        "change_set": [{"type": "bullet_update", "bullet_id": bullet_id,
                        "new_text": "Responsible for synthetic deployment checks."}],
    }, headers=auth_headers)
    assert version.status_code == 201
    version_id = version.json()["version_id"]

    mock_openai_eval()
    response = client.post(f"/api/v1/resumes/{doc_id}/evaluate", json={
        "target_role": "Software Engineer", "grounded_review": True, "version_id": version_id,
    }, headers=auth_headers)
    assert response.status_code == 200
    review = response.json()["grounded_review"]
    assert review["mode"] == "document_only"
    assert review["target_role"] == "Software Engineer"
    assert review["resume_version_id"] == version_id
    [finding] = [row for row in review["findings"] if row["category"] == "communication"]
    assert finding["source"]["source_id"] == doc_id
    assert version_id in finding["source_locator"]
    assert finding["source_locator"].endswith("Experience entry 1 / bullet 1")
    assert "overall_score" not in review
    assert "synthetic deployment checks" not in json.dumps(review)
    saved = client.get(f"/api/v1/resumes/{doc_id}", headers=auth_headers)
    assert saved.json()["grounded_review"] == review


def test_grounded_formatting_requires_an_observed_extraction_problem():
    import fitz

    from app.application.resume_review import project_resume_review
    from app.schemas.resume_v2 import ResumeDocumentJSON
    from app.services.resume.ats_simulator import simulate_ats

    resume = ResumeDocumentJSON(contact={"name": "Synthetic"}, raw_text="")
    image = fitz.Pixmap(fitz.csRGB, 8, 8, bytes([255, 255, 255] * 64), False)
    for readable in (True, False):
        with fitz.open() as pdf:
            page = pdf.new_page()
            page.insert_image(fitz.Rect(30, 30, 45, 45), pixmap=image)
            if readable:
                page.insert_text((30, 70), "Built a synthetic checker.")
            ats = simulate_ats(pdf.tobytes(), "test.pdf")
        assert any(issue.type == "image" for issue in ats.format_issues)
        report = project_resume_review("test-doc", resume, None, ats, None, [])
        assert any(finding.category == "formatting" for finding in report.findings) is not readable


def test_docx_observation_reads_merged_cells_without_expanding_the_grid():
    from copy import deepcopy
    from io import BytesIO
    from sys import getrecursionlimit

    from docx import Document
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn

    from app.services.resume.ats_simulator import simulate_ats

    document = Document()
    document.add_paragraph("Already extracted")
    table = document.add_table(rows=1, cols=1)
    table.cell(0, 0).text = "Already extracted"
    merge = OxmlElement("w:vMerge")
    merge.set(qn("w:val"), "restart")
    table.cell(0, 0)._tc.get_or_add_tcPr().append(merge)

    empty_row = OxmlElement("w:tr")
    empty_cell = OxmlElement("w:tc")
    properties = OxmlElement("w:tcPr")
    properties.append(OxmlElement("w:vMerge"))
    empty_cell.extend([properties, OxmlElement("w:p")])
    empty_row.append(empty_cell)
    for _ in range(getrecursionlimit() + 5):
        table._tbl.append(deepcopy(empty_row))
    table.add_row().cells[0].text = "Only in the table"

    buffer = BytesIO()
    document.save(buffer)
    result = simulate_ats(buffer.getvalue(), "test.docx")
    assert result.raw_text == "Already extracted"
    assert [issue.type for issue in result.observed_format_issues] == ["table"]


def test_grounded_formatting_cites_observed_two_column_reading_order():
    import fitz

    from app.application.resume_review import project_resume_review
    from app.schemas.resume_v2 import ResumeDocumentJSON
    from app.services.resume.ats_simulator import simulate_ats

    with fitz.open() as pdf:
        page = pdf.new_page()
        for i in range(8):
            y = 72 + i * 21
            page.insert_text((40, y), f"Left column sentence {i}")
            page.insert_text((355, y), f"Right column text {i}")
        ats = simulate_ats(pdf.tobytes(), "test.pdf")
    assert "Left column sentence 0 Right column text 0" in ats.raw_text
    assert [issue.type for issue in ats.format_issues] == ["multi_column"]

    resume = ResumeDocumentJSON(contact={"name": "Synthetic"}, raw_text="")
    review = project_resume_review("test-doc", resume, None, ats, None, [])
    [finding] = [row for row in review.findings if row.category == "formatting"]
    assert finding.reason_code == "reading_order_failed"
    assert finding.source_locator == "Original upload / page 1"


# ---------------------------------------------------------------------------
# Task 16: POST /api/v1/resumes/{id}/rewrite/{bullet_id}
# ---------------------------------------------------------------------------

@respx.mock
def test_rewrite_bullet_returns_result(
    client: TestClient, auth_headers
):
    # Upload first and get a bullet_id
    with FIXTURE.open("rb") as f:
        up = client.post(
            "/api/v1/resumes/upload",
            files={"file": ("simple.pdf", f, "application/pdf")},
            headers=auth_headers,
        )
    assert up.status_code == 201, up.text
    doc_data = up.json()
    doc_id = doc_data["resume_document_id"]

    # Grab a bullet_id from the parsed resume
    bullet_id = None
    for exp in doc_data.get("experience", []):
        for b in exp.get("bullets", []):
            bullet_id = b["id"]
            break
        if bullet_id:
            break

    # If no bullets in fixture, skip gracefully with a synthetic bullet
    if not bullet_id:
        pytest.skip("Fixture has no bullets — cannot test rewrite endpoint")

    mock_openai_rewrite()
    resp = client.post(
        f"/api/v1/resumes/{doc_id}/rewrite/{bullet_id}",
        json={"target_role": "SWE", "country": "US"},
        headers=auth_headers,
    )
    assert resp.status_code == 200, resp.text
    assert "rewritten" in resp.json()


# ---------------------------------------------------------------------------
# Task 17: POST /api/v1/resumes/{id}/versions
# ---------------------------------------------------------------------------

def test_apply_changes_creates_version(client: TestClient, auth_headers):
    # Upload first and get a bullet_id
    with FIXTURE.open("rb") as f:
        up = client.post(
            "/api/v1/resumes/upload",
            files={"file": ("simple.pdf", f, "application/pdf")},
            headers=auth_headers,
        )
    assert up.status_code == 201, up.text
    doc_data = up.json()
    doc_id = doc_data["resume_document_id"]

    # Pick a bullet_id if available; otherwise use a dummy value
    bullet_id = None
    for exp in doc_data.get("experience", []):
        for b in exp.get("bullets", []):
            bullet_id = b["id"]
            break
        if bullet_id:
            break
    bullet_id = bullet_id or "b1"

    body = {
        "parent_version_id": None,
        "change_set": [
            {
                "type": "bullet_update",
                "bullet_id": bullet_id,
                "new_text": "Engineered X to achieve [Y%] improvement",
            }
        ],
    }
    resp = client.post(
        f"/api/v1/resumes/{doc_id}/versions",
        json=body,
        headers=auth_headers,
    )
    assert resp.status_code == 201, resp.text
    assert resp.json()["version_id"]


def test_evaluate_rejects_short_target_role(client: TestClient, auth_headers):
    """target_role shorter than 2 chars returns 422 before any credit debit."""
    resp = client.post(
        "/api/v1/resumes/some-doc-id/evaluate",
        json={"target_role": "X"},
        headers=auth_headers,
    )
    assert resp.status_code == 422, resp.text


def test_versions_rejects_foreign_parent_version(client: TestClient, auth_headers):
    """parent_version_id that belongs to a different resume document returns 404."""
    # Upload two separate resume documents
    with FIXTURE.open("rb") as f:
        up1 = client.post(
            "/api/v1/resumes/upload",
            files={"file": ("simple.pdf", f, "application/pdf")},
            headers=auth_headers,
        )
    assert up1.status_code == 201, up1.text
    doc_id_1 = up1.json()["resume_document_id"]

    with FIXTURE.open("rb") as f:
        up2 = client.post(
            "/api/v1/resumes/upload",
            files={"file": ("simple.pdf", f, "application/pdf")},
            headers=auth_headers,
        )
    assert up2.status_code == 201, up2.text
    doc_id_2 = up2.json()["resume_document_id"]

    # Create a version on doc_id_1
    v_resp = client.post(
        f"/api/v1/resumes/{doc_id_1}/versions",
        json={
            "parent_version_id": None,
            "change_set": [{"type": "summary_update", "new_summary": "Updated summary."}],
        },
        headers=auth_headers,
    )
    assert v_resp.status_code == 201, v_resp.text
    version_id_from_doc1 = v_resp.json()["version_id"]

    # Attempt to use version from doc_id_1 as parent for doc_id_2 — must return 404
    bad_resp = client.post(
        f"/api/v1/resumes/{doc_id_2}/versions",
        json={
            "parent_version_id": version_id_from_doc1,
            "change_set": [{"type": "summary_update", "new_summary": "Should be rejected."}],
        },
        headers=auth_headers,
    )
    assert bad_resp.status_code == 404, bad_resp.text


# ---------------------------------------------------------------------------
# Issue 6: apply_changes must update project bullets, not just experience
# ---------------------------------------------------------------------------


def test_apply_changes_updates_project_bullets():
    """apply_changes with a bullet_update for a project bullet must update that bullet."""
    from app.services.resume.changes import apply_changes
    from app.schemas.resume_v2 import (
        ResumeDocumentJSON, Contact, Bullet,
        EducationEntry, Skills, ProjectEntry, ChangeItem,
    )

    project_bullet_id = "proj-b1"
    original_text = "Built an OSS library."
    new_text = "Built an OSS library with 500+ GitHub stars."

    doc = ResumeDocumentJSON(
        contact=Contact(name="Dev", email="dev@example.com"),
        experience=[],
        education=[EducationEntry(school="State U", degree="BS CS")],
        skills=Skills(hard=["Python"]),
        projects=[
            ProjectEntry(
                name="OSS Lib",
                bullets=[Bullet(id=project_bullet_id, text=original_text, raw_text=original_text)],
            )
        ],
        raw_text=original_text,
    )

    changes = [
        ChangeItem(type="bullet_update", bullet_id=project_bullet_id, new_text=new_text)
    ]

    result = apply_changes(doc, changes)

    project_bullets = result.projects[0].bullets
    assert any(b.text == new_text for b in project_bullets), (
        f"Expected project bullet text '{new_text}'; got {[b.text for b in project_bullets]}"
    )


# GET /api/v1/resumes/{id}/document: reopen a résumé without the browser's upload cache

def test_owner_can_reload_the_parsed_resume(client: TestClient, auth_headers, uploaded_resume_doc):
    response = client.get(f"/api/v1/resumes/{uploaded_resume_doc.id}/document", headers=auth_headers)

    assert response.status_code == 200, response.text
    assert response.headers["cache-control"] == "no-store"
    body = response.json()
    assert body["resume_document_id"] == uploaded_resume_doc.id
    assert body["experience"] == uploaded_resume_doc.parsed_json["experience"]
    assert body["contact"] == uploaded_resume_doc.parsed_json["contact"]
    assert body["version_id"] is None


def test_reload_returns_the_newest_editor_version_and_skips_tailored_ones(
    client: TestClient, auth_headers, db_session, uploaded_resume_doc,
):
    from datetime import datetime, timedelta, timezone

    from app.models.jd_evaluation import JDEvaluation
    from app.models.resume_document import ResumeVersion

    def edited(text: str) -> dict:
        content = {**uploaded_resume_doc.parsed_json}
        content["summary"] = text
        return content

    start = datetime(2026, 12, 1, tzinfo=timezone.utc)
    db_session.add(JDEvaluation(
        id="jd-1", user_id=uploaded_resume_doc.user_id, resume_document_id=uploaded_resume_doc.id, jd_text="x" * 60,
        extracted_requirements={}, diff_plan={}, match_score=50,
    ))
    db_session.add_all([
        ResumeVersion(id="edit-old", resume_document_id=uploaded_resume_doc.id, change_set=[],
                      parsed_json=edited("older edit"), created_at=start),
        ResumeVersion(id="edit-new", resume_document_id=uploaded_resume_doc.id, change_set=[],
                      parsed_json=edited("newer edit"), created_at=start + timedelta(minutes=1)),
        ResumeVersion(id="tailored", resume_document_id=uploaded_resume_doc.id, change_set=[],
                      parsed_json=edited("tailored for a job"), jd_evaluation_id="jd-1",
                      created_at=start + timedelta(minutes=2)),
    ])
    db_session.commit()

    body = client.get(f"/api/v1/resumes/{uploaded_resume_doc.id}/document", headers=auth_headers).json()

    assert body["version_id"] == "edit-new"
    assert body["summary"] == "newer edit"


def test_parsed_resume_of_another_account_is_not_found(client: TestClient, auth_headers, db_session, uploaded_resume_doc):
    uploaded_resume_doc.user_id = "other-user"
    db_session.commit()

    response = client.get(f"/api/v1/resumes/{uploaded_resume_doc.id}/document", headers=auth_headers)

    assert response.status_code == 404, response.text
    assert "experience" not in response.text


def test_parsed_resume_that_does_not_exist_is_not_found(client: TestClient, auth_headers):
    assert client.get("/api/v1/resumes/missing-doc/document", headers=auth_headers).status_code == 404


def test_evaluate_rejects_market_or_posting_with_a_saved_target(client: TestClient, auth_headers):
    path = "/api/v1/resumes/some-doc-id/evaluate"
    for extra in ({"country": "IN"}, {"job_description": "x" * 60}):
        assert client.post(path, headers=auth_headers, json={"target_id": "t-1", **extra}).status_code == 422
    for body in (
        {"target_role": "Engineer", "job_description": "x" * 6001},
        {"target_role": "Engineer", "country": "FR"},
    ):
        assert client.post(path, headers=auth_headers, json=body).status_code == 422


@respx.mock
def test_evaluate_forwards_market_and_trimmed_job_description(
    client: TestClient, auth_headers, db_session, test_user_id, monkeypatch
):
    from app.services.credits.ledger import grant_monthly

    grant_monthly(db_session, test_user_id, 20)
    db_session.commit()
    with FIXTURE.open("rb") as f:
        up = client.post("/api/v1/resumes/upload", files={"file": ("simple.pdf", f, "application/pdf")}, headers=auth_headers)
    doc_id = up.json()["resume_document_id"]
    mock_openai_eval()
    seen = {}
    from app.application import resume_service
    real = resume_service.evaluate_resume

    async def spy(*args, **kwargs):
        seen.update(kwargs)
        return await real(*args, **kwargs)

    monkeypatch.setattr(resume_service, "evaluate_resume", spy)
    for jd, expected in (("  Run payment APIs  ", "Run payment APIs"), ("   ", None)):
        resp = client.post(
            f"/api/v1/resumes/{doc_id}/evaluate",
            json={"target_role": "SWE", "country": "IN", "job_description": jd},
            headers=auth_headers,
        )
        assert resp.status_code == 200, resp.text
        assert (seen["location"], seen["job_description"]) == ("India", expected)
