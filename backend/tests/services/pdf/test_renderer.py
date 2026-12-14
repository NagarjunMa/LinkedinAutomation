import pytest
from unittest.mock import MagicMock, patch
from tests.fixtures.resume_doc_json import make_resume


def test_render_pdf_returns_bytes_starting_with_pdf_magic(tmp_path):
    from app.services.pdf.renderer import render_pdf_from_doc
    pdf = render_pdf_from_doc(make_resume(), country="US", role="swe")
    assert isinstance(pdf, bytes)
    assert pdf.startswith(b"%PDF-")
    assert len(pdf) > 1000   # not an empty stub


def test_render_pdf_retries_once_on_timeout(monkeypatch):
    """First call raises TimeoutError, second call succeeds, render returns bytes."""
    from app.services.pdf import renderer
    calls = {"n": 0}

    def fake_render_bytes(html, timeout_s):
        calls["n"] += 1
        if calls["n"] == 1:
            from playwright.sync_api import TimeoutError as PWTimeout
            raise PWTimeout("simulated")
        return b"%PDF-retry-success"

    monkeypatch.setattr(renderer, "_render_html_to_pdf_bytes", fake_render_bytes)
    monkeypatch.setattr(renderer, "_assert_pdf_has_visible_content", lambda pdf: None)
    monkeypatch.setattr(renderer, "get_pdf_page_count", lambda pdf: 1)
    pdf = renderer.render_pdf_from_doc(make_resume(), country="US", role="swe")
    assert pdf.startswith(b"%PDF-")
    assert calls["n"] == 2


def test_render_pdf_falls_back_to_us_swe_on_template_error(monkeypatch):
    """If the requested template raises, we fall back to us/swe and still return a PDF."""
    from app.services.pdf import renderer
    from app.services.pdf import template_engine

    calls = {"templates": []}
    original_render_html = template_engine.render_html_only

    def flaky_render_html(doc, country, role):
        calls["templates"].append((country, role))
        if (country, role) == ("IN", "ds"):
            raise RuntimeError("simulated template fail")
        return original_render_html(doc, country, role)

    monkeypatch.setattr(template_engine, "render_html_only", flaky_render_html)
    monkeypatch.setattr(renderer, "render_html_only", flaky_render_html)
    monkeypatch.setattr(renderer, "_assert_pdf_has_visible_content", lambda pdf: None)
    monkeypatch.setattr(renderer, "get_pdf_page_count", lambda pdf: 1)
    pdf = renderer.render_pdf_from_doc(make_resume(), country="IN", role="ds")
    assert pdf.startswith(b"%PDF-")
    assert ("IN", "ds") in calls["templates"]
    assert ("US", "swe") in calls["templates"]


def test_render_pdf_raises_after_second_timeout(monkeypatch):
    from app.services.pdf import renderer
    from playwright.sync_api import TimeoutError as PWTimeout

    def always_timeout(html, timeout_s):
        raise PWTimeout("simulated")

    monkeypatch.setattr(renderer, "_render_html_to_pdf_bytes", always_timeout)
    with pytest.raises(renderer.PdfRenderTimeout):
        renderer.render_pdf_from_doc(make_resume(), country="US", role="swe")


def test_render_pdf_rejects_suspiciously_small_blank_output(monkeypatch):
    from app.services.pdf import renderer

    monkeypatch.setattr(renderer, "_render_html_to_pdf_bytes", lambda html, timeout_s: b"%PDF-blank")

    with pytest.raises(renderer.BlankPdfError):
        renderer.render_pdf_from_doc(make_resume(), country="US", role="swe")


def test_get_pdf_page_count_reads_rendered_pages():
    from io import BytesIO
    from pypdf import PdfWriter
    from app.services.pdf import renderer

    writer = PdfWriter()
    writer.add_blank_page(width=612, height=792)
    writer.add_blank_page(width=612, height=792)
    out = BytesIO()
    writer.write(out)

    assert renderer.get_pdf_page_count(out.getvalue()) == 2


def test_new_render_context_has_javascript_disabled(monkeypatch):
    from unittest.mock import MagicMock

    from app.services.pdf import renderer

    browser = MagicMock()
    page = browser.new_context.return_value.new_page.return_value
    page.pdf.return_value = b"%PDF-x"
    monkeypatch.setattr(renderer, "_get_browser", lambda: browser)

    renderer._render_html_to_pdf_bytes("<p>x</p>", timeout_s=5)

    browser.new_context.assert_called_once_with(java_script_enabled=False)
    assert page.set_content.call_args.kwargs["wait_until"] == "load"


def test_browser_restarts_after_the_render_limit(monkeypatch):
    from unittest.mock import MagicMock

    from app.services.pdf import renderer

    renderer._close_browser()
    starts = []

    def fake_sync_playwright():
        handle = MagicMock()
        browser = MagicMock(is_connected=MagicMock(return_value=True))
        handle.start.return_value.chromium.launch.return_value = browser
        starts.append(browser)
        return handle

    monkeypatch.setattr(renderer, "sync_playwright", fake_sync_playwright)
    monkeypatch.setattr(renderer, "_MAX_RENDERS_PER_BROWSER", 3)
    try:
        browsers = [renderer._get_browser() for _ in range(4)]
    finally:
        renderer._close_browser()

    assert browsers[0] is browsers[1] is browsers[2]
    assert browsers[3] is not browsers[0]
    assert len(starts) == 2
    starts[0].close.assert_called_once()


def test_template_failure_is_logged_and_falls_back_to_the_default(monkeypatch, caplog):
    from app.services.pdf import renderer
    from tests.fixtures.resume_doc_json import make_resume

    calls = []

    def flaky(doc, country, role):
        calls.append((country, role))
        if len(calls) == 1:
            raise RuntimeError("broken template")
        return "<html></html>"

    monkeypatch.setattr(renderer, "render_html_only", flaky)
    monkeypatch.setattr(renderer, "_render_html_to_pdf_bytes", lambda html, timeout_s: b"%PDF-x")
    monkeypatch.setattr(renderer, "_assert_pdf_has_visible_content", lambda pdf: None)
    monkeypatch.setattr(renderer, "get_pdf_page_count", lambda pdf: 1)

    with caplog.at_level("WARNING", logger="pdf_render"):
        renderer.render_pdf_from_doc(make_resume(), country="IN", role="pm")

    assert calls[-1] == ("US", "swe")
    assert any(r.message == "pdf_template_fallback" for r in caplog.records)
