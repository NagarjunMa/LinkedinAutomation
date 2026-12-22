# Current resume/JD model manifests

PRI-13 centralizes the five existing OpenAI call configurations in
`backend/app/core/openai_client.py`. This is a compatibility refactor, not a new
generation or factual-grounding policy.

| Call | Response contract | Model | Reasoning effort |
| --- | --- | --- | --- |
| evaluator | EvaluationReport.v2 (SDK structured parse) | `gpt-6.1-terra` | medium |
| rewriter | RewriteResult.v2 (SDK structured parse) | `gpt-6.1-terra` | medium |
| extractor | JDExtraction.v1 (SDK structured parse) | `gpt-6.1-terra` | medium |
| tailor | DiffPlan.v1 (SDK structured parse) | `gpt-6-luna` | medium |
| tailor_options | BulletDiff.v1 (SDK structured parse) | `gpt-6.1-terra` | medium |

Prompt versions: evaluator `3`, rewriter `3`, all others `1`. See "Model swap (2026-12)"
below for why these models were chosen.
Each immutable manifest records provider, model ID, prompt name/version,
template hash, schema version, request parameters and exact-model pricing metadata.
Schema versions label
the existing response contracts; they do not introduce new API fields.

## Configuration and injection

FastAPI's `get_model_runtime` dependency supplies a lazy client factory and an
immutable snapshot of the manifest mapping to the resume/JD application services.
Those services pass the same runtime to the model calls. Non-AI operations do not
create an OpenAI client. Existing direct service calls retain default configuration.
Tests can override the dependency with `ModelRuntime(client_factory=...,
manifests=...)`; fake clients implement only the SDK methods needed by the test.
Injected client lifecycle belongs to its caller; the existing cached production
client lifecycle is unchanged. Configuration is internal, never an API input.

The existing `ResumeEvaluationV2.model_version` is read from the evaluator
manifest used for the call. This is the requested snapshot, not provider-returned
attestation. JD evaluations have no model metadata columns today. This change
does not persist full manifests, create a run store, or hide metadata in domain
JSON. Full run provenance requires separately planned persistence work.

## Maintaining versions

Prompt text remains in its service. The hash is SHA-256 of compact UTF-8 JSON
`[system_prompt, user_template]`, using `ensure_ascii=False` and separators
`(',', ':')`. It excludes rendered resume/JD content. Tests lock each hash and
the exact outgoing messages, schema/mode, model, and temperature.

For a future approved prompt change, increment its prompt version, recompute its
hash, update independent request expectations, and run the appropriate quality
evaluations. For response-schema changes, also review/update the schema version.
Do not merely regenerate hashes to dismiss unexpected drift. Hashes detect source
drift in CI; this is not runtime prompt attestation or proof of output truth.

No prompt or response content is added to ordinary logs. Credentials remain in
the existing settings/client boundary, not manifests. PRI-23 ties estimated
cost to versioned rates for the exact requested and returned model snapshot;
unknown pricing or cache usage produces an explicit unavailable cost. Changing
a model requires a pricing, capability, quality and rollout review, not just a
manifest edit. See [LLM telemetry](llm-telemetry.md) for the privacy and usage
contract.

## Verification and rollout

Run `make verify-backend-ci` and `make verify-contracts`. The manifest tests cover
fake client/config injection through all five service paths and API dependency
overrides, immutable configuration, exact requests, safe logging, and stored
evaluation model metadata. Provider interactions use fixtures, not paid calls.

Backend-only rollout; no migration, dependency upgrade, or frontend coordination
required. Roll back by reverting the refactor. Hosted CI and owner review are
still required before merge. Monitor existing model-call errors, latency and
aggregate cost telemetry without collecting private prompt/response content. Existing
retry/quota and unknown-bullet-ID behavior is unchanged and belongs to PRI-14.

Reference checked 2026-09-15: [OpenAI Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs).
The existing JSON-object and schema-parse modes are intentionally preserved.

## Reliability bounds (evaluator and rewriter)

