# Evaluator Recruiter and Hiring-Manager Prompt Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the resume evaluator judge a resume as both a recruiter and a hiring manager, on an anchored score scale, using the target's seniority, location and job description when they exist.

**Architecture:** One model call, as today. `evaluate_resume` gains three optional keyword arguments that render into a new `{target_context}` block of the user message; the system prompt is rewritten around two reading lenses and score anchors. `ResumeApplicationService.evaluate` passes the values from the saved career target. The response schema, database and frontend do not change.

**Tech Stack:** Python 3.11, FastAPI, Pydantic v2, OpenAI SDK 1.109 (`beta.chat.completions.parse`), pytest + respx, syrupy golden snapshots.

**Spec:** `docs/superpowers/specs/2026-12-16-evaluator-recruiter-hiring-manager-prompt-design.md`

**Branch:** `feature/evaluator-recruiter-hiring-manager-prompt` (already created from `main`; holds the uncommitted golden baseline `backend/tests/golden/__snapshots__/test_evaluator_golden.ambr`).

## Rules that bind every task

- Repo rules in `CLAUDE.md`: **owner approval before every commit and push**; never merge or deploy. Each "Commit" step below means "ask the owner, then commit". The owner may prefer one commit at the end.
- Owner global rules in `~/.claude/AGENTS.md`: no AI attribution in commits or PRs; PR body is Summary / Risk / Verification / Notes only.
- Real OpenAI calls cost money. Task 6 needs the owner's explicit approval for that run. No other task calls OpenAI.
- Never use a real person's resume. All fixtures are the synthetic files in `backend/tests/fixtures/resumes/`.
- Run commands from `backend/` with the dev environment: prefix with `.venv-dev/bin/` or put it on `PATH`.
- Do not edit `rewriter.py`, `extractor.py`, `tailor.py`, any schema, any migration or any frontend file.

## File map

| File | Responsibility | Change |
| --- | --- | --- |
| `backend/app/services/resume/evaluator.py` | Prompt text, user-message assembly, the model call | Modify |
| `backend/app/application/resume_service.py` | Evaluation workflow: charge, file check, model call, save | Modify `evaluate()` only |
| `backend/app/core/openai_client.py` | Model manifests (prompt version and hash) | Modify the evaluator hash and version |
| `backend/tests/services/resume/test_evaluator.py` | Evaluator unit tests | Modify and add |
| `backend/tests/core/test_model_manifests.py` | Locks prompt hash, version and outgoing message | Modify the evaluator case |
| `backend/tests/application/test_resume_evaluate_target_context.py` | Service passes target context | Create |
| `backend/tests/golden/__snapshots__/test_evaluator_golden.ambr` | Golden snapshots | Commit baseline, then regenerate |
| `docs/model-manifests.md` | Record of prompt versions | Modify |

---

### Task 1: Commit the baseline, spec and plan

**Files:**
- Add: `backend/tests/golden/__snapshots__/test_evaluator_golden.ambr`
- Add: `docs/superpowers/specs/2026-12-16-evaluator-recruiter-hiring-manager-prompt-design.md`
- Add: `docs/superpowers/plans/2026-12-16-evaluator-recruiter-hiring-manager-prompt.md`

- [ ] **Step 1: Confirm the branch and the baseline file**

Run from the repo root:

```bash
git status -sb
grep -c "^# name:" backend/tests/golden/__snapshots__/test_evaluator_golden.ambr
```

Expected: branch `feature/evaluator-recruiter-hiring-manager-prompt`; the count is `10`.

- [ ] **Step 2: Confirm the golden tests are skipped in the normal suite**

```bash
cd backend && .venv-dev/bin/python -m pytest tests/golden -q -o addopts=
```

Expected: `10 skipped`. Committed snapshots must not make the normal gate call OpenAI.

- [ ] **Step 3: Commit (owner approval first)**

