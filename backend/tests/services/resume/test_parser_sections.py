"""Section, job, bullet and skill-group parsing on synthetic text (no real resumes)."""

import pytest

from app.services.resume.parser import DATE_RANGE_RE, _structure_from_text


def parse(text: str):
    return _structure_from_text(text.strip("\n"))


# ── Headings (finding 5) ─────────────────────────────────────────────────────

def test_combined_education_and_certifications_heading_is_not_glued_to_experience():
    doc = parse(
        """
Jane Doe
jane@example.com
EXPERIENCE
Engineer | Acme Corp, Austin, TX | Jan 2020 - Present
• Built APIs.
EDUCATION & CERTIFICATIONS
BS Computer Science | State University | 2012-2016
AWS Certified Developer | Amazon Web Services | 2021
"""
    )

    assert [e.bullets[0].text for e in doc.experience] == ["Built APIs."]
    assert len(doc.experience[0].bullets) == 1
    assert [e.school for e in doc.education] == ["State University"]
    assert doc.certifications == ["AWS Certified Developer | Amazon Web Services | 2021"]


@pytest.mark.parametrize("heading", ["Work History", "WORK HISTORY", "Employment History", "Professional Experience"])
def test_experience_heading_variants_start_the_section(heading):
    doc = parse(f"Jane Doe\n{heading}\nEngineer | Acme | 2020-2022\n• Did things.\n")

    assert len(doc.experience) == 1
    assert doc.experience[0].bullets[0].text == "Did things."


@pytest.mark.parametrize("heading", ["Skills & Tools", "SKILLS AND TOOLS", "Technical Skills", "Skills and Technologies"])
def test_skills_heading_variants_start_the_section(heading):
    doc = parse(f"Jane Doe\nEXPERIENCE\nEngineer | Acme | 2020-2022\n• Did things.\n{heading}\nPython, Go\n")

    assert doc.skills.hard == ["Python", "Go"]
    assert [b.text for b in doc.experience[0].bullets] == ["Did things."]


def test_inline_skills_content_after_the_colon_is_kept():
    doc = parse("Jane Doe\nSkills: Python, Go\nEDUCATION\nBS CS | State U | 2012-2016\n")

    assert doc.skills.hard == ["Python", "Go"]
    assert len(doc.education) == 1


def test_unknown_sections_do_not_glue_onto_the_previous_bullet():
    doc = parse(
        """
Jane Doe
EXPERIENCE
Engineer | Acme | 2020-2022
• Built APIs for payments.
AWARDS
Employee of the year 2021
"""
    )

    assert [b.text for b in doc.experience[0].bullets] == ["Built APIs for payments."]


def test_sentence_starting_with_a_section_word_is_not_a_heading():
    doc = parse("Jane Doe\nEXPERIENCE\nEngineer | Acme | 2020-2022\n• Experience building APIs at scale.\n")

    assert doc.experience[0].bullets[0].text == "Experience building APIs at scale."


def test_technologies_line_under_a_job_does_not_start_a_skills_section():
    doc = parse(
        """
Jane Doe
EXPERIENCE
Engineer | Acme | 2020-2022
• Built APIs.
Technologies: Python, AWS
Developer | Globex | 2018-2020
• Built billing.
EDUCATION
BS CS | State U | 2012-2016
"""
    )

    assert [(e.role, e.company) for e in doc.experience] == [("Engineer", "Acme"), ("Developer", "Globex")]
    assert doc.skills.hard == []
    assert len(doc.education) == 1


def test_technologies_line_under_a_project_stays_in_the_project():
    doc = parse("Jane Doe\nPROJECTS\nParser | Python\n• Parsed files.\nTechnologies: React, Node\n• More.\n")

    assert doc.skills.hard == []
    assert len(doc.projects) == 1


def test_standalone_technologies_heading_still_starts_skills():
    doc = parse("Jane Doe\nTechnologies\nPython, Go\n")

    assert doc.skills.hard == ["Python", "Go"]


def test_a_short_plain_line_is_not_stolen_as_the_next_jobs_role():
    doc = parse(
        """
Jane Doe
EXPERIENCE
Engineer | Acme | 2020-2022
Built APIs
Globex 2017-2019
• Built billing.
"""
    )

    assert [e.company for e in doc.experience] == ["Acme", "Globex"]
    assert [b.text for b in doc.experience[0].bullets] == ["Built APIs"]
    assert doc.experience[1].role == "Unknown"


# ── Jobs and dates (finding 6) ───────────────────────────────────────────────

