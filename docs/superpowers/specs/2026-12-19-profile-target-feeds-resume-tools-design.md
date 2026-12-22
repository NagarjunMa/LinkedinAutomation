# Profile target feeds the resume check, rewriter and tailoring

Date: 2026-12-19
Status: design approved by the owner in conversation; spec awaiting review
Branch: `feature/profile-target-feeds-resume-tools`

## Problem

Onboarding asks for a target role and market, and two screens tell the user those details
shape the evaluation and rewrites. They do not. The resume check starts from "Software
Engineer" and "US" every time, never receives the market, and has no way to judge against a
job description. The app also keeps three overlapping "targets": onboarding (sign-in account
data), the Profile page (profile table) and Career Evidence targets.

The owner's direction: the Profile target is the one place a user sets what they are aiming
for; the resume tools read it; and the app says plainly what it used and where the profile
and the resume differ.

## Goals

1. The Profile target section holds target role, target market and an optional job
   description, editable at any time.
2. The resume check, the bullet rewriter and tailoring read that target.
3. Every result states what it was judged against and where each value came from.
4. Differences between profile and resume that affect an application are pointed out.
5. Text that describes this is true.

## Non-goals

- Merging Career Evidence targets (role, seniority, priorities) into the Profile target.
- Sending profile name, email or other personal details to the model.
- Changing the evaluator, rewriter or tailoring prompts.
- Showing numeric scores.

## Design

### Storage

`user_profiles` gains two nullable columns through an Alembic migration:

| Column | Type | Meaning |
| --- | --- | --- |
| `target_market` | `String(8)` | `US` or `IN` |
| `target_job_description` | `Text` | optional posting text, at most 6,000 characters |

The target role is the first entry of the existing `desired_roles`. No data is backfilled.
Downgrade drops both columns.

### Profile API

`JobPreferencesResponse` and `JobPreferencesUpdate` (`PUT /user-profiles/{id}/preferences`)
gain `target_market: Literal["US","IN"] | None` and
`target_job_description: str | None` (stripped; empty becomes `null`; over 6,000 characters
is rejected with 422, never cut). The profile read returns both.

Change history must not copy a posting into `profile_change_history`: for
`target_job_description` it records `"(1,240 characters)"` or `"(removed)"`, not the text.

### Resume check

`EvalRequest` gains two optional fields, valid only when `target_id` is absent:

| Field | Type | Effect |
| --- | --- | --- |
| `country` | `Literal["US","IN"] \| None` | passed to the evaluator as `location` (`"US"` / `"India"`), which switches on its existing market notes |
| `job_description` | `str \| None`, max 6,000 | passed to the evaluator as `job_description` |

With `target_id` the saved target's own seniority, location and posting are used as today;
sending `country` or `job_description` together with `target_id` is a 422.

The client sends the values. The check screen:
- pre-fills the target role and market from the Profile target (first desired role, target
  market) when the editor has no saved state for that resume; both stay editable;
- shows a checkbox "Use the job description from your profile (1,240 characters)" when one
  exists, on by default, and a link "Change in Profile";
- after a check shows "Checked against: Backend Engineer · India · job description from
  your profile", with "(from your profile)" on values that were not edited.

Cost stays 1 credit.

### Bullet rewriter

No API change. The screen already sends role and country; it now also sends the profile
job description as `jd_context` when the checkbox is on.

### Tailoring

The role and posting come from the pasted job description as today. When the posting's
country is `other`, the page format is chosen from the profile's `target_market` instead of
defaulting to US. Read on the server; no API change.

### Differences notice

Plain code on the check screen, no model call and no credits. Shown only when at least one
applies:

| Check | Text |
| --- | --- |
| Resume name differs from the profile name (case and spacing ignored) | "The name on your resume (X) differs from your profile (Y)." |
| Resume email differs from the account email | "The email on your resume differs from your account email." |
| Resume has no email, or no phone | "Your resume has no email / phone. Recruiters need a way to reach you." |

Followed by: "Your resume is what gets sent. Change whichever one is wrong." Nothing is
changed automatically. The comparison runs in the browser on data it already holds.

### Onboarding and copy

- Finishing onboarding also saves `desired_roles: [target role]` and `target_market` to the
  profile, in addition to the sign-in account data it writes today. A failure to save the
  profile does not block finishing onboarding; the user can set it later in Profile.
- Onboarding step 1 text becomes: "Your name is shown in the app. It is compared with the
  name on your resume so we can point out a difference. It is not sent to the AI."
- Onboarding step 2 adds: "The resume check judges your resume against this role and
  market. Change them any time in Profile."
- Dashboard "Profile Incomplete" banner text becomes: "Set your target role and market in
  Profile. The resume check, bullet rewrites and tailoring use them."
