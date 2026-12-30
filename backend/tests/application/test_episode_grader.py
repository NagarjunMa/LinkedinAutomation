import pytest

from app.application.episode.grader import grade_answer, has_feature
from app.application.episode.model import WORK_FAMILIES
from app.application.episode.packs import load_pack

# Vague and complete examples are taken from docs/research/research-1-seniority-rubrics.md section 3.
VAGUE = [
    ("problem_context", "The API was slow and needed improving."),
    ("problem_context", "Our PM asked us to rebuild the onboarding flow."),
    ("personal_contribution", "We redesigned the pipeline using Kafka and Spark."),
    ("personal_contribution", "I helped with the migration."),
    ("scope_and_scale", "A large-scale distributed system used across the company."),
    ("scope_and_scale", "Several teams depended on it."),
    ("key_decisions_and_tradeoffs", "We chose Kafka because it scales well."),
    ("key_decisions_and_tradeoffs", "We used DynamoDB."),
    ("hardest_problem", "We had some performance issues but fixed them."),
    ("hardest_problem", "Somebody pushed a bad config, and everything started failing."),
    ("outcome_and_evidence", "It improved performance significantly."),
    ("outcome_and_evidence", "Reduced latency by 40%."),
    ("outcome_and_evidence", "It's deployed."),
    ("reflection", "I'd communicate better."),
    ("alignment_and_influence", "I got buy-in from stakeholders."),
]
COMPLETE = [
    ("problem_context", "Support agents exported order data by hand each morning, about an hour each for 12 agents, "
                        "because the admin tool had no bulk query."),
    ("personal_contribution", "I was one of four backend engineers. I wrote the consumer service in Go and the "
                              "dead-letter handling; a teammate owned the producer side and the schema registry."),
    ("scope_and_scale", "Just me, over about ten weekends; 300 people installed it and around 40 use it weekly."),
    ("key_decisions_and_tradeoffs", "I chose SQS over Kafka. We needed at-least-once delivery for about 200 messages a "
                                    "second and nobody on the team had run Kafka. The cost was no replay, so I added an "
                                    "S3 archive of raw events."),
    ("hardest_problem", "Two days after launch the queue depth alarm fired. I saw in the consumer logs that one tenant's "
                        "messages were retrying forever; a malformed date failed parsing and we had no dead-letter queue."),
    ("outcome_and_evidence", "p95 on the search endpoint went from about 1.9 s to 600 ms, read from the Datadog APM "
                             "dashboard over the two weeks before and after."),
    ("outcome_and_evidence", "I didn't measure load time. What I can say is that 14 of the 20 students in the club used "
                             "it for the spring schedule, counted from sign-ins."),
    ("reflection", "I'd have load-tested with production-shaped data before cutover. Our synthetic data had no large "
                   "tenants, which is exactly what broke."),
    ("alignment_and_influence", "The data platform team wanted us on their ingestion service; we wanted direct writes. "
                                "I wrote a two-page comparison with latency numbers from a prototype."),
]


@pytest.mark.parametrize("slot, text", VAGUE)
def test_vague_answers_are_graded_vague_with_a_reason(slot, text):
    result = grade_answer(load_pack("software"), slot, text)
    assert result.grade == "vague"
    assert result.reasons and result.probes


@pytest.mark.parametrize("slot, text", COMPLETE)
def test_specific_answers_are_graded_complete(slot, text):
    assert grade_answer(load_pack("software"), slot, text).grade == "complete"


@pytest.mark.parametrize("text", ["", "   ", "n/a", "Nothing.", "I don't know", "skip"])
def test_blank_or_dismissive_answers_are_empty(text):
    assert grade_answer(load_pack("software"), "reflection", text).grade == "empty"


def test_a_percentage_without_baseline_or_source_asks_for_both():
    result = grade_answer(load_pack("software"), "outcome_and_evidence", "Reduced latency by 40%.")
    assert result.reasons == ("core.number_no_baseline", "core.number_no_source")
    assert result.probes == ("baseline", "source")


def test_family_rules_fire_before_core_rules():
    data = grade_answer(load_pack("data"), "personal_contribution", "Built ETL pipelines using Airflow, Spark and Snowflake.")
    assert data.reasons[:2] == ("data.tool_list", "data.built_pipelines")
    assert data.probes[0] == "data.personal_contribution.3"

    chain = grade_answer(load_pack("supply_chain"), "outcome_and_evidence",
                         "We negotiated down from the quoted price and secured savings of $2M.")
    assert chain.reasons[:2] == ("supply_chain.avoidance_as_saving", "supply_chain.unrealised_saving")


def test_a_manager_must_say_what_they_could_decide():
    pack = load_pack("project_management")
    vague = grade_answer(pack, "personal_contribution", "I managed cross-functional stakeholders to deliver the project.")
    assert "missing:authority" in vague.reasons
    complete = grade_answer(pack, "personal_contribution", (
        "I was the only project manager, reporting to the operations director. I wrote the plan and the cutover "
        "runbook, ran the weekly steering meeting, and owned the budget forecast. I could approve changes up to "
        "$10,000; anything above went to the director."))
    assert complete.grade == "complete"


def test_on_time_and_under_budget_is_not_an_outcome():
    result = grade_answer(load_pack("construction_management"), "outcome_and_evidence", "Delivered on time and under budget.")
    assert result.reasons[0] == "construction_management.on_time_under_budget"
    assert result.probes[0] == "construction_management.outcome_and_evidence.1"


@pytest.mark.parametrize("family", WORK_FAMILIES)
def test_every_rule_names_a_feature_the_grader_knows(family):
    pack = load_pack(family)
    for tell in pack.tells:
        if tell.unless:
            has_feature(tell.unless, "text")
    for needs in pack.needs.values():
        for need in needs:
            has_feature(need.feature, "text")


def test_a_hostile_100kb_answer_grades_quickly_and_keeps_the_baseline_tell():
    import time

    pack = load_pack("software")
    started = time.perf_counter()
    grade_answer(pack, "outcome_and_evidence", "1 " + "from " * 20000)
    assert time.perf_counter() - started < 1.0
    assert has_feature("baseline", "p95 went from 900 ms to 300 ms")
    result = grade_answer(pack, "outcome_and_evidence", "p95 went from 900 ms to 300 ms")
    assert "missing:baseline" not in result.reasons


def test_the_answer_cap_is_applied_before_matching():
    from app.application.episode.grader import MAX_ANSWER_CHARS

    pack = load_pack("software")
    # An empty-pattern phrase that only appears after the cap must not make the answer empty.
    text = "x " * MAX_ANSWER_CHARS + "skip"
    assert grade_answer(pack, "personal_contribution", text).grade != "empty"


def test_curly_apostrophes_grade_like_straight_ones_for_reflection():
    pack = load_pack("software")
    sentence = "I wouldn{}t change anything about how it went and it was fine really overall yes"
    assert grade_answer(pack, "reflection", sentence.format("’")) == grade_answer(pack, "reflection", sentence.format("'"))


def test_curly_apostrophes_grade_like_straight_ones_for_decisions():
    pack = load_pack("software")
    sentence = "I chose Postgres and we didn{}t pick Mongo, cost was slower writes"
    got = grade_answer(pack, "key_decisions_and_tradeoffs", sentence.format("’"))
    assert got == grade_answer(pack, "key_decisions_and_tradeoffs", sentence.format("'"))