@pytest.mark.parametrize(
    "line,dates",
    [
        ("Engineer | Acme | 01/2020 - 03/2022", "01/2020 - 03/2022"),
        ("Engineer | Acme | Jan 2020 to Present", "Jan 2020 to Present"),
        ("Engineer | Acme | 2020 - Current", "2020 - Current"),
        ("Engineer | Acme | March 2019 – Mar 2021", "March 2019 – Mar 2021"),
    ],
)
def test_date_range_formats(line, dates):
    doc = parse(f"Jane Doe\nEXPERIENCE\n{line}\n• Did things.\n")

    assert len(doc.experience) == 1
    assert doc.experience[0].dates == dates
    assert doc.experience[0].company == "Acme"


def test_date_range_regex_still_supports_fullmatch_for_linkedin_review():
    match = DATE_RANGE_RE.fullmatch("Jan 2020 - Present")

    assert match is not None and match["dates"] == "Jan 2020 - Present"


def test_job_lines_without_pipe_or_at_are_still_jobs():
    doc = parse(
        """
Jane Doe
EXPERIENCE
Acme Corp — Senior Engineer, Jan 2020 – Present
• Led the platform team.
Globex, Backend Developer 2017-2019
• Built billing.
"""
    )

    assert [(e.role, e.company) for e in doc.experience] == [
        ("Senior Engineer", "Acme Corp"),
        ("Backend Developer", "Globex"),
    ]


def test_role_company_and_dates_on_separate_lines():
    doc = parse(
        """
Jane Doe
EXPERIENCE
Senior Engineer
Acme Corp
Jan 2020 - Present
• Led the platform team.
Engineer
Globex
2017 - 2019
• Built billing.
"""
    )

    assert [(e.role, e.company, e.dates) for e in doc.experience] == [
        ("Senior Engineer", "Acme Corp", "Jan 2020 - Present"),
        ("Engineer", "Globex", "2017 - 2019"),
    ]
    assert [len(e.bullets) for e in doc.experience] == [1, 1]


def test_company_first_then_role_then_dates_uses_role_words_to_decide():
    doc = parse("Jane Doe\nEXPERIENCE\nExample Labs\nEngineer\n2020-2024\nBuilt a parser.\n")

    assert (doc.experience[0].role, doc.experience[0].company) == ("Engineer", "Example Labs")


def test_empty_parentheses_left_by_date_removal_are_dropped_from_company():
    doc = parse("Jane Doe\nEXPERIENCE\nSWE at Acme (2022-2024)\n- Built APIs.\n")

    assert (doc.experience[0].role, doc.experience[0].company) == ("SWE", "Acme")


# ── Bullets, projects, certifications, header (finding 7) ───────────────────

@pytest.mark.parametrize("marker", ["•", "●", "▪", "■", "➢", "➤", "–", "-", "*", "", "", "○"])
def test_wide_set_of_bullet_markers(marker):
    doc = parse(f"Jane Doe\nEXPERIENCE\nEngineer | Acme | 2020-2022\n{marker} Built APIs.\n{marker} Fixed bugs.\n")

    assert [b.text for b in doc.experience[0].bullets] == ["Built APIs.", "Fixed bugs."]


def test_first_non_bullet_line_under_a_job_is_kept_as_a_bullet():
    doc = parse("Jane Doe\nEXPERIENCE\nEngineer | Acme | 2020-2022\nOwned the billing platform.\n")

    assert [b.text for b in doc.experience[0].bullets] == ["Owned the billing platform."]


def test_wrapped_bullet_lines_are_joined_but_a_new_sentence_starts_a_new_bullet():
    doc = parse(
        """
Jane Doe
EXPERIENCE
Engineer | Acme | 2020-2022
• Built payment APIs used by
many internal teams.
Reduced latency by 40%.
"""
    )

    assert [b.text for b in doc.experience[0].bullets] == [
        "Built payment APIs used by many internal teams.",
        "Reduced latency by 40%.",
    ]


def test_new_project_on_a_pipe_line_after_a_sentence_ending_bullet():
    doc = parse(
        """
Jane Doe
PROJECTS
Resume Parser | Python, FastAPI
• Parsed PDF and DOCX resumes.
Job Tracker | React, Node
• Tracked applications.
"""
    )

    assert [(p.name, len(p.bullets)) for p in doc.projects] == [
        ("Resume Parser | Python, FastAPI", 1),
        ("Job Tracker | React, Node", 1),
    ]


