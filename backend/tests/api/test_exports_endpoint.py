import pytest
import copy
import uuid


def test_export_404_on_unknown_resume(client, auth_headers, user_with_credits):
    resp = client.post(
        "/api/v1/exports",
        json={"resume_document_id": str(uuid.uuid4()), "country": "US", "role_template": "swe"},
        headers=auth_headers,
    )
    assert resp.status_code == 404


def test_export_happy_path_debits_one_credit(
    client, auth_headers, user_with_credits, uploaded_resume_doc,
    mock_pdf_render, mock_supabase_upload, mock_signed_url,
):
    starting = client.get("/api/v1/credits/balance", headers=auth_headers).json()["balance"]
    resp = client.post(
        "/api/v1/exports",
        json={
            "resume_document_id": uploaded_resume_doc.id,
            "country": "US",
            "role_template": "swe",
        },
        headers=auth_headers,
    )
    assert resp.status_code == 201, resp.text
    body = resp.json()
    assert body["download_url"].startswith("https://")
    assert body["country"] == "US"
    assert body["role_template"] == "swe"
    after = client.get("/api/v1/credits/balance", headers=auth_headers).json()["balance"]
    assert after == starting - 1


def test_export_refunds_credit_on_render_timeout(
    client, auth_headers, user_with_credits, uploaded_resume_doc,
    mock_pdf_render_timeout,
):
    starting = client.get("/api/v1/credits/balance", headers=auth_headers).json()["balance"]
    resp = client.post(
        "/api/v1/exports",
        json={
            "resume_document_id": uploaded_resume_doc.id,
            "country": "US",
            "role_template": "swe",
        },
        headers=auth_headers,
    )
    assert resp.status_code == 500
    after = client.get("/api/v1/credits/balance", headers=auth_headers).json()["balance"]
    assert after == starting, "credit must be refunded on hard render failure"


def test_export_refunds_credit_on_blank_pdf(
    client, auth_headers, user_with_credits, uploaded_resume_doc
):
    from unittest.mock import patch
    from app.services.pdf.renderer import BlankPdfError

    starting = client.get("/api/v1/credits/balance", headers=auth_headers).json()["balance"]
    with patch(
        "app.application.export_service.render_pdf_from_doc",
        side_effect=BlankPdfError("blank output"),
    ):
        resp = client.post(
            "/api/v1/exports",
            json={
                "resume_document_id": uploaded_resume_doc.id,
                "country": "US",
                "role_template": "swe",
            },
            headers=auth_headers,
        )
    assert resp.status_code == 500
    assert "blank" in resp.json()["detail"].lower()
    after = client.get("/api/v1/credits/balance", headers=auth_headers).json()["balance"]
    assert after == starting


def test_get_export_returns_fresh_signed_url(
    client, auth_headers, user_with_credits, uploaded_resume_doc,
    mock_pdf_render, mock_supabase_upload, mock_signed_url,
):
    created = client.post(
        "/api/v1/exports",
        json={"resume_document_id": uploaded_resume_doc.id, "country": "US", "role_template": "swe"},
        headers=auth_headers,
    )
    export_id = created.json()["export_id"]
    resp = client.get(f"/api/v1/exports/{export_id}", headers=auth_headers)
    assert resp.status_code == 200
    assert resp.json()["export_id"] == export_id
    assert resp.json()["download_url"].startswith("https://")


def test_download_export_returns_pdf_bytes(
    client, auth_headers, user_with_credits, uploaded_resume_doc,
    mock_pdf_render, export_storage,
):

    created = client.post(
        "/api/v1/exports",
        json={"resume_document_id": uploaded_resume_doc.id, "country": "US", "role_template": "swe"},
        headers=auth_headers,
    )
    assert created.status_code == 201, created.text
    export_id = created.json()["export_id"]

    export_storage.download.return_value = b"%PDF-download"
    resp = client.get(f"/api/v1/exports/{export_id}/download", headers=auth_headers)

    assert resp.status_code == 200
    assert resp.headers["content-type"] == "application/pdf"
    assert resp.headers["content-disposition"].startswith("attachment;")
    assert resp.content == b"%PDF-download"


