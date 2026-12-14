"""Tailor drops what it cannot verify, keeps the rest, and says why when nothing survives."""
import os

os.environ.setdefault("OPENAI_API_KEY", "test")

import pytest

from app.core.openai_client import ModelRuntime
from app.schemas.jd import (
    BulletDiff,
    BulletOption,
    BulletPlaceholder,
    DiffPlan,
    JDExtraction,
    Requirement,
    SkillsReorder,
    SummaryRewrite,
)
from app.services.jd.tailor import generate_bullet_options, tailor_resume_to_jd
from app.services.resume.hallucination_guard import HallucinationError
from tests.core.test_model_manifests import fake_provider, plan_fixture, response
from tests.fixtures.resume_doc_json import make_resume

SAFE = "Cut p99 latency 38% by rewriting the auth path."
INVENTED_NUMBER = "Cut p99 latency 90% by rewriting the auth path."
INVENTED_SKILL = "Cut p99 latency 38% by rewriting the auth path on Kubernetes."


def jd(*must_have: str) -> JDExtraction:
    return JDExtraction(
        must_have=[Requirement(skill=s, evidence_from_jd=s, type="technical") for s in must_have],
        good_to_have=[], seniority="senior", primary_role_category="SWE", country_hint="US",
    )


def runtime_for(plan: DiffPlan | BulletDiff):
    client, call = fake_provider(response(parsed=plan))
    return ModelRuntime(client_factory=lambda: client), call


def option(option_id: str, text: str, **kwargs) -> BulletOption:
    return BulletOption(option_id=option_id, text=text, reason=f"{option_id} reason", **kwargs)


def diff(bullet_id: str = "b1", *, new: str, options: list[BulletOption]) -> BulletDiff:
    return BulletDiff(bullet_id=bullet_id, old="ignored", new=new, reason="why", options=options)


def safe_bullet() -> BulletDiff:
    return diff("b1", new=SAFE, options=[option("conservative", SAFE)])


def plan(*bullets: BulletDiff, **kwargs) -> DiffPlan:
    base = plan_fixture()
    base.bullets = list(bullets)
    for key, value in kwargs.items():
        setattr(base, key, value)
    return base


# --- Finding 14: one bad option does not fail the analysis ----------------------------

@pytest.mark.asyncio
async def test_failing_option_is_dropped_and_the_rest_are_kept():
    proposal = diff(new=SAFE, options=[
        option("conservative", SAFE),
        option("impact", INVENTED_NUMBER),
        option("keyword", INVENTED_SKILL),
    ])
    runtime, _ = runtime_for(plan(proposal))

    result = await tailor_resume_to_jd(make_resume(), jd("Kubernetes"), runtime=runtime)

    assert [o.option_id for o in result.bullets[0].options] == ["conservative"]
    assert result.bullets[0].new == SAFE


@pytest.mark.asyncio
async def test_recommended_text_moves_to_a_surviving_option_when_it_fails():
    proposal = diff(new=INVENTED_NUMBER, options=[
        option("impact", INVENTED_NUMBER),
        option("conservative", SAFE, placeholders=[BulletPlaceholder(token="[X%]", what="gain")]),
    ])
    runtime, _ = runtime_for(plan(proposal))

    result = await tailor_resume_to_jd(make_resume(), jd(), runtime=runtime)

    kept = result.bullets[0]
    assert kept.new == SAFE
    assert [o.option_id for o in kept.options] == ["conservative"]
    assert kept.placeholders == kept.options[0].placeholders
    assert kept.truth_check == kept.options[0].truth_check


@pytest.mark.asyncio
async def test_bullet_is_dropped_only_when_no_option_survives():
    bad = diff("b1", new=INVENTED_NUMBER, options=[option("impact", INVENTED_NUMBER)])
    good = diff("b2", new="Mentored 4 engineers; 3 promoted within 12 months.", options=[
        option("conservative", "Mentored 4 engineers; 3 promoted within 12 months."),
    ])
    runtime, _ = runtime_for(plan(bad, good))

    result = await tailor_resume_to_jd(make_resume(), jd(), runtime=runtime)

    assert [b.bullet_id for b in result.bullets] == ["b2"]


