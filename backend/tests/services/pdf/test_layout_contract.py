from app.schemas.resume_v2 import Skills
from app.services.pdf.template_engine import render_html_only
from tests.fixtures.resume_doc_json import make_resume


def test_links_print_without_scheme_but_keep_a_full_href():
    html = render_html_only(make_resume(), "US", "swe")
    assert 'href="https://github.com/janedoe">github.com/janedoe</a>' in html


def test_flat_skills_render_when_no_groups_exist():
    doc = make_resume()
    doc.skills = Skills(hard=["Python", "Go"])
    html = render_html_only(doc, "US", "swe")
    assert "Python, Go" in html and "skills-group" not in html.split("</style>")[-1]


def test_grouped_skills_render_one_line_per_group():
    doc = make_resume()
    doc.skills = Skills(hard=["Python", "Go"])
    object.__setattr__(doc.skills, "groups", [
        type("G", (), {"label": "Languages", "items": ["Python", "Go"]})(),
        type("G", (), {"label": "Cloud", "items": ["AWS"]})(),
    ])
    body = render_html_only(doc, "US", "swe").split("</style>")[-1]
    assert body.count('class="skills-group"') == 2
    assert "<strong>Languages:</strong> Python, Go" in body