def test_get_export_404_for_missing_id(client, auth_headers, user_with_credits):
    resp = client.get("/api/v1/exports/does-not-exist", headers=auth_headers)
    assert resp.status_code == 404


def test_export_with_custom_filename(
    client, auth_headers, user_with_credits, uploaded_resume_doc,
    mock_pdf_render, mock_supabase_upload, mock_signed_url,
):
    """Client-supplied filename is echoed back in the response."""
    resp = client.post(
        "/api/v1/exports",
        json={
            "resume_document_id": uploaded_resume_doc.id,
            "country": "US",
            "role_template": "swe",
            "filename": "my-resume.pdf",
        },
        headers=auth_headers,
    )
    assert resp.status_code == 201, resp.text
    body = resp.json()
    assert body["filename"] == "my-resume.pdf"
    assert body["download_url"].startswith("https://")


def test_export_sanitizes_filename(
    client, auth_headers, user_with_credits, uploaded_resume_doc,
    mock_pdf_render, mock_supabase_upload, mock_signed_url,
):
    """Path-traversal and control chars are stripped; .pdf suffix is enforced."""
    resp = client.post(
        "/api/v1/exports",
        json={
            "resume_document_id": uploaded_resume_doc.id,
            "country": "US",
            "role_template": "swe",
            "filename": "../../etc/passwd\x00evil",
        },
        headers=auth_headers,
    )
    assert resp.status_code == 201, resp.text
    body = resp.json()
    # Should NOT contain path separators, null bytes, or bare "passwd"
    fn = body["filename"]
    assert "/" not in fn
    assert "\\" not in fn
    assert "\x00" not in fn
    assert fn.endswith(".pdf")


def test_export_blocked_with_422_before_charging_when_placeholders_remain(
    client, auth_headers, user_with_credits, uploaded_resume_doc, db_session,
    mock_pdf_render, mock_supabase_upload, mock_signed_url,
):
    parsed = copy.deepcopy(uploaded_resume_doc.parsed_json)
    parsed["experience"][0]["bullets"][0]["text"] = "Cut costs by [X%]"
    uploaded_resume_doc.parsed_json = parsed
    db_session.commit()
    starting = client.get("/api/v1/credits/balance", headers=auth_headers).json()["balance"]

    resp = client.post(
        "/api/v1/exports",
        json={"resume_document_id": uploaded_resume_doc.id, "country": "US", "role_template": "swe"},
        headers=auth_headers,
    )

    assert resp.status_code == 422
    assert "[X%]" in resp.json()["detail"]
    after = client.get("/api/v1/credits/balance", headers=auth_headers).json()["balance"]
    assert after == starting


def test_failed_export_after_upload_leaves_no_row_and_deletes_the_file(
    client, auth_headers, user_with_credits, uploaded_resume_doc, db_session,
    mock_pdf_render, export_storage,
):
    from app.models.resume_export import ResumeExport
    from app.services.storage.exceptions import StorageDownloadError

    export_storage.signed_url.side_effect = StorageDownloadError("storage down")
    starting = client.get("/api/v1/credits/balance", headers=auth_headers).json()["balance"]
    resp = client.post(
        "/api/v1/exports",
        json={"resume_document_id": uploaded_resume_doc.id, "country": "US", "role_template": "swe"},
        headers=auth_headers,
    )

    assert resp.status_code == 503
    assert client.get("/api/v1/credits/balance", headers=auth_headers).json()["balance"] == starting
    assert db_session.query(ResumeExport).filter_by(status="succeeded").count() == 0
    export_storage.delete.assert_called_once()


def test_upload_failure_returns_503_refunds_the_credit_and_records_nothing(
    client, auth_headers, user_with_credits, uploaded_resume_doc, db_session,
    mock_pdf_render, export_storage,
):
    from app.models.resume_export import ResumeExport
    from app.services.storage.exceptions import StorageUploadError

    export_storage.upload.side_effect = StorageUploadError("bucket unreachable")
    starting = client.get("/api/v1/credits/balance", headers=auth_headers).json()["balance"]
    resp = client.post(
        "/api/v1/exports",
        json={"resume_document_id": uploaded_resume_doc.id, "country": "US", "role_template": "swe"},
        headers=auth_headers,
    )

    assert resp.status_code == 503
    assert "bucket unreachable" not in resp.text
    assert client.get("/api/v1/credits/balance", headers=auth_headers).json()["balance"] == starting
    assert db_session.query(ResumeExport).filter_by(status="succeeded").count() == 0
    export_storage.delete.assert_not_called()


