"""POST /resumes/{id}/versions must not save text the stored resume does not support.

Option 1 (owner decision): every change set is verified unless the editor says it is
the person's own typing with ``"source": "editor"``; those saves are recorded as
user-authored.
"""
import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.resume_document import ResumeDocument, ResumeVersion
from app.schemas.resume_v2 import (
    Bullet,
    Contact,
    EducationEntry,
    ExperienceEntry,
    ResumeDocumentJSON,
    Skills,
)


def _seed(db_session: Session, user_id: str, *, bullet_ids: tuple[str, str] = ("b1", "b2")) -> str:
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
    db_session.commit()
    return doc_id


def _save(client: TestClient, headers: dict, doc_id: str, *changes: dict, **extra):
    return client.post(
        f"/api/v1/resumes/{doc_id}/versions",
        json={"change_set": list(changes), **extra},
        headers=headers,
    )


def _versions(db_session: Session) -> int:
    return db_session.scalar(select(func.count()).select_from(ResumeVersion))


def bullet(bullet_id: str, text: str) -> dict:
    return {"type": "bullet_update", "bullet_id": bullet_id, "new_text": text}


INVENTED = [
    pytest.param({"type": "summary_update", "new_summary": "Senior Staff Engineer who grew revenue 300%"}, id="summary"),
    pytest.param(bullet("b1", "Cut latency 70%"), id="new-number"),
    pytest.param(bullet("nope", "Cut API latency 38% on the payments path."), id="unknown-bullet"),
    pytest.param({"type": "skills_reorder", "new_skills_order": ["Python", "On-call experience"]}, id="invented-skill"),
    pytest.param(bullet("b2", "Built Python services\nand led a team"), id="newline"),
]


@pytest.mark.parametrize("change", INVENTED)
def test_unsupported_changes_are_rejected_and_nothing_is_saved(client, db_session, auth_headers, test_user_id, change):
    doc_id = _seed(db_session, test_user_id)
    response = _save(client, auth_headers, doc_id, change)
    assert response.status_code == 422, response.text
    assert _versions(db_session) == 0


def test_two_changes_to_one_bullet_are_rejected(client, db_session, auth_headers, test_user_id):
    doc_id = _seed(db_session, test_user_id)
    response = _save(client, auth_headers, doc_id,
                     bullet("b2", "Built Python services for billing."), bullet("b2", "Built Python billing services."))
    assert response.status_code == 422
    assert _versions(db_session) == 0


def test_a_truthful_change_set_is_saved_with_skill_spelling_normalised(client, db_session, auth_headers, test_user_id):
    doc_id = _seed(db_session, test_user_id)
    response = _save(
        client, auth_headers, doc_id,
        bullet("b2", "Built Python billing services."),
        {"type": "skills_reorder", "new_skills_order": ["postgresql", "python", "go"]},
    )
    assert response.status_code == 201, response.text
    saved = db_session.get(ResumeVersion, response.json()["version_id"])
    assert saved.parsed_json["skills"]["hard"] == ["PostgreSQL", "Python", "Go"]
    assert saved.parsed_json["experience"][0]["bullets"][1]["text"] == "Built Python billing services."
    assert [c["type"] for c in saved.change_set] == ["bullet_update", "skills_reorder"]
    assert all("source" not in c for c in saved.change_set)  # verified, not user-authored


def test_a_duplicate_bullet_id_in_the_stored_resume_can_be_changed_through_its_rekeyed_id(
    client, db_session, auth_headers, test_user_id,
):
    doc_id = _seed(db_session, test_user_id, bullet_ids=("b1", "b1"))
    response = _save(client, auth_headers, doc_id, bullet("b1~2", "Built Python billing services."))
    assert response.status_code == 201, response.text
    saved = db_session.get(ResumeVersion, response.json()["version_id"])
    texts = [b["text"] for b in saved.parsed_json["experience"][0]["bullets"]]
    assert texts == ["Cut API latency 38% on the payments path.", "Built Python billing services."]


def test_an_editor_save_may_state_a_new_number_and_is_recorded_as_user_authored(
    client, db_session, auth_headers, test_user_id,
):
    doc_id = _seed(db_session, test_user_id)
    response = _save(client, auth_headers, doc_id, bullet("b2", "Built Python services handling 5M events/day."),
                     source="editor")
    assert response.status_code == 201, response.text
    saved = db_session.get(ResumeVersion, response.json()["version_id"])
    assert saved.parsed_json["experience"][0]["bullets"][1]["text"].endswith("5M events/day.")
    assert [c["source"] for c in saved.change_set] == ["user_authored"]