@pytest.mark.asyncio
async def test_unknown_bullet_id_is_dropped_not_fatal():
    ghost = diff("ghost", new=SAFE, options=[option("conservative", SAFE)])
    good = diff("b1", new=SAFE, options=[option("conservative", SAFE)])
    runtime, _ = runtime_for(plan(ghost, good))

    result = await tailor_resume_to_jd(make_resume(), jd(), runtime=runtime)

    assert [b.bullet_id for b in result.bullets] == ["b1"]


@pytest.mark.asyncio
async def test_repeated_bullet_in_the_plan_keeps_the_first():
    first = diff("b1", new=SAFE, options=[option("conservative", SAFE)])
    second = diff("b1", new=SAFE + " ", options=[option("conservative", SAFE + " ")])
    runtime, _ = runtime_for(plan(first, second))

    result = await tailor_resume_to_jd(make_resume(), jd(), runtime=runtime)

    assert len(result.bullets) == 1


@pytest.mark.asyncio
async def test_nothing_usable_raises_and_names_the_reason():
    proposal = diff(new=INVENTED_NUMBER, options=[option("impact", INVENTED_NUMBER)])
    runtime, _ = runtime_for(plan(proposal))

    with pytest.raises(HallucinationError) as caught:
        await tailor_resume_to_jd(make_resume(), jd(), runtime=runtime)

    assert caught.value.code == "fabricated_number"


@pytest.mark.asyncio
async def test_mixed_reasons_are_reported_distinctly():
    proposal = diff(new=INVENTED_NUMBER, options=[
        option("impact", INVENTED_NUMBER), option("keyword", INVENTED_SKILL),
    ])
    runtime, _ = runtime_for(plan(proposal))

    with pytest.raises(HallucinationError) as caught:
        await tailor_resume_to_jd(make_resume(), jd("Kubernetes"), runtime=runtime)

    assert caught.value.codes == ["fabricated_number", "unsupported_skill"]


@pytest.mark.asyncio
async def test_a_plan_with_no_proposals_is_returned_as_is():
    runtime, _ = runtime_for(plan())

    result = await tailor_resume_to_jd(make_resume(), jd(), runtime=runtime)

    assert result.bullets == []


@pytest.mark.asyncio
async def test_duplicate_source_bullet_ids_no_longer_block_tailoring():
    doc = make_resume()
    doc.projects[0].bullets[0].id = "b1"          # now collides with the experience bullet
    proposal = diff("b1~2", new="500+ GitHub stars.", options=[option("conservative", "500+ GitHub stars.")])
    runtime, call = runtime_for(plan(proposal))

    result = await tailor_resume_to_jd(doc, jd(), runtime=runtime)

    call.assert_awaited_once()
    assert result.bullets[0].bullet_id == "b1~2"
    assert result.bullets[0].old == "500+ GitHub stars."
    assert {s.bullet_id for s in result.bullet_fit} == {"b1", "b1~2", "b2"}


@pytest.mark.asyncio
async def test_options_regeneration_drops_failing_options_and_keeps_survivors():
    proposal = diff(new=SAFE, options=[option("conservative", SAFE), option("impact", INVENTED_NUMBER)])
    runtime, _ = runtime_for(proposal)
    doc = make_resume()

    result = await generate_bullet_options(
        doc=doc, jd=jd(), bullet_id="b1", original=doc.experience[0].bullets[0].text, runtime=runtime,
    )

    assert [o.option_id for o in result.options] == ["conservative"]


@pytest.mark.asyncio
async def test_options_regeneration_raises_when_none_survive():
    proposal = diff(new=INVENTED_NUMBER, options=[option("impact", INVENTED_NUMBER)])
    runtime, _ = runtime_for(proposal)
    doc = make_resume()

    with pytest.raises(HallucinationError):
        await generate_bullet_options(
            doc=doc, jd=jd(), bullet_id="b1", original=doc.experience[0].bullets[0].text, runtime=runtime,
        )


# --- Finding 16: seniority inflation is a rejected option ------------------------------

@pytest.mark.asyncio
async def test_unearned_seniority_option_is_dropped():
    doc = make_resume()
    doc.experience[0].role = "Software Engineer"
    inflated = "Cut p99 latency 38% as a Staff Engineer by rewriting the auth path."
    proposal = diff(new=inflated, options=[option("impact", inflated), option("conservative", SAFE)])
    runtime, _ = runtime_for(plan(proposal))

    result = await tailor_resume_to_jd(doc, jd(), runtime=runtime)

    assert [o.option_id for o in result.bullets[0].options] == ["conservative"]