```bash
git add backend/tests/golden/__snapshots__/test_evaluator_golden.ambr \
  docs/superpowers/specs/2026-12-16-evaluator-recruiter-hiring-manager-prompt-design.md \
  docs/superpowers/plans/2026-12-16-evaluator-recruiter-hiring-manager-prompt.md
git commit -m "test(golden): record the evaluator baseline for prompt version 2

Snapshots from a 2026-12-14 run of the ten synthetic resumes on
gpt-4o-2024-08-06 with evaluator prompt version 2, plus the design and plan
for the recruiter and hiring-manager prompt rewrite."
```

---

### Task 2: Target context in the user message

**Files:**
- Modify: `backend/app/services/resume/evaluator.py`
- Modify: `backend/app/core/openai_client.py` (evaluator hash)
- Modify: `backend/tests/core/test_model_manifests.py:60-64`
- Test: `backend/tests/services/resume/test_evaluator.py`

- [ ] **Step 1: Write the failing tests**

Append to `backend/tests/services/resume/test_evaluator.py`:

```python
def _capture_user_prompt(captured):
    mock_payload = {
        "id": "x", "object": "chat.completion", "created": 0, "model": "gpt-4o-2024-08-06",
        "choices": [{"index": 0, "finish_reason": "stop",
                     "message": {"role": "assistant", "content": json.dumps(evaluation_content())}}],
        "usage": {"prompt_tokens": 100, "completion_tokens": 50, "total_tokens": 150},
    }

    def handler(request: httpx.Request) -> httpx.Response:
        captured.append(json.loads(request.content)["messages"][1]["content"])
        return httpx.Response(200, json=mock_payload)

    respx.route(url=OPENAI_URL).mock(side_effect=handler)


@pytest.mark.asyncio
@respx.mock
async def test_target_context_is_sent_when_the_target_has_it():
    captured = []
    _capture_user_prompt(captured)

    await evaluate_resume(make_doc(), target_role="Backend Engineer", seniority="Senior",
                          location="Bengaluru", job_description="Must have Python and Postgres.")

    prompt = captured[0]
    assert "Target role: Backend Engineer" in prompt
    assert "Seniority: Senior" in prompt
    assert "Location: Bengaluru" in prompt
    assert "Job description:\nMust have Python and Postgres." in prompt
    assert "not provided" not in prompt


@pytest.mark.asyncio
@respx.mock
async def test_a_role_only_evaluation_asks_the_model_to_infer_the_level():
    captured = []
    _capture_user_prompt(captured)

    await evaluate_resume(make_doc(), target_role="SWE")

    prompt = captured[0]
    assert "Seniority: not provided. Infer the level from the resume and state it in score_explanation." in prompt
    assert "Job description:" not in prompt
    assert "Location:" not in prompt


@pytest.mark.asyncio
@respx.mock
async def test_blank_context_values_are_left_out():
    captured = []
    _capture_user_prompt(captured)

    await evaluate_resume(make_doc(), target_role="SWE", seniority="Senior", location="  ", job_description="")

    prompt = captured[0]
    assert "Seniority: Senior" in prompt
    assert "Location:" not in prompt
    assert "Job description:" not in prompt


@pytest.mark.asyncio
@respx.mock
async def test_a_long_job_description_is_cut_to_the_limit():
    from app.services.resume.evaluator import MAX_EVALUATOR_JD_CHARS
    captured = []
    _capture_user_prompt(captured)

    await evaluate_resume(make_doc(), target_role="SWE", seniority="Senior",
                          job_description="J" * (MAX_EVALUATOR_JD_CHARS + 500) + "TAIL-MARKER")

    prompt = captured[0]
    assert "J" * MAX_EVALUATOR_JD_CHARS in prompt
    assert "J" * (MAX_EVALUATOR_JD_CHARS + 1) not in prompt
    assert "TAIL-MARKER" not in prompt
```

- [ ] **Step 2: Run the tests to verify they fail**

```bash
cd backend && .venv-dev/bin/python -m pytest tests/services/resume/test_evaluator.py -q -o addopts= -k "target_context or role_only or blank_context or long_job"
```

Expected: 4 failed. The first fails with `TypeError: evaluate_resume() got an unexpected keyword argument 'seniority'`.

- [ ] **Step 3: Implement the context block**

In `backend/app/services/resume/evaluator.py`, change the start of `USER_PROMPT_TEMPLATE` from