- Every model call has an explicit request timeout (`OPENAI_REQUEST_TIMEOUT_SECONDS`,
  default 60). The SDK default is 600 seconds. A timed-out call is not retried:
  the application budget is one attempt for a timeout, so a stalled provider holds
  a request for at most about one minute. The evaluator writes one flag per bullet,
  so it gets `OPENAI_EVALUATOR_TIMEOUT_SECONDS` (150), and the tailoring plan rewrites
  many bullets in one reply, so it gets `OPENAI_TAILOR_TIMEOUT_SECONDS` (120). These limits and the 8000-token
  cap are estimates, not measurements of real résumés: check real latency and
  `finish_reason` after release and tune them.
- Evaluator and rewriter now use schema-enforced `chat.completions.parse`
  (as the extractor and tailor already did) with `store=False` and an output cap
  (`OPENAI_MAX_TOKENS`, default 8000, for the evaluator; 2000 tokens for one rewritten bullet).
  Refusals, truncation and an empty parse raise `ModelOutputError`, which the
  application reports as a retryable 503; paid operations refund the credit. The
  error text never includes provider output.
- The prompt text and its hash are unchanged. Prompt versions (evaluator 1 to 2,
  rewriter 2 to 3) and schema versions (`.v1` to `.v2`) record that the response
  contract changed from JSON-object mode to schema-enforced output. Quality has
  not been re-measured: the paid golden suite has not been run for this change
  (owner approval required; see the PR notes).
- Deprecation: a 2026-12-14 web search found OpenAI's deprecations page listing
  `gpt-4o-2024-08-06` (with `gpt-4o-2024-11-20`) for shutdown on 2027-01-14. The
  page itself could not be opened, so confirm the date at
  <https://developers.openai.com/api/docs/deprecations> and plan the replacement
  (model, pricing and golden-suite review per "Maintaining versions") before then.
  The snapshot has not been swapped here. (Superseded: see "Model swap (2026-12)".)

## Evaluator prompt version 3 (2026-12)

The evaluator now reads a resume as a recruiter screening against the role and as the
hiring manager for it, on a documented 0-100 scale. Design and sources:
`docs/superpowers/specs/2026-12-16-evaluator-recruiter-hiring-manager-prompt-design.md`.

- Inputs: seniority, location and up to 6,000 characters of the target's saved job
  description are sent when the evaluation uses a saved target. A typed role sends none;
  the model then infers a level only to choose the bar and does not score level match.
- Prompt: hiring-manager criteria (own contribution, scale, mechanism, trajectory), a
  level-aware bar, score bands with the readiness label on band edges ("ready" at 75 or
  above), one category per weakness, and guards against scoring prestige, length or
  employment gaps and against commenting on protected characteristics. The "7-second
  scan" and "keyword density" rules were removed as unsupported.
- Untrusted text: resume JSON, raw text and the job description are wrapped in
  `<resume_json>`, `<raw_text>` and `<job_description>` tags and the prompt treats their
  content as data. Those tag strings are removed from the text itself, and the role,
  seniority and location are collapsed to one line.
- Unchanged: the response contract (`EvaluationReport.v2`), model snapshot, temperature,
  credit charge and refund path.
- Scores on the same resume differ from version 2. Stored evaluations keep their scores.

### Golden result

Ten synthetic resumes, `gpt-4o-2024-08-06`, temperature 0.2, one run per prompt version
(version 2 on 2026-12-14, version 3 on 2026-12-16). Snapshots record only the score band and
the flag counts (critical/warning/info), and can vary between identical runs.

| Resume | Band, version 2 | Band, version 3 | Flags, version 2 | Flags, version 3 |
| --- | --- | --- | --- | --- |
| ds_in_mid | 80 | 80 | 0/0/5 | 0/0/5 |
| ds_us_mid | 80 | 80 | 0/0/5 | 0/0/5 |
| pm_in_senior | 70 | 60 | 0/1/4 | 0/1/4 |
| pm_us_senior | 40 | 40 | 4/1/0 | 5/0/0 |
| simple | 80 | 80 | 0/0/2 | 0/1/1 |
| swe_in_junior | 40 | 40 | 2/0/0 | 2/0/0 |
| swe_in_senior | 90 | 90 | 0/0/5 | 0/0/5 |
| swe_us_junior | 40 | 40 | 3/0/0 | 3/0/0 |
| swe_us_senior | 90 | 90 | 0/0/5 | 0/0/5 |
| with_table | 40 | 40 | 2/0/0 | 2/0/0 |

