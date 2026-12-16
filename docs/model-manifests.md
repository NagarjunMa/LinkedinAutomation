# Current resume/JD model manifests

PRI-13 centralizes the five existing OpenAI call configurations in
`backend/app/core/openai_client.py`. This is a compatibility refactor, not a new
generation or factual-grounding policy.

| Call | Response contract | Temperature |
| --- | --- | --- |
| evaluator | EvaluationReport.v2 (SDK structured parse) | 0.2 |
| rewriter | RewriteResult.v2 (SDK structured parse) | 0.4 |
| extractor | JDExtraction.v1 (SDK structured parse) | 0.1 |
| tailor | DiffPlan.v1 (SDK structured parse) | 0.3 |
| tailor_options | BulletDiff.v1 (SDK structured parse) | 0.4 |

All use the unchanged `gpt-4o-2024-08-06` snapshot. Prompt versions: evaluator `3`, rewriter `3`,
all others `1`.
Each immutable manifest records provider, model snapshot, prompt name/version,
template hash, schema version, temperature and exact-snapshot pricing metadata.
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
  so it gets `OPENAI_EVALUATOR_TIMEOUT_SECONDS` (90). Both limits and the 8000-token
  cap are estimates, not measurements of real résumés: check real latency and
  `finish_reason` after release and tune them.
- Evaluator and rewriter now use schema-enforced `beta.chat.completions.parse`
  (as the extractor and tailor already did) with `store=False` and an output cap
  (`OPENAI_MAX_TOKENS`, default 8000, for the evaluator; 1000 tokens for one rewritten bullet).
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
  The snapshot has not been swapped here.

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