```python
USER_PROMPT_TEMPLATE = """Target role: {target_role}

Structured resume JSON:
```

to

```python
USER_PROMPT_TEMPLATE = """Target role: {target_role}
{target_context}

Structured resume JSON:
```

Add above `evaluate_resume`:

```python
# Bounds model input cost: enough for the requirements of a posting, not a document dump.
MAX_EVALUATOR_JD_CHARS = 6000
_LEVEL_NOT_PROVIDED = "Seniority: not provided. Infer the level from the resume and state it in score_explanation."


def _target_context(seniority: str | None, location: str | None, job_description: str | None) -> str:
    """Render what is known about the target beyond its role name."""
    seniority, location = (seniority or "").strip(), (location or "").strip()
    job_description = (job_description or "").strip()[:MAX_EVALUATOR_JD_CHARS]
    lines = [f"Seniority: {seniority}" if seniority else _LEVEL_NOT_PROVIDED]
    if location:
        lines.append(f"Location: {location}")
    if job_description:
        lines.append(f"Job description:\n{job_description}")
    return "\n".join(lines)
```

Change the signature and the message assembly of `evaluate_resume`:

```python
@retry_model_call()
async def evaluate_resume(
    doc: ResumeDocumentJSON,
    target_role: str,
    user_id: str | None = None,
    *,
    seniority: str | None = None,
    location: str | None = None,
    job_description: str | None = None,
    runtime: ModelRuntime | None = None,
) -> EvaluationReport:
    runtime = runtime or get_model_runtime()
    manifest = runtime.manifests["evaluator"]
    payload = doc.model_dump_json(exclude={"raw_text"})
    user_msg = USER_PROMPT_TEMPLATE.format(
        target_role=target_role,
        target_context=_target_context(seniority, location, job_description),
        resume_json=payload,
        raw_text=(doc.raw_text or "")[:12000],
    )
```

Leave the rest of the function unchanged.

- [ ] **Step 4: Run the new tests to verify they pass**

```bash
.venv-dev/bin/python -m pytest tests/services/resume/test_evaluator.py -q -o addopts=
```

Expected: all pass.

- [ ] **Step 5: Update the manifest test's expected message**

In `backend/tests/core/test_model_manifests.py`, the evaluator branch of `case()` builds the expected user message. Replace its `format` call:

```python
                evaluator.USER_PROMPT_TEMPLATE.format(
                    target_role="SWE", target_context=evaluator._LEVEL_NOT_PROVIDED,
                    resume_json=resume_json, raw_text=doc.raw_text[:12000],
                ),
```

- [ ] **Step 6: Recompute the evaluator prompt hash**

```bash
.venv-dev/bin/python -c "
import hashlib, json
from app.services.resume import evaluator as e
print(hashlib.sha256(json.dumps([e.SYSTEM_PROMPT, e.USER_PROMPT_TEMPLATE], ensure_ascii=False, separators=(',', ':')).encode()).hexdigest())"
```

In `backend/app/core/openai_client.py`, replace the evaluator hash `c2778f00e0be9bccec41c3330bb131893d7d1de6a80c632a33aedafa75346943` with the printed value. Do not change the version yet; Task 3 bumps it once for the whole prompt change.

- [ ] **Step 7: Run the manifest and evaluator tests**

```bash
.venv-dev/bin/python -m pytest tests/core/test_model_manifests.py tests/services/resume/test_evaluator.py -q -o addopts=
```

Expected: all pass.

- [ ] **Step 8: Commit (owner approval first)**

```bash
git add backend/app/services/resume/evaluator.py backend/app/core/openai_client.py \
  backend/tests/services/resume/test_evaluator.py backend/tests/core/test_model_manifests.py
git commit -m "feat(evaluator): accept seniority, location and job description for the target"
```

---

### Task 3: Rewrite the system prompt

**Files:**
- Modify: `backend/app/services/resume/evaluator.py` (`SYSTEM_PROMPT`)
- Modify: `backend/app/core/openai_client.py` (evaluator hash and version)
- Modify: `backend/tests/core/test_model_manifests.py:93`
- Test: `backend/tests/services/resume/test_evaluator.py`