def test_signed_url_uses_the_configured_ttl(
    client, auth_headers, user_with_credits, uploaded_resume_doc, mock_pdf_render, export_storage,
):
    from app.core.config import settings

    resp = client.post(
        "/api/v1/exports",
        json={"resume_document_id": uploaded_resume_doc.id, "country": "US", "role_template": "swe"},
        headers=auth_headers,
    )

    assert resp.status_code == 201
    assert export_storage.signed_url.call_args.kwargs["expires_in"] == settings.SUPABASE_SIGNED_URL_TTL_SECONDS


def test_docx_export_stores_a_docx_object_and_debits_one_credit(
    client, auth_headers, user_with_credits, uploaded_resume_doc,
    mock_supabase_upload, mock_signed_url,
):
    starting = client.get("/api/v1/credits/balance", headers=auth_headers).json()["balance"]
    resp = client.post(
        "/api/v1/exports",
        json={"resume_document_id": uploaded_resume_doc.id, "country": "US",
              "role_template": "swe", "format": "docx", "filename": "me"},
        headers=auth_headers,
    )

    assert resp.status_code == 201, resp.text
    body = resp.json()
    assert body["format"] == "docx"
    assert body["filename"] == "me.docx"
    _user_id, _export_id, content, filename = mock_supabase_upload.call_args.args
    assert content.startswith(b"PK") and filename.endswith(".docx")
    assert body["export_id"] == _export_id
    assert client.get("/api/v1/credits/balance", headers=auth_headers).json()["balance"] == starting - 1


def test_redownloading_the_same_version_template_and_format_does_not_recharge(
    client, auth_headers, user_with_credits, db_session, test_user_id,
    mock_pdf_render, mock_supabase_upload, mock_signed_url,
):
    from tests.api.v1.test_tailored_resumes import _seed_tailored_resume
    from app.models.resume_document import ResumeVersion  # noqa: F401

    version = _seed_tailored_resume(db_session, test_user_id)
    version.change_set = []  # plain (non-grounded) version is exportable through /exports
    db_session.commit()
    body = {"resume_version_id": version.id, "template_id": "us-swe"}
    first = client.post("/api/v1/exports", json=body, headers=auth_headers)
    assert first.status_code == 201, first.text
    balance = client.get("/api/v1/credits/balance", headers=auth_headers).json()["balance"]

    second = client.post("/api/v1/exports", json=body, headers=auth_headers)

    assert second.status_code == 201
    assert second.json()["export_id"] == first.json()["export_id"]
    assert client.get("/api/v1/credits/balance", headers=auth_headers).json()["balance"] == balance
    assert mock_supabase_upload.call_count == 1


def test_cancelled_request_still_finishes_storing_and_recording_the_export(
    db_session, test_user_id, user_with_credits, uploaded_resume_doc, mock_pdf_render, export_storage,
):
    import asyncio
    import time

    from app.application.export_service import ExportApplicationService
    from app.models.resume_export import ResumeExport
    from app.schemas.resume_export import ExportRequest

    def slow_upload(user_id, file_id, content, filename):
        time.sleep(0.3)
        return f"{user_id}/{file_id}.pdf"

    request = ExportRequest(resume_document_id=uploaded_resume_doc.id, country="US", role_template="swe")

    async def go():
        export_storage.upload.side_effect = slow_upload
        if True:
            task = asyncio.create_task(ExportApplicationService(db_session).create(request, test_user_id))
            await asyncio.sleep(0.1)
            task.cancel()
            with pytest.raises(asyncio.CancelledError):
                await task
            await asyncio.sleep(0.5)  # let the shielded store finish

    asyncio.run(go())

    assert db_session.query(ResumeExport).filter_by(status="succeeded").count() == 1