def test_unbulleted_description_under_a_project_title_is_a_bullet_not_a_project():
    doc = parse(
        """
Jane Doe
PROJECTS
CLI Tool
Built a CLI to batch thousands of files for many different users.
• Added shell completion.
"""
    )

    assert [(p.name, [b.text for b in p.bullets]) for p in doc.projects] == [
        ("CLI Tool", ["Built a CLI to batch thousands of files for many different users.", "Added shell completion."]),
    ]


def test_one_certification_per_line():
    doc = parse(
        """
Jane Doe
CERTIFICATIONS
AWS Certified Developer
Google Cloud Professional Engineer
Certified Kubernetes Administrator
"""
    )

    assert doc.certifications == [
        "AWS Certified Developer",
        "Google Cloud Professional Engineer",
        "Certified Kubernetes Administrator",
    ]


def test_relevant_coursework_is_not_an_education_entry():
    doc = parse(
        """
Jane Doe
EDUCATION
BS Computer Science | State University | 2012-2016
Relevant Coursework: Algorithms, Data Structures,
Operating Systems
GPA: 3.8
"""
    )

    assert [(e.school, e.gpa) for e in doc.education] == [("State University", "3.8")]


def test_header_name_is_split_from_email_and_phone_on_one_line():
    doc = parse("Jane Doe | jane@example.com | +1 555 0100\nSUMMARY\nBackend engineer.\n")

    assert doc.contact.name == "Jane Doe"
    assert doc.contact.email == "jane@example.com"


def test_header_name_before_an_email_without_a_pipe():
    doc = parse("Jane Doe jane@example.com\nSUMMARY\nBackend engineer.\n")

    assert doc.contact.name == "Jane Doe"


# ── Skill groups (finding 9) ─────────────────────────────────────────────────

def test_labelled_skill_groups_are_kept_and_flattened_into_hard():
    doc = parse(
        """
Jane Doe
SKILLS
Languages: Python, TypeScript
Cloud & Data: AWS (S3, Lambda), PostgreSQL
"""
    )

    assert [(g.label, g.items) for g in doc.skills.groups] == [
        ("Languages", ["Python", "TypeScript"]),
        ("Cloud & Data", ["AWS (S3, Lambda)", "PostgreSQL"]),
    ]
    assert doc.skills.hard == ["Python", "TypeScript", "AWS (S3, Lambda)", "PostgreSQL"]


def test_wrapped_skill_items_are_not_split():
    doc = parse(
        """
Jane Doe
SKILLS
Python, Go, Rust, TypeScript, Kotlin, Swift, Ruby, Scala, Elixir, Anthropic
API, PostgreSQL
"""
    )

    assert doc.skills.hard[-2:] == ["Anthropic API", "PostgreSQL"]
    assert "Anthropic" not in doc.skills.hard


def test_wrapped_group_continuation_stays_in_its_group():
    doc = parse(
        """
Jane Doe
SKILLS
Languages: Python, Go,
Rust
Tools: Docker
"""
    )

    assert [(g.label, g.items) for g in doc.skills.groups] == [
        ("Languages", ["Python", "Go", "Rust"]),
        ("Tools", ["Docker"]),
    ]


def test_standalone_sub_headings_inside_skills_do_not_end_the_section():
    doc = parse(
        """
Jane Doe
SKILLS
Languages
Python, Go
Tools
Docker, Git
EXPERIENCE
Engineer | Acme | 2020-2022
• Built.
"""
    )

    assert "Python" in doc.skills.hard and "Docker" in doc.skills.hard
    assert len(doc.experience) == 1


def test_languages_section_after_education_is_still_not_skills():
    doc = parse(
        """
Jane Doe
SKILLS
Python, Go
EDUCATION
BS CS | State U | 2012-2016
LANGUAGES
English, Hindi
"""
    )

    assert doc.skills.hard == ["Python", "Go"]
    assert [e.school for e in doc.education] == ["State U"]


def test_skill_level_lines_keep_the_skill_names():
    doc = parse("Jane Doe\nSKILLS\nPython: Advanced\nSQL: Intermediate\nGo: Beginner\n")

    assert doc.skills.hard == ["Python: Advanced", "SQL: Intermediate", "Go: Beginner"]
    assert doc.skills.groups == []


def test_one_skill_per_line_lists_stay_separate():
    doc = parse("Jane Doe\nSKILLS\nPython\nSQL\nDocker\n")

    assert doc.skills.hard == ["Python", "SQL", "Docker"]
    assert doc.skills.groups == []


def test_skills_without_labels_have_no_groups():
    doc = parse("Jane Doe\nSKILLS\nPython, Go, Rust\n")

    assert doc.skills.groups == []
    assert doc.skills.hard == ["Python", "Go", "Rust"]