- [ ] **Step 1: Write the failing test**

Append to `backend/tests/services/resume/test_evaluator.py`:

```python
def test_system_prompt_reads_as_recruiter_and_hiring_manager_on_an_anchored_scale():
    from app.services.resume.evaluator import SYSTEM_PROMPT

    # Both readers.
    assert "RECRUITER SCREEN" in SYSTEM_PROMPT
    assert "HIRING MANAGER READ" in SYSTEM_PROMPT
    assert "own contribution" in SYSTEM_PROMPT
    assert "Scope or title grows across roles" in SYSTEM_PROMPT
    # One scale for every model.
    for band in ("90-100", "75-89", "60-74", "40-59", "0-39"):
        assert band in SYSTEM_PROMPT
    assert '"ready" at 80 or above' in SYSTEM_PROMPT
    # Level-aware.
    assert "Junior or new graduate" in SYSTEM_PROMPT
    assert "Senior and above" in SYSTEM_PROMPT
    # Guards.
    assert "employer or school prestige" in SYSTEM_PROMPT
    assert "Do not penalise a two-page resume" in SYSTEM_PROMPT
    assert "Never invent metrics. Never fabricate facts." in SYSTEM_PROMPT
    # Unsupported rules are gone.
    assert "7-second" not in SYSTEM_PROMPT
    assert "keyword density" not in SYSTEM_PROMPT
```

- [ ] **Step 2: Run the test to verify it fails**

```bash
.venv-dev/bin/python -m pytest tests/services/resume/test_evaluator.py -q -o addopts= -k anchored_scale
```

Expected: FAIL on `assert "RECRUITER SCREEN" in SYSTEM_PROMPT`.

- [ ] **Step 3: Replace `SYSTEM_PROMPT`**

In `backend/app/services/resume/evaluator.py`, replace the whole `SYSTEM_PROMPT = """..."""` assignment with:

