"""POST /jd/{id}/apply must not save anything the stored resume does not support."""
import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.jd_evaluation import JDEvaluation
from app.models.resume_document import ResumeDocument, ResumeVersion
from app.schemas.resume_v2 import (
    Bullet,
    Contact,
    EducationEntry,
    ExperienceEntry,
    ResumeDocumentJSON,
    Skills,
)


def _seed(
    db_session: Session,
    user_id: str,
    *,
    bullet_ids: tuple[str, str] = ("b1", "b2"),
    must_have: tuple[str, ...] = (),
) -> tuple[str, str]:
    doc_json = ResumeDocumentJSON(
        contact=Contact(name="Test User", email="t@t.com"),
        summary="Backend engineer who cut latency 38% on payments APIs.",
        experience=[
            ExperienceEntry(
                company="Acme",
                role="Software Engineer",
                dates="2021 - 2024",
                bullets=[
                    Bullet(id=bullet_ids[0], text="Cut API latency 38% on the payments path.", raw_text="x"),
                    Bullet(id=bullet_ids[1], text="Built Python services for billing.", raw_text="x"),
                ],
            )
        ],
        education=[EducationEntry(school="State U", degree="BS CS")],
        skills=Skills(hard=["Python", "Go", "PostgreSQL"]),
        raw_text="Backend engineer. Python, Go, PostgreSQL.",
    )
    doc_id = str(uuid.uuid4())
    db_session.add(ResumeDocument(
        id=doc_id, user_id=user_id, original_filename="r.pdf", file_path="/tmp/r.pdf",
        file_type="pdf", parsed_json=doc_json.model_dump(), raw_text=doc_json.raw_text,
    ))
    jd_id = str(uuid.uuid4())
    requirements = {
        "must_have": [{"skill": s, "evidence_from_jd": f"Needs {s}", "type": "technical"} for s in must_have],
        "good_to_have": [], "soft_skills": [], "seniority": "mid", "primary_role_category": "SWE",
        "country_hint": "US", "red_flags": [], "company_name": "Acme Corp", "job_title": "Backend Engineer",
    }
    db_session.add(JDEvaluation(
        id=jd_id, user_id=user_id, resume_document_id=doc_id, jd_text="Senior Python role.",
        extracted_requirements=requirements,
        diff_plan={
            "match_score": 80, "must_have_coverage_found": [], "must_have_coverage_missing": [],
            "good_to_have_coverage_found": [], "good_to_have_coverage_missing": [], "bullets": [],
            "skills_reorder": None, "summary_rewrite": None, "suggested_additions": [],
        },
        match_score=80,
    ))
    db_session.commit()
    return doc_id, jd_id


def _apply(client: TestClient, headers: dict, jd_id: str, *changes: dict):
    return client.post(
        f"/api/v1/jd/{jd_id}/apply",
        json={"accepted_changes": list(changes), "template_id": None},
        headers=headers,
    )


def _versions(db_session: Session) -> int:
    return db_session.scalar(select(func.count()).select_from(ResumeVersion))


def _bullet(bullet_id: str, text: str) -> dict:
    return {"type": "bullet_update", "bullet_id": bullet_id, "new_text": text}


@pytest.mark.parametrize(
    "change",
    [
        {"type": "summary_update", "new_summary": "Senior Staff Engineer who grew revenue 300%"},
        _bullet("b1", "Cut latency 70%"),
        _bullet("does-not-exist", "Cut API latency 38%."),
        {"type": "skills_reorder", "new_skills_order": ["Python", "On-call experience"]},
        _bullet("b2", "   "),
        {"type": "summary_update", "new_summary": ""},
        {"type": "skills_reorder", "new_skills_order": []},
    ],
    ids=["summary-invented-number", "bullet-invented-number", "unknown-bullet", "skill-not-in-resume",
         "blank-bullet", "blank-summary", "empty-skills"],
)
def test_untrue_or_malformed_changes_are_rejected_and_nothing_is_saved(
    client: TestClient, auth_headers, db_session, test_user_id, change,
):
    _, jd_id = _seed(db_session, test_user_id)
    before = _versions(db_session)

    resp = _apply(client, auth_headers, jd_id, change)

    assert resp.status_code == 422, resp.text
    assert _versions(db_session) == before


def test_one_bad_change_rejects_the_whole_request(client: TestClient, auth_headers, db_session, test_user_id):
    _, jd_id = _seed(db_session, test_user_id)

    resp = _apply(
        client, auth_headers, jd_id,
        _bullet("b2", "Built Python services for billing."),
        _bullet("b1", "Cut latency 70%"),
    )

    assert resp.status_code == 422, resp.text
    assert _versions(db_session) == 0


def test_bullet_claiming_a_jd_skill_the_resume_lacks_is_rejected(client, auth_headers, db_session, test_user_id):
    _, jd_id = _seed(db_session, test_user_id, must_have=("Kubernetes",))

    resp = _apply(client, auth_headers, jd_id, _bullet("b2", "Built Kubernetes-hosted billing services."))

    assert resp.status_code == 422, resp.text


def test_truthful_changes_are_saved(client: TestClient, auth_headers, db_session, test_user_id):
    _, jd_id = _seed(db_session, test_user_id)

    resp = _apply(
        client, auth_headers, jd_id,
        _bullet("b1", "Reduced payments API latency by 38%."),
        {"type": "skills_reorder", "new_skills_order": ["postgresql", "Python"]},
        {"type": "summary_update", "new_summary": "Backend engineer focused on payments; cut latency 38%."},
    )

    assert resp.status_code == 200, resp.text
    saved = db_session.get(ResumeVersion, resp.json()["version_id"])
    assert saved.parsed_json["experience"][0]["bullets"][0]["text"] == "Reduced payments API latency by 38%."
    assert saved.parsed_json["skills"]["hard"] == ["PostgreSQL", "Python"]
    assert saved.parsed_json["summary"] == "Backend engineer focused on payments; cut latency 38%."
    assert [c["type"] for c in saved.change_set] == ["bullet_update", "skills_reorder", "summary_update"]


def test_duplicate_bullet_ids_in_the_stored_resume_can_still_be_changed(
    client: TestClient, auth_headers, db_session, test_user_id,
):
    _, jd_id = _seed(db_session, test_user_id, bullet_ids=("b1", "b1"))

    resp = _apply(client, auth_headers, jd_id, _bullet("b1~2", "Built Python billing services."))

    assert resp.status_code == 200, resp.text
    bullets = db_session.get(ResumeVersion, resp.json()["version_id"]).parsed_json["experience"][0]["bullets"]
    assert [b["id"] for b in bullets] == ["b1", "b1~2"]
    assert [b["text"] for b in bullets] == ["Cut API latency 38% on the payments path.", "Built Python billing services."]
