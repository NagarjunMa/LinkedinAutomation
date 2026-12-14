from app.services.pdf.export_options import sanitize_export_filename


def test_known_other_extension_is_replaced_not_stacked():
    assert sanitize_export_filename("acme.pdf", "docx") == "acme.docx"
    assert sanitize_export_filename("acme.docx", "pdf") == "acme.pdf"


def test_missing_or_bare_names_fall_back_to_resume():
    assert sanitize_export_filename(None, "docx") == "resume.docx"
    assert sanitize_export_filename("///", "pdf") == "resume.pdf"