```python
SYSTEM_PROMPT = """You review resumes for technical roles in the US and Indian markets. Read each resume twice: first as a recruiter screening it against the target role, then as the hiring manager for that role reading it in detail. Be honest, specific and actionable. Judge only what is on the page.

RECRUITER SCREEN. Check:
- Required skills for the role (from the job description when one is given) appear inside experience or project bullets, not only in a skills list.
- Recent titles, employers and dates are easy to find and in reverse-chronological order.
- Layout is simple: single column, clear headings, no dense paragraphs.
- Writing is clean: no typos; consistent tense, punctuation and date formats.
- Accomplishments state an action and a measurable result with a baseline, not duties.
- The strongest evidence sits in the top third of the first page.

HIRING MANAGER READ. Check:
- The candidate's own contribution is distinguishable from the team's.
- Scale is stated: users, requests, data volume, team size, revenue or cost.
- The bullet says how the result was achieved. Google's XYZ formula is the model: "Accomplished [X] as measured by [Y], by doing [Z]".
- Technologies are named in the bullets where they were used.
- Scope or title grows across roles, and total years are clear from the dates.
- Links (repository, portfolio, publication) are present with context when the role benefits from them.

LEVEL. Judge against the stated seniority. When it is not provided, infer the level from the resume and say which level you assumed.
- Junior or new graduate: internships, projects, education and evidence of problem solving carry the weight. Do not demand organisation-wide scope.
- Mid: independent delivery and measurable outcomes.
- Senior and above: scope, technical judgment, leadership and cross-team impact.

For EVERY bullet, decide if it has issues. Flag with severity:
- "critical": vague, responsibility-only, weak verb, or unclear outcome
- "warning": acceptable but could be stronger, more measurable, or clearer about ownership or scale
- "info": already strong

Categories: quantification | verb | structure | clarity | redundancy | ats
Use "clarity" for unclear ownership, missing scale, and generic wording that could describe any candidate.

Never invent metrics. Never fabricate facts.
Raw ATS text is the ground truth when structured JSON is incomplete.
Do not automatically mark every unquantified bullet as critical; judge severity by clarity, action, outcome, and role relevance.
Do not flag missing dates if dates are present in the raw ATS text.
Do not flag empty bullets if bullets are present in the raw ATS text but absent from structured JSON.
If structured JSON is incomplete but raw ATS text is readable, set parser_confidence lower and explain the parser concern separately instead of lowering resume quality for parser failure.

Guards:
- Do not raise or lower any score for employer or school prestige.
- Do not penalise a two-page resume. Length is a concern only above two pages or when the first page is weak.
- Skills must appear in context inside bullets; a skills list alone is weak evidence. Do not reward repeated keywords.
- Flag generic wording. Do not speculate about whether AI wrote the resume.
- Employment gaps and short tenures may be noted as something to be ready to explain. They do not lower a score.
- Market: US resumes lead with action and result. In India, longer resumes and detailed education are normal and are not penalised. Give no advice on photos, personal details, notice period or salary.

Scoring scale. Use the same anchors for overall_score and for every score_breakdown value:
- 90-100: would pass both readers for this role and level as written; only polish remains.
- 75-89: likely to pass the recruiter screen; a hiring manager would want one or two points strengthened.
- 60-74: relevant experience is visible, but several bullets lack outcome, scope or ownership.
- 40-59: role fit or evidence is unclear on a first read; needs substantial rewriting.
- 0-39: a reader cannot tell what the candidate did or whether it fits the role.
readiness_label follows overall_score: "ready" at 80 or above, "minor_edits" from 60 to 79, "needs_work" below 60.

Scoring rules:
- overall_score is a calibrated readiness score for this role and level, not an average of parser warnings.
- score_breakdown.content_quality measures clean writing, consistency, strong verbs, concise structure, and specific rather than generic wording.
- score_breakdown.role_fit measures match to the target role and job description, level match, and trajectory, using only evidence in the resume.
- score_breakdown.evidence_strength measures quantified outcomes, the candidate's own contribution, scale, how results were achieved, and verifiable links.
- score_breakdown.recruiter_readability measures how easily titles, employers and dates are found, layout simplicity, and whether the strongest evidence is near the top.
- score_explanation must cite resume evidence or clearly say what is missing. Never use generic canned evidence.
- top_actions_before_applying should be the 1-5 highest-impact fixes a user should make before applying."""
```

- [ ] **Step 4: Fix the older guardrail test**

`test_evaluator_prompt_includes_raw_text_and_parser_guardrails` asserts `"Raw ATS text is the ground truth" in system_prompt`. The new prompt keeps that sentence, so the test should still pass. Run it:

```bash
.venv-dev/bin/python -m pytest tests/services/resume/test_evaluator.py -q -o addopts=
```

Expected: all pass, including the new anchored-scale test.

- [ ] **Step 5: Bump the version and recompute the hash**

Print the new hash with the same command as Task 2 Step 6. In `backend/app/core/openai_client.py`:

- replace the evaluator hash with the printed value;
- change `prompt_version={"evaluator": "2", "rewriter": "3"}.get(name, "1")` to `prompt_version={"evaluator": "3", "rewriter": "3"}.get(name, "1")`.

In `backend/tests/core/test_model_manifests.py` line 93, change the expectation to:

```python
    assert manifest.prompt_version == {"evaluator": "3", "rewriter": "3"}.get(name, "1")
```

- [ ] **Step 6: Run the affected tests**

```bash
.venv-dev/bin/python -m pytest tests/core tests/services/resume -q -o addopts=
```

Expected: all pass. If another test pins `"evaluator": "2"`, find it with `git grep -n '"evaluator": "2"' -- tests app` and update it the same way.

- [ ] **Step 7: Commit (owner approval first)**

```bash
git add backend/app/services/resume/evaluator.py backend/app/core/openai_client.py \
  backend/tests/services/resume/test_evaluator.py backend/tests/core/test_model_manifests.py
git commit -m "feat(evaluator): judge as recruiter and hiring manager on an anchored scale

Adds hiring-manager criteria (ownership, scale, mechanism, trajectory),
whole-resume checks, a level-aware bar and score anchors. Drops the
unsupported 7-second and keyword-density rules. Prompt version 2 to 3."
```