# --- Finding 2: skills reorder and summary are checked before they are offered ---------

@pytest.mark.asyncio
async def test_skills_reorder_keeps_only_skills_already_on_the_resume_and_never_drops_one():
    proposal = plan(safe_bullet(), skills_reorder=SkillsReorder(
        new_order=["AWS", "Kubernetes", "python", "AWS", "Terraform"], rationale="JD match",
    ))
    runtime, _ = runtime_for(proposal)

    result = await tailor_resume_to_jd(make_resume(), jd(), runtime=runtime)

    assert result.skills_reorder.new_order == ["AWS", "Python", "Postgres"]


@pytest.mark.asyncio
async def test_skills_reorder_that_changes_nothing_is_not_offered():
    proposal = plan(safe_bullet(), skills_reorder=SkillsReorder(new_order=["Python", "Postgres", "AWS"], rationale="same"))
    runtime, _ = runtime_for(proposal)

    result = await tailor_resume_to_jd(make_resume(), jd(), runtime=runtime)

    assert result.skills_reorder is None


@pytest.mark.asyncio
async def test_skills_reorder_with_only_invented_skills_is_not_offered():
    proposal = plan(safe_bullet(), skills_reorder=SkillsReorder(new_order=["Kubernetes", "Terraform"], rationale="JD"))
    runtime, _ = runtime_for(proposal)

    result = await tailor_resume_to_jd(make_resume(), jd(), runtime=runtime)

    assert result.skills_reorder is None


@pytest.mark.asyncio
async def test_summary_with_an_invented_number_is_not_offered():
    proposal = plan(safe_bullet(), summary_rewrite=SummaryRewrite(old=None, new="SWE who grew revenue 300%.", reason="JD"))
    runtime, _ = runtime_for(proposal)

    result = await tailor_resume_to_jd(make_resume(), jd(), runtime=runtime)

    assert result.summary_rewrite is None


@pytest.mark.asyncio
async def test_summary_keeps_numbers_the_resume_has_and_uses_the_stored_old_text():
    proposal = plan(safe_bullet(), summary_rewrite=SummaryRewrite(
        old="made-up original", new="SWE with 5 years building distributed systems on AWS.", reason="JD",
    ))
    runtime, _ = runtime_for(proposal)
    doc = make_resume()

    result = await tailor_resume_to_jd(doc, jd(), runtime=runtime)

    assert result.summary_rewrite.new == "SWE with 5 years building distributed systems on AWS."
    assert result.summary_rewrite.old == doc.summary


@pytest.mark.asyncio
async def test_summary_with_unearned_seniority_is_not_offered():
    doc = make_resume()
    doc.experience[0].role = "Software Engineer"
    proposal = plan(safe_bullet(), summary_rewrite=SummaryRewrite(old=None, new="Principal Engineer building systems.", reason="JD"))
    runtime, _ = runtime_for(proposal)

    result = await tailor_resume_to_jd(doc, jd(), runtime=runtime)

    assert result.summary_rewrite is None


@pytest.mark.asyncio
async def test_plan_with_only_failing_summary_and_skills_is_reported_as_rejected():
    proposal = plan(
        summary_rewrite=SummaryRewrite(old=None, new="SWE who grew revenue 300%.", reason="JD"),
        skills_reorder=SkillsReorder(new_order=["Kubernetes"], rationale="JD"),
    )
    runtime, _ = runtime_for(proposal)

    with pytest.raises(HallucinationError):
        await tailor_resume_to_jd(make_resume(), jd(), runtime=runtime)


@pytest.mark.asyncio
async def test_a_failed_first_copy_does_not_hide_a_valid_repeat():
    bad = diff("b1", new=INVENTED_NUMBER, options=[option("impact", INVENTED_NUMBER)])
    good = diff("b1", new=SAFE, options=[option("conservative", SAFE)])
    runtime, _ = runtime_for(plan(bad, good))

    result = await tailor_resume_to_jd(make_resume(), jd(), runtime=runtime)

    assert [b.new for b in result.bullets] == [SAFE]
