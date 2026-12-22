from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from hashlib import sha256
import logging
from uuid import uuid4

import pytest
from alembic import command
from cryptography.fernet import Fernet
from fastapi.testclient import TestClient
from pydantic import SecretStr
from sqlalchemy import delete, select, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import Session

from app.application.career_service import CareerApplicationService
from app.application import career_source_import
from app.application.errors import ExternalServiceError, ResourceNotFoundError
from app.core.auth import get_current_user_id
from app.core.config import settings
from app.db.session import get_db
from app.main import app
from app.models.career import CareerSourceImportReceiptRow, CareerSourceRow
from app.models.career_evidence import EvidenceRow
from app.models.job import UserProfile
from app.models.resume_document import ResumeDocument
from app.models.user import User
from app.schemas.career.persistence import CareerSourceCreate

pytestmark = pytest.mark.postgres
PATH = "/api/v1/career/evidence/import-sources"


@pytest.fixture
def imports(migrated_database, monkeypatch):
    engine, config = migrated_database
    previous = "2026_11_28_career_preparation"
    command.upgrade(config, previous)
    a, b = str(uuid4()), str(uuid4())
    with Session(engine) as db, db.begin():
        db.add_all([User(user_id=a), User(user_id=b)])
        db.flush()
        # Insert named columns only: the schema here is an older revision, so an ORM object
        # would also write columns that later migrations add.
        profiles = UserProfile.__table__
        db.execute(profiles.insert().values(
            user_id=a, professional_summary="Synthetic profile career text",
            email="never-import@example.test", ai_profile_summary="Never import generated insight"))
        db.execute(profiles.insert().values(user_id=b, professional_summary="   "))
        for user, prefix, quantity in ((a, "a", 12), (b, "b", 1)):
            db.add_all(ResumeDocument(
                id=f"{prefix}-{i:02}", user_id=user, original_filename="test.pdf", file_path="synthetic",
                file_type="pdf", parsed_json={}, raw_text=f"Synthetic résumé {prefix}-{i:02}",
            ) for i in range(quantity))
    with engine.begin() as conn:
        conn.exec_driver_sql(
            "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO PUBLIC, authenticated"
        )
    command.upgrade(config, "head")

    def request_session():
        with Session(engine) as db:
            yield db

    monkeypatch.setitem(app.dependency_overrides, get_db, request_session)
    monkeypatch.setitem(app.dependency_overrides, get_current_user_id, lambda: a)
    monkeypatch.setattr(settings, "PRISM_PRO_PUBLIC_PREVIEW_ONLY", False)
    monkeypatch.setattr(settings, "CAREER_TRANSCRIPT_KEY", SecretStr(Fernet.generate_key().decode()))
    monkeypatch.setitem(settings.__dict__, "ENABLE_CAREER_SOURCE_IMPORT", True)
    with TestClient(app) as client:
        yield engine, config, previous, a, b, client


def test_import_batches_preserve_originals_and_require_a_separate_evidence_decision(imports, monkeypatch, caplog):
    engine, config, previous, a, b, client = imports
    import_logger = logging.getLogger("app.application.career_source_import")
    # In-process Alembic setup replaces root handlers and disables existing loggers.
    monkeypatch.setattr(import_logger, "disabled", False)
    monkeypatch.setattr(import_logger, "handlers", [*import_logger.handlers, caplog.handler])
    with caplog.at_level("INFO", logger="app.application.career_source_import"):
        start = client.post(PATH, json={})
        assert start.status_code == 200, start.text
        assert start.headers["Cache-Control"] == "no-store"
        assert start.json() == {"imported": 11, "already_imported": 0, "skipped": 0, "next_after": "a-09"}
        retry = client.post(PATH, json={})
        assert retry.json() == {"imported": 0, "already_imported": 11, "skipped": 0, "next_after": "a-09"}
        end = client.post(PATH, json={"after": start.json()["next_after"]})
        assert end.json() == {"imported": 2, "already_imported": 0, "skipped": 0, "next_after": None}
    assert "Synthetic résumé" not in caplog.text
    assert "Synthetic profile career text" not in caplog.text
    assert a not in caplog.text
    assert "career_source_import_completed" in caplog.text
    with Session(engine) as db:
        first = CareerApplicationService(db, a)
        sources = first.list_sources()
        assert len(sources) == 13
        profile = next(source for source in sources if source.kind == "candidate_introduction")
        imported = first.read_source_content(profile.source)
        assert "Synthetic profile career text" in imported
        assert "never-import" not in imported
        assert "generated insight" not in imported
        rows = db.scalars(select(CareerSourceRow)).all()
        assert all(row.content == "" and row.import_ciphertext for row in rows)
        assert not db.scalars(select(EvidenceRow)).all()
        assert db.scalar(select(UserProfile.email).where(UserProfile.user_id == a)) == "never-import@example.test"
        assert db.get(ResumeDocument, "a-00").raw_text == "Synthetic résumé a-00"
        with pytest.raises(ResourceNotFoundError):
            CareerApplicationService(db, b).read_source_content(profile.source)
    monkeypatch.setitem(app.dependency_overrides, get_current_user_id, lambda: b)
    assert client.post(PATH, json={}).json() == {
        "imported": 1, "already_imported": 0, "skipped": 1, "next_after": None,
    }
    with pytest.raises(DBAPIError, match="Career source imports must be preserved"):
        command.downgrade(config, previous)
    with Session(engine) as db, db.begin():
        db.execute(delete(ResumeDocument).where(ResumeDocument.id == "a-00"))
        assert not db.scalar(select(CareerSourceRow.id).where(CareerSourceRow.resume_document_id == "a-00"))
        assert not db.scalar(select(CareerSourceImportReceiptRow.origin_id).where(
            CareerSourceImportReceiptRow.resume_document_id == "a-00",
        ))
        db.execute(delete(ResumeDocument).where(ResumeDocument.user_id == a))
        db.execute(delete(User).where(User.user_id == a))
        assert not db.scalar(select(CareerSourceRow.id).where(CareerSourceRow.user_id == a))
        assert not db.scalar(select(CareerSourceImportReceiptRow.origin_id).where(CareerSourceImportReceiptRow.user_id == a))
    with engine.connect() as conn:
        assert conn.scalar(text("""
            SELECT relrowsecurity FROM pg_class WHERE oid = 'public.career_source_import_receipts'::regclass
        """))
        assert not conn.scalar(text("""
            SELECT has_table_privilege('authenticated', 'public.career_source_import_receipts',
                                       'SELECT, INSERT, UPDATE, DELETE, TRUNCATE')
        """))