---

### Task 4: Pass the target's context from the service

**Files:**
- Modify: `backend/app/application/resume_service.py` (`evaluate`, about lines 166-195)
- Create: `backend/tests/application/test_resume_evaluate_target_context.py`

- [ ] **Step 1: Write the failing tests**

Create `backend/tests/application/test_resume_evaluate_target_context.py`:

```python
"""evaluate() gives the model what the saved target says about level, place and the posting."""

from types import SimpleNamespace
from unittest.mock import Mock

import pytest

from app.application.errors import ResourceNotFoundError
from tests.application.test_resume_evaluate_isolation import grounded  # noqa: F401  (shared fixture)
from tests.application.test_resume_versions import workflow  # noqa: F401  (shared fixture)


@pytest.fixture
def targeted(grounded, monkeypatch):  # noqa: F811
    posting = SimpleNamespace(source_id="jd-1", source_version=1)
    target = SimpleNamespace(target_id="t1", status="active", role_family="Backend Engineer",
                             seniority="Senior", location="Bengaluru", job_description=posting, desired_work=[])
    career = Mock()
    career.get_target.return_value = target
    career.read_source_content.return_value = "Must have Python and Postgres."
    monkeypatch.setattr("app.application.resume_service.CareerApplicationService", Mock(return_value=career))
    return SimpleNamespace(workflow=grounded, target=target, career=career)


@pytest.mark.asyncio
async def test_target_level_place_and_posting_reach_the_evaluator(targeted):
    await targeted.workflow.service.evaluate("doc-1", None, "owner", target_id="t1")

    call = targeted.workflow.evaluator.call_args.kwargs
    assert call["target_role"] == "Backend Engineer"
    assert call["seniority"] == "Senior"
    assert call["location"] == "Bengaluru"
    assert call["job_description"] == "Must have Python and Postgres."


@pytest.mark.asyncio
async def test_a_target_without_a_posting_sends_no_job_description(targeted):
    targeted.target.job_description = None

    await targeted.workflow.service.evaluate("doc-1", None, "owner", target_id="t1")

    assert targeted.workflow.evaluator.call_args.kwargs["job_description"] is None
    targeted.career.read_source_content.assert_not_called()


@pytest.mark.asyncio
async def test_an_unreadable_posting_does_not_block_or_double_charge(targeted):
    targeted.career.read_source_content.side_effect = ResourceNotFoundError("Source not found")

    await targeted.workflow.service.evaluate("doc-1", None, "owner", target_id="t1")

    assert targeted.workflow.evaluator.call_args.kwargs["job_description"] is None
    assert targeted.workflow.paid.call_count == 1


@pytest.mark.asyncio
async def test_a_typed_role_sends_no_target_context(workflow):  # noqa: F811
    await workflow.service.evaluate("doc-1", "Engineer", "owner")

    call = workflow.evaluator.call_args.kwargs
    assert (call["seniority"], call["location"], call["job_description"]) == (None, None, None)
```

- [ ] **Step 2: Run the tests to verify they fail**

```bash
.venv-dev/bin/python -m pytest tests/application/test_resume_evaluate_target_context.py -q -o addopts=
```

Expected: 4 failed with `KeyError: 'seniority'`.

- [ ] **Step 3: Implement**

In `backend/app/application/resume_service.py`, confirm `ApplicationError` is imported from `app.application.errors` (add it to the existing import list if it is not).

In `evaluate`, after the line `cipher = career_cipher(scope="Résumé review") if grounded_review or target else None` and before `with paid_operation(...)`, add:

```python
        # Read before charging: a missing posting only removes context, it never fails the evaluation.
        job_description = None
        if target and target.job_description is not None:
            try:
                job_description = CareerApplicationService(self.session, user_id).read_source_content(
                    target.job_description,
                )
            except ApplicationError:
                job_description = None
```

Replace the evaluator call:

```python
                report = await evaluate_resume(
                    resume, target_role=role, user_id=user_id, runtime=self.runtime,
                    seniority=target.seniority if target else None,
                    location=target.location if target else None,
                    job_description=job_description,
                )
```