Seven of ten snapshots are identical. `pm_in_senior` dropped one band, and two resumes had
one flag move up a severity level. Strong and weak resumes kept their order. With one run
per version, a single-band or single-flag change is within what repeated runs could produce,
so this shows no large shift on this model; it does not measure the new criteria.

## Model swap (2026-12)

OpenAI's deprecations page lists `gpt-4o-2024-08-06` for shutdown on 2027-01-14 (read
2026-12-16). Every call moved off it. Owner decisions, 2026-12-16:

- `gpt-6.1-terra` for the evaluator, rewriter, extractor, tailoring options, the grounded
  wording pick and the career coach (which takes its model from the evaluator manifest).
- `gpt-6-luna` for the tailoring plan only.
- Tailoring plan timeout 120 seconds.
- The career coach no longer requires a dated model name.

### Evidence (synthetic fixtures, real OpenAI calls, 2026-12-14 to 2026-12-16)

| Check | Result |
| --- | --- |
| Evaluator, 10 resumes, prompt version 3 | Terra and Sol within about 4 points of each other on most resumes; Luna 10-15 points lower on mid-level resumes; 4o about 10 higher and coarse (every score ended in 5) |
| Evaluator stability, 3 resumes x 5 runs | Terra and Luna: same readiness label on every run; score range up to 13 points on the weakest resume |
| Extractor, 20 postings | Quotes copied verbatim: 4o 208/208, Terra 235/240, Luna 139/218 |
| Rewriter, 8 bullets on Terra | 8/8 valid, none rejected by the truth check, 143-386 output tokens |
| Tailoring plan, 3 pairs | Terra 2/3 (one 60 s timeout, median 46 s); Luna 6/6 (median 27 s); Sol 6/6 (median 34 s); 4o 6/6 (median 9 s) |
| Tailoring options, 3 bullets on Terra | 3/3, median 14 s |
| Grounded wording, 5 runs on Terra | 5/5 inside 8 s, 54-62 output tokens |
| Career coach turn, 5 runs on Terra | 5/5 inside 8 s (max 6.3 s); 1 reply failed validation with a made-up context, cause not established |

No human rated any output: these checks show the calls work and how models compare with each
other, not that any score is correct. The test resumes have five bullets; real resumes will
take longer on every call.

### How the calls follow OpenAI's current guidance (docs read 2026-12-16)

- No `temperature`: these models reject sampling parameters unless reasoning effort is
  `none`, and the guidance is to omit them. Each manifest states `reasoning_effort`
  (`medium`, the documented default and the setting every check above ran at).
- `chat.completions.parse` replaces the `beta.` alias, which the SDK moved out of beta.
- `max_completion_tokens` counts reasoning tokens as well as visible output, so the
  rewriter cap is 2000 and the grounded wording cap is 512.
- Neither model publishes a dated snapshot: the model ID is the only pinnable name, and
  OpenAI can update it. The golden suite is the check for a silent change. The career coach
  still rejects a reply that reports any other model name.
- `store=False` stays explicit on every call.
- The career coach's Responses request states the same effort (`reasoning: {effort}`),
  taken from the evaluator manifest, and sends no sampling parameter.

Known departures, accepted for now:

- OpenAI recommends the Responses API for new projects. The five manifest calls stay on
  Chat Completions, which remains supported; only the career coach uses Responses.
- OpenAI recommends Structured Outputs over JSON mode. The grounded wording pick still uses
  JSON mode; its reply is validated in code against two fixed wordings.
- `safety_identifier` is recommended per user. Only the career coach sends one.

### Pending

- Extractor on Luna: Luna paraphrased a third of its quotes, and `target_jd_mapping.py`
  drops a requirement whose quote is not an exact substring of the posting. Add "copy the
  sentence exactly" to the extractor prompt, rerun the verbatim check, and switch only if
  it reaches about 98%. Deferred until the application has real-resume usage and feedback.
- Revisit every model choice with real resumes and user feedback after launch.
- Two different job analyses from one account can now run at the same time (each is
  charged); before, the second was refused while the first ran. Revisit if this is abused.
- Reasoning effort: `low` may shorten waits (tailoring is three times slower than on 4o).
  Untested.
- Career coach: the failed reply in the first check came from a made-up request without the
  application's plan; with the real request shape 9 of 9 replies were valid (see the live
  check below). Not yet exercised through a full interview session with stored sources.
