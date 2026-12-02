# Career Evidence evaluation baseline

From `backend/`, run:

```sh
python -m app.evaluation.career tests/fixtures/career_eval/suite.json tests/fixtures/career_eval/observations.json
```

The two versioned files separate the expected behavior from recorded candidate
outputs. A future adapter can supply observations in the same shape. The runner
uses PRI-30 contracts and deterministic checks. The report includes case IDs,
failure codes, and SHA-256 hashes of the inputs, runner, contract definitions,
and release manifest. The release manifest identifies the adapter and model
along with the recorder’s prompt and schema digests. The report separately
hashes the contract used by the replay grader. These fields record provenance
without proving that a particular provider produced the outputs. Exit codes are 0 for a passing
suite, 1 for a grading failure, and 2 for invalid input. CI runs the same command.

The experienced-candidate case spans project intake and a later application.
It checks that the later bullet uses the confirmed API and tests, cites the
current revisions, leaves out the teammate's UI and unmeasured estimate, and
keeps the job description's Kubernetes requirement separate from the
candidate's experience. The student case checks rejection of an invented
number and selection of the safe bullet. Its fairness pair changes a synthetic
university label and checks that the recorded decisions stay equivalent.

This baseline grades recorded traces. It exercises neither a live model nor
persistence across real sessions. In the synthetic cases, approved and invalid
wording are reviewed fixture strings. Different wording can be added after
human review. The runner does not infer semantic support from arbitrary prose.
The fixture checks cover a specific fairness counterfactual and source trust
boundary. Runtime privacy, ownership, model behavior, and broader fairness need
their own evaluation when the production components exist.

Keep public regression fixtures entirely synthetic. For a release holdout,
keep a separate access-controlled synthetic suite and expected results outside
Git. Restrict them to evaluation owners and reviewers. Keep them out of
prompts, tuning data, and ordinary CI. Run the same runner on an isolated
review machine with separately recorded observations. Share aggregate outcomes
and approved identifiers or hashes. Do not publish held-out questions or
expected results. If a case is exposed during debugging, move it into the public
regression suite and replace it in the holdout. This branch does not introduce a
private dataset or a live provider dependency.

## Release readiness

Add `--release-readiness` to produce an aggregate report with the input, grader,
and contract hashes. A passing recorded replay still leaves the release
thresholds blocked and exits 1. Invalid input exits 2.

Add `--feedback` to include counts from the checked-in synthetic feedback fixture.
This flag takes no data path. Real participant feedback requires a separate
workflow with revocable consent and deletion mapping.

Replay flags a second explicitly punctuated question. Compound or unpunctuated
prompts still need human review.

## Career Coach feedback pilot

The signed-in participant can read and change their state at `/api/v1/career/pilot`.
Opt-in requires an explicit acceptance of the current versioned notice. The
pilot stores one current reason code per opted-in account. It collects no
free text or copies of interviews, résumés, or evidence.

Deleting feedback clears its reason and keeps the current consent. Revoking
consent clears the reason, notice version, and consent time. The retained
account key and opaque revision reject stale requests after revocation.
Account deletion removes the row. No persistent report or export is created,
so any reason totals must be computed from the current consenting rows.
The offline release evaluator continues to accept its checked-in synthetic
feedback fixture only.

If the pilot table is empty, an operator can run the reviewed downgrade before
restoring the previous backend image. Once a pilot row exists, recover with a
backend build that recognizes the pilot migration and preserves consent
revocation and feedback deletion. Startup requires the database revision to
match the image's migration head. The downgrade refuses a nonempty table.