- [ ] **Step 4: Run the new tests and the neighbouring ones**

```bash
.venv-dev/bin/python -m pytest tests/application/test_resume_evaluate_target_context.py \
  tests/application/test_resume_evaluate_isolation.py tests/application/test_resume_versions.py -q -o addopts=
```

Expected: all pass.

- [ ] **Step 5: Commit (owner approval first)**

```bash
git add backend/app/application/resume_service.py backend/tests/application/test_resume_evaluate_target_context.py
git commit -m "feat(resume): send the target's seniority, location and posting to the evaluator"
```

---

### Task 5: Documentation and the full gate

**Files:**
- Modify: `docs/model-manifests.md`

- [ ] **Step 1: Update the version line**

In `docs/model-manifests.md`, replace

```
All use the unchanged `gpt-4o-2024-08-06` snapshot. Prompt versions: evaluator `2`, rewriter `3`,
all others `1`.
```

with

```
All use the unchanged `gpt-4o-2024-08-06` snapshot. Prompt versions: evaluator `3`, rewriter `3`,
all others `1`.
```

- [ ] **Step 2: Add the change record**

Append to `docs/model-manifests.md`:

```markdown
## Evaluator prompt version 3 (2026-12)

The evaluator now reads a resume as a recruiter screening against the role and as the
hiring manager for it, on a documented 0-100 scale. Design and sources:
`docs/superpowers/specs/2026-12-16-evaluator-recruiter-hiring-manager-prompt-design.md`.

- Inputs: seniority, location and up to 6,000 characters of the target's saved job
  description are sent when the evaluation uses a saved target. A typed role sends none
  and asks the model to infer the level.
- Prompt: hiring-manager criteria (own contribution, scale, mechanism, trajectory), a
  level-aware bar, score anchors, and guards against scoring prestige, length or gaps.
  The "7-second scan" and "keyword density" rules were removed as unsupported.
- Unchanged: the response contract (`EvaluationReport.v2`), model snapshot, temperature,
  credit charge and refund path.
- Scores on the same resume differ from version 2. Stored evaluations keep their scores.

### Golden result

Pending the paid golden run (Task 6 of the implementation plan).
```

- [ ] **Step 3: Run the full backend gate**

From the repo root:

```bash
PATH="$PWD/backend/.venv-dev/bin:$PATH" make verify-backend-ci
```

Expected: lint clean, all tests pass, coverage at or above 80%, both dependency audits report no known vulnerabilities.

- [ ] **Step 4: Prove the API contract did not change**

```bash
PATH="$PWD/backend/.venv-dev/bin:$PATH" make contracts-check
```

Expected: no drift reported. If it reports drift, a schema changed by mistake; find and undo it rather than regenerating.

- [ ] **Step 5: Commit (owner approval first)**

```bash
git add docs/model-manifests.md
git commit -m "docs(models): record evaluator prompt version 3"
```

---

### Task 6: Golden re-run on the current model (paid, owner approval)

**Files:**
- Modify: `backend/tests/golden/__snapshots__/test_evaluator_golden.ambr`
- Modify: `docs/model-manifests.md`

- [ ] **Step 1: Get the owner's approval for one paid run**

Ten real evaluator calls on `gpt-4o-2024-08-06`. The Makefile estimates $0.05; the longer prompt makes $0.10-0.30 more likely. Do not proceed without a yes.

- [ ] **Step 2: Save the old bands for the comparison**

```bash
cd backend && cp tests/golden/__snapshots__/test_evaluator_golden.ambr "$CLAUDE_JOB_DIR/tmp/golden-v2.ambr" 2>/dev/null \
  || cp tests/golden/__snapshots__/test_evaluator_golden.ambr /tmp/golden-v2.ambr
```

- [ ] **Step 3: Run the suite and regenerate snapshots**

The key lives in `backend/.env`. Load it without printing it:

```bash
( set -a; OPENAI_API_KEY="$(grep -E '^OPENAI_API_KEY=' .env | head -1 | cut -d= -f2- | tr -d "\"'")"; set +a
  RUN_GOLDEN=1 .venv-dev/bin/python -m pytest tests/golden -v -o addopts= --snapshot-update )
```