- A rated set of real resumes (owner consent, never in Git) to judge accuracy.

### Golden result on Terra

Ten synthetic resumes, evaluator prompt version 3, one run each: `gpt-4o-2024-08-06` at
temperature 0.2 against `gpt-6.1-terra` at reasoning effort medium, both on 2026-12-16.
Flags are critical/warning/info.

| Resume | Band, 4o | Band, Terra | Flags, 4o | Flags, Terra |
| --- | --- | --- | --- | --- |
| ds_in_mid | 80 | 60 | 0/0/5 | 0/4/1 |
| ds_us_mid | 80 | 60 | 0/0/5 | 1/3/1 |
| pm_in_senior | 60 | 40 | 0/1/4 | 1/3/1 |
| pm_us_senior | 40 | 30 | 5/0/0 | 4/1/0 |
| simple | 80 | 60 | 0/1/1 | 0/2/0 |
| swe_in_junior | 40 | 50 | 2/0/0 | 1/1/0 |
| swe_in_senior | 90 | 80 | 0/0/5 | 0/3/2 |
| swe_us_junior | 40 | 40 | 3/0/0 | 2/1/0 |
| swe_us_senior | 90 | 80 | 0/0/5 | 0/4/1 |
| with_table | 40 | 40 | 2/0/0 | 2/0/0 |

Terra scores most resumes one or two bands lower than 4o and marks as warnings many bullets
4o called strong. The three strongest resumes are the same on both models; among the weakest,
`pm_in_senior` and `swe_in_junior` trade places. This run took about 36 seconds per evaluation,
against 14-25 seconds in the earlier comparison runs; the evaluator timeout was 90 seconds at the time and is now 150 (see below).

### Live check of the shipped configuration (2026-12-16)

One real call per function with the final request shape: rewriter 6.5 s, extractor 13.2 s,
tailoring plan on Luna 29.3 s, tailoring options 15.6 s, grounded wording 4.4 s, all valid.
Career coach through its adapter with the application's request shape: 9 of 9 valid replies,
each copying the plan exactly, 2.6-3.5 s.

### Long resume timing (2026-12-16)

A synthetic 26-bullet resume, two runs each with the shipped configuration: the evaluator
took 59 and 62 seconds (26 flags each); the tailoring plan on Luna took 26 and 36 seconds.
The evaluator timeout was raised from 90 to 150 seconds as a result. Luna reported its own
model name, so cost is recorded for tailoring too.

### No database transaction during model calls

A job analysis used to keep its request transaction, and a per-account lock, open while the
extractor and the tailoring plan ran. With these models that is up to three minutes, long
enough for a database host to drop an idle connection. `_paid_analysis` in
`backend/app/application/jd_service.py` now ends the transaction once the credits are
reserved and opens a new one to save the result.

- The committed debit row carries the reservation for the résumé and job text. While it is
  younger than three attempts of both model calls plus a minute (10 minutes with the default
  timeouts) and no analysis is saved, the same request is refused as already running: no
  second model call, no second charge.
- An attempt that died without settling is resumed on its existing debit after that window.
  The resuming attempt becomes the owner of the debit: an older attempt that fails later
  cannot refund it.
- One attempt is cut off at its budget (three attempts of both model calls, 9 minutes with
  the default timeouts) and refunded, so it is over before another may resume on its debit.
- A failed attempt is still refunded and its reservation cleared, so a retry can start at once.

## Free-text check context (2026-12)

A resume check without a saved target can now carry two more inputs, taken from the user's
Profile target or typed on the check screen:

| Input | Sent to the evaluator as | Notes |
| --- | --- | --- |
| `country` (`US` or `IN`) | `location` (`"US"` / `"India"`) | switches on the evaluator's existing market notes |
| `job_description` (at most 6,000 characters) | `job_description` | only when the user leaves the checkbox on |

Prompts, models and prompt versions are unchanged; the evaluator already accepted both
arguments for saved targets. A check with a saved target ignores these inputs (the API rejects
sending both). Cost stays 1 credit.

### Paid check: not run

Planned: three synthetic resumes from `backend/tests/golden`, each checked with no market,
with `IN`, and with a synthetic 1,500-character posting (9 calls), recording the readiness
label and whether findings cite the posting. It needs the owner's approval and has not been
run, so there is no model evidence yet for the two new inputs on this path.
