"""Playwright-backed HTML→PDF renderer.

Public API: render_pdf_from_doc(doc, country, role) -> bytes

Behavior:
- Per-thread Playwright + browser cache (lazy). Sync Playwright is bound to
  the OS thread that started it (greenlet-affinity), so we cannot share one
  browser instance across threads. Each thread gets its own.
- 15s timeout per render (configurable via settings.PDF_RENDER_TIMEOUT_S).
- One retry on Playwright TimeoutError.
- If the template engine raises, fall back to us/swe and try again.
- After fallback, a second timeout raises PdfRenderTimeout; callers refund the credit.
"""
from __future__ import annotations

import logging
import threading
import time
from io import BytesIO
from typing import Optional

from pypdf import PdfReader
from playwright.sync_api import (
    Browser,
    TimeoutError as PWTimeout,
    sync_playwright,
)

from app.core.config import settings
from app.schemas.resume_v2 import ResumeDocumentJSON
from app.services.pdf.template_engine import render_html_only

_log = logging.getLogger("pdf_render")


class PdfRenderTimeout(Exception):
    pass


class BlankPdfError(Exception):
    pass


_thread_local = threading.local()
_MIN_VISIBLE_PDF_BYTES = 2000
# Chromium leaks memory over many pages, so each worker restarts its browser after this many renders.
_MAX_RENDERS_PER_BROWSER = 100


def _close_browser() -> None:
    """Stop this thread's browser and Playwright driver; safe when nothing is running."""
    for name, stop in (("browser", "close"), ("pw", "stop")):
        handle = getattr(_thread_local, name, None)
        _thread_local.__dict__.pop(name, None)
        if handle is not None:
            try:
                getattr(handle, stop)()
            except Exception:
                _log.warning("pdf_render_browser_stop_failed", exc_info=True)
    _thread_local.renders = 0


def _get_browser() -> Browser:
    browser = getattr(_thread_local, "browser", None)
    renders = getattr(_thread_local, "renders", 0)
    if browser is not None and browser.is_connected() and renders < _MAX_RENDERS_PER_BROWSER:
        _thread_local.renders = renders + 1
        return browser
    _close_browser()
    pw = sync_playwright().start()
    browser = pw.chromium.launch(args=["--no-sandbox"])
    _thread_local.pw = pw
    _thread_local.browser = browser
    _thread_local.renders = 1
    return browser


def _render_html_to_pdf_bytes(html: str, timeout_s: int) -> bytes:
    """Render HTML to PDF bytes via a fresh page. Raises Playwright TimeoutError on miss."""
    browser = _get_browser()
    # The page is self-contained HTML, so scripts are never needed and must not run.
    context = browser.new_context(java_script_enabled=False)
    try:
        page = context.new_page()
        page.set_default_timeout(timeout_s * 1000)
        page.set_content(html, wait_until="load")
        return page.pdf(
            print_background=True,
            prefer_css_page_size=True,
        )
    finally:
        context.close()


def _assert_pdf_has_visible_content(pdf: bytes) -> None:
    """Reject valid-but-empty PDF output before it reaches users.

    Chromium can return a syntactically valid blank PDF when the rendering
    environment is broken, most commonly missing fonts in slim Linux images.
    The user's failed download was 836 bytes with a zero-length page stream,
    so size plus text extraction gives us a cheap production guardrail.
    """
    if not pdf.startswith(b"%PDF-"):
        raise BlankPdfError("PDF renderer returned non-PDF bytes")
    if len(pdf) < _MIN_VISIBLE_PDF_BYTES:
        raise BlankPdfError(f"PDF output is suspiciously small ({len(pdf)} bytes)")

    try:
        reader = PdfReader(BytesIO(pdf))
        text = "\n".join(page.extract_text() or "" for page in reader.pages).strip()
    except Exception:
        # Some valid PDFs extract poorly. Size still protects against the
        # zero-content Chromium failure, so do not fail large outputs on parser
        # limitations alone.
        return

    if not text:
        raise BlankPdfError("PDF output has no extractable text")


def get_pdf_page_count(pdf: bytes) -> int:
    """Return the page count for a rendered PDF."""
    try:
        reader = PdfReader(BytesIO(pdf))
        return len(reader.pages)
    except Exception as exc:
        raise BlankPdfError("PDF page count could not be read") from exc


def render_pdf_from_doc(
    doc: ResumeDocumentJSON,
    country: str,
    role: str,
    timeout_s: Optional[int] = None,
) -> bytes:
    """Render a resume doc to PDF bytes. One retry on timeout. Template fallback on render error."""
    t = timeout_s or settings.PDF_RENDER_TIMEOUT_S
    started = time.monotonic()
    status = "succeeded"
    fallback_used = False
    pdf: bytes = b""
    page_count: Optional[int] = None
    try:
        # Stage 1: template
        try:
            html = render_html_only(doc, country, role)
        except Exception:
            # Template-engine failure → fall back to the explicit default template.
            _log.warning(
                "pdf_template_fallback",
                extra={"country": country, "role": role, "fallback": "US/swe"},
                exc_info=True,
            )
            fallback_used = True
            html = render_html_only(doc, "US", "swe")

        # Stage 2: PDF render with one retry on timeout.
        try:
            pdf = _render_html_to_pdf_bytes(html, timeout_s=t)
        except PWTimeout:
            try:
                pdf = _render_html_to_pdf_bytes(html, timeout_s=t)
            except PWTimeout as exc:
                status = "timed_out"
                raise PdfRenderTimeout(f"PDF render timed out after retry (>{t}s)") from exc
        _assert_pdf_has_visible_content(pdf)
        page_count = get_pdf_page_count(pdf)
        return pdf
    except Exception:
        if status == "succeeded":
            status = "errored"
        raise
    finally:
        render_ms = int((time.monotonic() - started) * 1000)
        size = len(pdf) if status == "succeeded" else 0
        _log.info(
            "pdf_render",
            extra={
                "structured": {
                    "event": "pdf_render",
                    "country": country,
                    "role": role,
                    "render_ms": render_ms,
                    "file_size_bytes": size,
                    "page_count": page_count,
                    "status": status,
                    "fallback_used": fallback_used,
                }
            },
        )