def test_default_off_and_concurrent_retries(imports, monkeypatch):
    engine, _, _, a, _, client = imports
    monkeypatch.setitem(settings.__dict__, "ENABLE_CAREER_SOURCE_IMPORT", False)
    assert client.post(PATH, json={}).status_code == 404
    with Session(engine) as db:
        assert not db.scalars(select(CareerSourceRow)).all()
    monkeypatch.setitem(settings.__dict__, "ENABLE_CAREER_SOURCE_IMPORT", True)
    monkeypatch.delitem(app.dependency_overrides, get_current_user_id)
    assert client.post(PATH, json={}).status_code == 401
    monkeypatch.setitem(app.dependency_overrides, get_current_user_id, lambda: a)
    assert client.post(PATH, json={"owner_id": "other-user"}).status_code == 422
    with ThreadPoolExecutor(2) as pool:
        responses = list(pool.map(lambda _: client.post(PATH, json={}), range(2)))
    assert all(response.status_code == 200 for response in responses)
    assert sorted(response.json()["imported"] for response in responses) == [0, 11]
    with Session(engine) as db:
        assert len(CareerApplicationService(db, a).list_sources()) == 11


def test_deduplicates_existing_resume_and_preserves_legacy_sources_on_empty_rollback(imports):
    engine, config, previous, a, _, client = imports
    with Session(engine) as db:
        legacy = CareerApplicationService(db, a).add_source(CareerSourceCreate(
            kind="resume", resume_document_id="a-00",
        ))
        db.get(ResumeDocument, "a-01").storage_status = "pending"
        db.get(ResumeDocument, "a-02").raw_text = " " * 5
        db.get(ResumeDocument, "a-03").raw_text = "x" * 100_001
        db.commit()
    command.downgrade(config, previous)
    command.upgrade(config, "head")
    assert client.post(PATH, json={}).json() == {
        "imported": 8, "already_imported": 1, "skipped": 2, "next_after": "a-10",
    }
    with Session(engine) as db:
        service = CareerApplicationService(db, a)
        assert service.read_source_content(legacy.source) == "Synthetic résumé a-00"
        assert sum(item.resume_document_id == "a-00" for item in service.list_sources()) == 1
        service.delete_source(legacy.source.source_id)
    assert client.post(PATH, json={}).json() == {
        "imported": 0, "already_imported": 8, "skipped": 3, "next_after": "a-10",
    }


def test_import_does_not_restore_deleted_profile_or_report_expired_resume_as_available(imports):
    engine, _, _, a, _, client = imports
    now = datetime.now(timezone.utc)
    with Session(engine) as db, db.begin():
        db.add(CareerSourceRow(
            id=str(uuid4()), version=1, user_id=a, kind="resume", resume_document_id="a-00",
            content="Synthetic résumé a-00", content_sha256=sha256("Synthetic résumé a-00".encode()).hexdigest(),
            created_at=now - timedelta(days=2), retention_expires_at=now - timedelta(days=1),
        ))
    first = client.post(PATH, json={})
    assert first.json() == {"imported": 10, "already_imported": 0, "skipped": 1, "next_after": "a-09"}
    with Session(engine) as db:
        service = CareerApplicationService(db, a)
        profile = next(item for item in service.list_sources() if item.kind == "candidate_introduction")
        service.delete_source(profile.source.source_id)
        db.execute(delete(CareerSourceRow).where(CareerSourceRow.resume_document_id == "a-00"))
        db.scalar(select(UserProfile).where(UserProfile.user_id == a)).professional_summary = "A new source text"
        db.commit()
    repeat = client.post(PATH, json={})
    assert repeat.json() == {"imported": 0, "already_imported": 9, "skipped": 2, "next_after": "a-09"}
    with Session(engine) as db:
        service = CareerApplicationService(db, a)
        with pytest.raises(ResourceNotFoundError):
            service.get_source(profile.source)
        assert not any(item.kind == "candidate_introduction" for item in service.list_sources())


def test_failed_batch_rolls_back_sources_and_receipts_and_can_retry(imports, monkeypatch):
    engine, _, _, _, _, client = imports
    original_cipher = career_source_import.career_cipher
    calls = 0

    def fail_after_first_source(**options):
        nonlocal calls
        calls += 1
        if calls == 2:
            raise ExternalServiceError("Synthetic interruption")
        return original_cipher(**options)

    with monkeypatch.context() as patch:
        patch.setattr(career_source_import, "career_cipher", fail_after_first_source)
        failed = client.post(PATH, json={})
        assert failed.status_code == 503
        assert failed.headers["Cache-Control"] == "no-store"
    with Session(engine) as db:
        assert db.scalar(select(CareerSourceRow.id)) is None
        assert db.scalar(select(CareerSourceImportReceiptRow.origin_id)) is None
    assert client.post(PATH, json={}).json()["imported"] == 11