- `guide-content.ts` gains the target field help, the 6,000 limit and the checkbox text; the
  check step of the getting-started list mentions the Profile target.

### Privacy

- The model receives nothing new that is personal. It receives a market code and, when the
  user chooses, a job description the user pasted.
- The job description is stored in the profile table as plain text, like the other
  preference fields, and is excluded from change history.
- Deleting the account's profile row removes it.

## Error handling

- Profile read fails on the check screen: the screen works as today with empty defaults and
  no checkbox; no error is shown for a missing profile.
- Saving the target fails: the Profile page shows its existing save error; nothing partial is
  stored.
- A job description over the limit: the box shows the count and blocks saving; the API
  rejects it.

## Testing

Backend
- Migration upgrade and downgrade on SQLite and the repository's migration test.
- Preferences: save and read both fields; empty job description becomes null; 6,001
  characters is 422; history holds a marker, never the text.
- Evaluate: `country` and `job_description` reach `evaluate_resume` as `location` and
  `job_description`; sending either with `target_id` is 422; over-limit posting is 422;
  charged once.
- Tailoring: a posting with country `other` and profile market `IN` gets an India template;
  with no profile market it keeps today's default.

Frontend
- Profile: target fields render, count, block over-limit, save the right patch.
- Onboarding: saves role and market to the profile; a profile save failure still finishes.
- Check screen: pre-fill from profile; cached editor state wins; checkbox controls whether the
  posting is sent to evaluate and rewrite; "Checked against" line; each difference; no notice
  when nothing differs.
- `guide-content` limits checked against the API contract.
- End to end: set a target in Profile, open the check, see it pre-filled and the line after
  evaluating (mocked API).

Gates: `make verify-backend-ci`, `make verify-frontend-ci`, contracts regenerated with the
additions and no other drift.

Paid check (owner approval per run): three synthetic resumes, each checked with no market,
with `IN`, and with a synthetic job description, to confirm the readiness label is stable
and the findings refer to the posting. Results recorded in `docs/model-manifests.md`.

## Risks

- **Critical-tier boundary: migration.** Additive and nullable; the owner runs it in
  production. Rollback is the downgrade.
- **Model input changes** on the free-text check path (market, optional posting). Prompts are
  unchanged; the paid check above is the evidence.
- **Three targets remain two.** Career Evidence targets stay separate; a user can still pick
  one on the check screen, in which case the Profile target is not used and the line says so.
- **Sign-in account data and profile can disagree** for users who onboarded before this
  change. The check screen reads only the profile; such users see empty defaults until they
  set the target in Profile.

## Rollout and rollback

Deploy order: migration, backend, frontend. The frontend tolerates a backend without the new
fields (reads them as absent). Rollback: revert the code, then run the downgrade.

## Changes made during review

These differ from, or add to, the design above. The code follows this section.

- **Rejected requests do not echo long text.** A 422 used to return the rejected value, so an
  over-limit job description came back in the error body and could reach logs. Validation
  errors now replace any string over 200 characters with `"(N characters)"`, for every
  endpoint (`redacted_validation_handler` in `backend/app/core/error_handlers.py`).
- **Tailoring records the market it used.** The page format falls back to the profile's
  `target_market` whenever the posting's country is not `US` or `IN`, and the resolved value
  is stored in the version's `country_hint`, so a later export uses the same format.
- **Check screen pre-fill rule.** The role and market shown are the Profile values until the
  user edits that field on the screen; after an edit the edited value wins and is kept with
  the editor state for that resume. This replaces "when the editor has no saved state", which
  dropped the Profile values when the profile loaded after an operation had started.
- **Differences notice heading** is "Check your name and contact details". Differences and
  missing contact details (no email, no phone number) are listed separately.
- **Onboarding "Both"** saves no target market, and says so: "Both: no single market is
  saved. The resume check starts with US; choose one any time in Profile."
- **The job description box has no `maxLength`.** Pasted text is never cut; the count turns
  into an error over 6,000 and Save is disabled.

- **Merged with the clarity audit on main.** The dashboard "Profile Incomplete" banner no
  longer exists, so its text change is dropped. The check screen uses the audit's wording
  ("Check resume", "Check findings"). Before the Profile is read, and when the Profile has no
  target, the screen shows the sign-up answers. The market field is labelled "Target market",
  the same name as in Profile, because it now affects the check as well as rewrites.
- **The check waits for the Profile read**, for at most 5 seconds, so a fast click cannot
  spend a credit on the wrong target.

## Known limits

- A saved check result does not record the market or whether a posting was used. The
  "Checked against" line appears after a fresh check, not when an old result is reopened.
- The Profile fallback on the grounded tailoring path is covered by tests of the shared
  helper and by review, not by its own end-to-end test.
