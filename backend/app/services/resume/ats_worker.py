"""Isolated command-line worker for the ATS parseability check on untrusted bytes."""

from __future__ import annotations

import json
import sys
from zipfile import BadZipFile

from docx.opc.exceptions import PackageNotFoundError
from lxml.etree import XMLSyntaxError
from pdfplumber.utils.exceptions import PdfminerException

from app.services.resume.ats_simulator import simulate_ats
from app.services.resume.file_security import ResumeFileError


def _write(payload: dict) -> None:
    sys.stdout.write(json.dumps(payload, separators=(",", ":")))


def main() -> int:
    if len(sys.argv) != 2:
        _write({"ok": False, "error_type": "internal", "message": "Resume could not be analyzed"})
        return 1
    try:
        result = simulate_ats(sys.stdin.buffer.read(), sys.argv[1])
    except (ResumeFileError, BadZipFile, PackageNotFoundError, PdfminerException, XMLSyntaxError, ValueError):
        # Library messages can quote file content, so none of them is forwarded.
        _write({"ok": False, "error_type": "validation", "message": "Resume could not be analyzed"})
        return 2
    except Exception:
        _write({"ok": False, "error_type": "internal", "message": "Resume could not be analyzed"})
        return 1
    _write({"ok": True, "ats": result.model_dump(mode="json")})
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
