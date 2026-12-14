from app.schemas.resume_v2 import Bullet, ExperienceEntry, ProjectEntry
from app.services.resume.placeholders import find_unfilled
from tests.fixtures.resume_doc_json import make_resume


def _bullet(text: str) -> Bullet:
    return Bullet(id="b", text=text, raw_text=text)


def test_clean_resume_has_no_unfilled_tokens():
    assert find_unfilled(make_resume()) == []


def test_finds_tokens_in_experience_projects_and_summary_once_each():
    doc = make_resume()
    doc.summary = "Engineer who cut costs by [X%]"
    doc.experience = [
        ExperienceEntry(
            company="Acme",
            role="Dev",
            bullets=[_bullet("Cut latency by [X%]"), _bullet("Shipped [N users] to [N] users")],
        )
    ]
    doc.projects = [ProjectEntry(name="P", bullets=[_bullet("Saved [X%] again")])]

    assert find_unfilled(doc) == ["[X%]", "[N users]", "[N]"]


def test_finds_dollar_token():
    doc = make_resume()
    doc.summary = "Saved [$Y revenue] yearly"
    assert find_unfilled(doc) == ["[$Y revenue]"]


def test_ignores_index_and_empty_brackets():
    doc = make_resume()
    doc.summary = None
    doc.experience = [
        ExperienceEntry(company="A", role="B", bullets=[_bullet("Used arr[0], an empty [] pair, Acme [Remote] and Go [open source]")])
    ]
    assert find_unfilled(doc) == []