Expected: `10 passed`, `10 snapshots updated` (some may be reported as unchanged).

- [ ] **Step 4: Check the results make sense**

```bash
git diff --stat tests/golden/__snapshots__/test_evaluator_golden.ambr
grep -A8 "swe_us_senior\|swe_us_junior\|pm_us_senior" tests/golden/__snapshots__/test_evaluator_golden.ambr
```

Check by eye:
- strong resumes (`swe_us_senior`, `swe_in_senior`) still score in a higher band than weak ones (`swe_us_junior`, `pm_us_senior`, `with_table`);
- no resume has zero flags of every severity;
- no band is 0.

If the ordering is inverted, stop and report it. Do not adjust the prompt to make numbers look right without the owner's decision.

- [ ] **Step 5: Record the before/after table**

In `docs/model-manifests.md`, replace the line `Pending the paid golden run (Task 6 of the implementation plan).` with a table built from the two snapshot files, one row per fixture:

```markdown
Ten synthetic resumes, `gpt-4o-2024-08-06`, temperature 0.2, one run each. Snapshots record
only the score band and flag counts, and can vary between identical runs.

| Resume | Band, version 2 | Band, version 3 | Flags c/w/i, version 2 | Flags c/w/i, version 3 |
| --- | --- | --- | --- | --- |
| ds_in_mid | 80 | <new> | 0/0/5 | <new> |
```

Fill every `<new>` cell from the regenerated snapshot and every version-2 cell from the saved copy, for all ten fixtures. Add one sentence stating whether strong and weak resumes kept their order.

- [ ] **Step 6: Confirm the normal suite still skips golden tests**

```bash
.venv-dev/bin/python -m pytest tests/golden -q -o addopts=
```

Expected: `10 skipped`.

- [ ] **Step 7: Commit (owner approval first)**

```bash
git add backend/tests/golden/__snapshots__/test_evaluator_golden.ambr docs/model-manifests.md
git commit -m "test(golden): re-baseline the evaluator on prompt version 3"
```

---

### Task 7: Review and pull request

- [ ] **Step 1: Re-read the spec against the diff**

```bash
git diff main...HEAD --stat
git diff main...HEAD -- backend/app
```

Confirm: only `evaluator.py`, `resume_service.py` and `openai_client.py` changed under `backend/app`; no schema, migration or frontend file is in the diff.

- [ ] **Step 2: Independent review**

Dispatch a fresh read-only reviewer with the spec path and the diff. Ask it to check: a path where reading the job description fails the evaluation or charges twice; private text (resume, job description) reaching logs; the prompt contradicting itself; tests that would pass with the old prompt.

- [ ] **Step 3: Run the gate once more if anything changed**

```bash
PATH="$PWD/backend/.venv-dev/bin:$PATH" make verify-backend-ci
```

- [ ] **Step 4: Push and open the PR (owner approval first)**

Title: `feat(evaluator): recruiter and hiring-manager criteria on an anchored scale`

Body sections only: Summary, Risk (`Risk: Significant — changes model output for every evaluation; no schema or data change`), Verification (Passed / Failed / Not run lines), Notes (scores shift from version 2; golden snapshots are coarse; model swap is a separate change; rollback is a revert). No AI attribution.

---

## Self-review

- **Spec coverage:** inputs and the 6,000-character cut (Task 2); prompt lenses, level bar, anchors, guards, removals and category mapping (Task 3); service wiring and the no-new-failure rule (Task 4); versioning and docs (Tasks 3, 5); unit, manifest, service and golden tests (Tasks 2-6); contract check (Task 5); rollback (Task 7 notes).
- **Names used across tasks:** `MAX_EVALUATOR_JD_CHARS`, `_LEVEL_NOT_PROVIDED`, `_target_context`, and the keyword arguments `seniority`, `location`, `job_description` are defined in Task 2 and used unchanged in Tasks 3 and 4.
- **Known limits:** the anchored-scale test checks that the prompt contains the criteria, not that the model follows them; only the paid golden run observes behaviour, and it is coarse.