def test_without_the_editor_flag_the_same_text_is_rejected(client, db_session, auth_headers, test_user_id):
    doc_id = _seed(db_session, test_user_id)
    response = _save(client, auth_headers, doc_id, bullet("b2", "Built Python services handling 5M events/day."))
    assert response.status_code == 422
    assert _versions(db_session) == 0


def test_an_unknown_source_value_is_rejected_by_the_schema(client, db_session, auth_headers, test_user_id):
    doc_id = _seed(db_session, test_user_id)
    response = _save(client, auth_headers, doc_id, bullet("b2", "Built Python billing services."), source="trusted")
    assert response.status_code == 422
    assert _versions(db_session) == 0


# --- Editor saves are the person's own facts, but still bounded ---------------------

def _editor(client, headers, doc_id, *changes):
    return _save(client, headers, doc_id, *changes, source="editor")


OVERSIZED = [
    pytest.param(bullet("b2", "x" * 601), id="bullet-too-long"),
    pytest.param(bullet("b2", "one\ntwo"), id="bullet-newline"),
    pytest.param(bullet("b2", "   "), id="bullet-blank"),
    pytest.param(bullet("nope", "Built Python services."), id="unknown-bullet"),
    pytest.param({"type": "summary_update", "new_summary": "x" * 1201}, id="summary-too-long"),
    pytest.param({"type": "skills_reorder", "new_skills_order": [f"S{i}" for i in range(101)]}, id="too-many-skills"),
    pytest.param({"type": "skills_reorder", "new_skills_order": ["x" * 81]}, id="skill-too-long"),
]


@pytest.mark.parametrize("change", OVERSIZED)
def test_editor_saves_still_reject_malformed_or_oversized_changes(client, db_session, auth_headers, test_user_id, change):
    doc_id = _seed(db_session, test_user_id)
    response = _editor(client, auth_headers, doc_id, change)
    assert response.status_code == 422, response.text
    assert _versions(db_session) == 0


def test_editor_saves_reject_too_many_changes(client, db_session, auth_headers, test_user_id):
    doc_id = _seed(db_session, test_user_id)
    response = _editor(client, auth_headers, doc_id, *[bullet("b2", f"Built services {i}.") for i in range(201)])
    assert response.status_code == 422
    assert _versions(db_session) == 0


def test_editor_saves_accept_text_exactly_at_the_limits(client, db_session, auth_headers, test_user_id):
    doc_id = _seed(db_session, test_user_id)
    response = _editor(
        client, auth_headers, doc_id,
        bullet("b2", "x" * 600),
        {"type": "summary_update", "new_summary": "y" * 1200},
    )
    assert response.status_code == 201, response.text


def test_the_editor_and_the_server_agree_on_duplicate_bullet_ids(client, db_session, auth_headers, test_user_id):
    doc_id = _seed(db_session, test_user_id, bullet_ids=("b1", "b1"))
    response = _editor(client, auth_headers, doc_id, bullet("b1~2", "Built Python billing services."))
    assert response.status_code == 201, response.text
    saved = db_session.get(ResumeVersion, response.json()["version_id"])
    texts = [b["text"] for b in saved.parsed_json["experience"][0]["bullets"]]
    assert texts == ["Cut API latency 38% on the payments path.", "Built Python billing services."]


def test_editor_saves_cannot_pad_a_bullet_with_whitespace_past_the_limit(client, db_session, auth_headers, test_user_id):
    doc_id = _seed(db_session, test_user_id)
    padded = "\t " + "x" * 600 + " \t" * 50_000
    response = _editor(client, auth_headers, doc_id, bullet("b2", padded))
    assert response.status_code == 201, response.text
    saved = db_session.get(ResumeVersion, response.json()["version_id"])
    stored = saved.parsed_json["experience"][0]["bullets"][1]["text"]
    assert stored == "x" * 600  # trimmed, never the megabyte of padding
    assert saved.change_set[0]["new_text"] == "x" * 600


def test_editor_saves_still_reject_a_padded_bullet_whose_content_is_too_long(client, db_session, auth_headers, test_user_id):
    doc_id = _seed(db_session, test_user_id)
    response = _editor(client, auth_headers, doc_id, bullet("b2", "x" * 601 + " " * 1000))
    assert response.status_code == 422
    assert _versions(db_session) == 0
