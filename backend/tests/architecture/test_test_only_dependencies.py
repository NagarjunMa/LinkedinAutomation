"""PyMuPDF (AGPL) builds test PDFs only; it must not ship in the production install."""

import re
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[2]


def test_production_requirements_exclude_pymupdf():
    for name in ("requirements.in", "requirements.lock"):
        assert not re.search(r"(?im)^pymupdf", (BACKEND / name).read_text()), name


def test_test_lock_adds_pymupdf_on_top_of_the_production_lock():
    test_lock = (BACKEND / "requirements-test.lock").read_text()
    assert re.search(r"(?im)^pymupdf==", test_lock)
    pinned = lambda text: set(re.findall(r"(?m)^([A-Za-z0-9_.\-\[\]]+==[^\s]+)", text))
    assert pinned((BACKEND / "requirements.lock").read_text()) <= pinned(test_lock)


def test_application_code_never_imports_pymupdf():
    for path in (BACKEND / "app").rglob("*.py"):
        text = path.read_text()
        assert not re.search(r"(?m)^\s*(import fitz|from fitz|import pymupdf|from pymupdf)", text), path
