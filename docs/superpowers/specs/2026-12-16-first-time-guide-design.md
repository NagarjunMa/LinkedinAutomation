# First-time guide: checklist, field help and "what we check"

Date: 2026-12-16
Status: implemented; revised 2026-12-17 after code review (see "Review fixes")
Branch: `feature/first-time-guide` (branch 1 of 3)

## Problem

A new user lands on the dashboard with five action cards and no order to follow. Required
fields, their limits and their credit cost are mostly learned from error messages. The
resume check lists findings under four category names ("evidence strength", "role fit" and
so on) without saying what each one covers. Two limits are applied silently: the resume
check reads only the first 12,000 characters of resume text and, against a saved target,
only the first 6,000 characters of the job description.

## Goals

1. A first-time user sees the steps of the resume path in order, with what each step does,
   why it is needed, its limits, its cost and a link to the screen.
2. Every input on the resume path states its limits before the user hits them.
3. The resume check explains what each of its four areas covers and what it does not judge.
4. Guide text cannot drift from the limits the backend enforces.

## Non-goals

- Field help for Career Coach, Evidence Notebook and Targets (branch 2,
  `feature/guide-career-evidence`).
- Field help for LinkedIn review, Library, Applications, Credits, Profile and onboarding
  (branch 3, `feature/guide-remaining-sections`).
- A spotlight or overlay walkthrough.
- Saving progress on the account. No backend, schema or API contract change.
- Showing numeric scores on the resume check screen.

## Design

### Content module

`frontend/src/lib/guide-content.ts` is the single source for guide text and numbers.

```ts
export const LIMITS = {
  uploadMaxMb: 10,
  uploadMaxPages: 10,
  uploadTypes: ['PDF', 'DOCX'],
  targetRoleMin: 2,
  targetRoleMax: 200,
  jdMin: 50,
  jdMax: 20_000,
  resumeCharsRead: 12_000,
  targetJdCharsRead: 6_000,
} as const;

export const CREDITS = { check: 1, tailor: 2, export: 1 } as const;

export type GuideStepId = 'upload' | 'check' | 'tailor' | 'apply' | 'export';
export interface GuideStep {
  id: GuideStepId; title: string; what: string; why: string; needs: string;
  href: string; cta: string;
}
export const GUIDE_STEPS: readonly GuideStep[];
export const OTHER_SECTIONS: readonly { title: string; what: string; href: string }[];
export const CHECK_AREAS: readonly { id: string; title: string; covers: string }[];
export const CHECK_NOT_JUDGED: readonly string[];
```

Step content:

| id | Title | What it does | Why | Needs / limits |
| --- | --- | --- | --- | --- |
| `upload` | Upload your resume | Reads your file into sections and bullets | Every later step works from this file | PDF or DOCX, up to 10 MB; a PDF can have up to 10 pages. Free |
| `check` | Check your resume | Reviews it against one target role in four areas | Shows what a recruiter and a hiring manager would question | Target role, 2-200 characters. 1 credit. About 1 minute |
| `tailor` | Tailor to a job | Compares your resume with a job description and proposes edits | Each posting weighs skills differently | Job description, 50-20,000 characters. 2 credits. About 30 seconds |
| `apply` | Review the changes | You accept or skip each proposed edit | Only you know which changes your experience supports | At least one accepted change. Free |
| `export` | Export | Downloads the tailored version | This is the file you send | 1 credit |

`OTHER_SECTIONS` lists Career Coach, Evidence Notebook, Targets, LinkedIn review, Library,
Applications and Credits with one line each and a link. Career Coach, Evidence Notebook and
Targets are listed only when `careerWorkspaceEnabled` is true. They carry no progress state.

`CHECK_AREAS` (wording taken from evaluator prompt version 3):

| Area | Covers |
| --- | --- |
| Evidence strength | Whether your own contribution is clear apart from the team's; the scale of the work (users, data, team size, money); how the result was achieved; links that back the work up |
| Role fit | Match to the target role and job description; whether the level fits; growth across roles |
| Content quality | Typos, consistent tense and dates, generic wording, weak verbs |
| Recruiter readability | Titles and dates easy to find; simple layout; strongest evidence near the top |

`CHECK_NOT_JUDGED`: "It does not predict a hiring outcome." "Employer or school prestige
does not change the result." "Employment gaps and short tenures do not lower it."
"A two-page resume is not penalised."

### Progress

`frontend/src/lib/guide-progress.ts`

```ts
export interface GuideProgress { done: GuideStepId[]; dismissed: boolean }
export function readGuideProgress(userId: string): GuideProgress
export function markGuideStep(userId: string, step: GuideStepId): void
export function setGuideDismissed(userId: string, dismissed: boolean): void
```

- Stored in `localStorage` under `prism.guide:<userId>`. The prefix differs from
  `prism.resume:` on purpose so sign-out (`clearResumeCache`) does not reset the guide.
- Every read and write is wrapped in `try/catch`. When storage is unavailable or the value
  is malformed, reads return `{ done: [], dismissed: false }` and writes do nothing.
- Unknown step ids in stored data are dropped on read.
- `markGuideStep` dispatches a `prism:guide-progress` window event so a mounted checklist
  updates without a reload. The checklist also listens for the browser `storage` event so other tabs stay current.

Steps are marked where the action already succeeds:

| Step | Where |
| --- | --- |
| `upload` | `ResumeUploadDropzone`, after the upload mutation resolves |
| `check` | `resume/[id]/edit/page.tsx` `runEvaluate`, after a result is accepted |
| `tailor` | `useTailorWorkflow` after analysis returns; `grounded-tailor.tsx` after a grounded draft is built |
| `apply` | `useTailorWorkflow` after apply returns; `grounded-tailor.tsx` after grounded choices are saved |
| `export` | `PreviewPanel` `onDownload` and the Library `handleDownload`, after the download succeeds |

Known limit: progress is per browser. A second device shows the checklist again; the user
can dismiss it.

### Components

`frontend/src/components/guide/`

- `getting-started.tsx` - `<GettingStarted userId />`. Card with heading "Getting started",
  "n of 5 done", an ordered list of steps (done state, title, what, why, needs, link), a
  collapsed "Other sections" list and a "Hide guide" button. Renders nothing when dismissed.
  When all five are done the heading reads "You have completed the first run" and the card
  stays until hidden. Rendered at the top of `dashboard/page.tsx` in both workspace modes;
  it replaces the "New here? Start with Resume Polish" block. It sits below the page title and above the action cards so heading order stays correct.
- `field-help.tsx` - `<FieldHelp id>` renders a short "why we ask" line under an input and
  is linked with `aria-describedby`. `<CharCount value min? max />` renders `1,240 / 20,000`
  with `aria-live="polite"`, and switches to an error colour plus text ("12 more needed",
  "340 over the limit") outside the range. Colour is never the only signal.
- `check-areas.tsx` - `<CheckAreas />`, a collapsible "What this check looks at" panel
  listing `CHECK_AREAS` and `CHECK_NOT_JUDGED`. Open by default until the user's `check`
  step is done, closed afterwards.

All components use existing `ui/` primitives (`card`, `collapsible`, `button`). No new
dependency.

### Screen changes

| Screen | Change |
| --- | --- |
| Dashboard home | `<GettingStarted>`; "View Credits" card text corrected to "A resume check costs 1 credit, tailoring 2 and an export 1." |
| Settings | "Show the getting-started guide" button, calling `setGuideDismissed(userId, false)` |
| Upload dropzone | Line "PDF or DOCX, up to 10 MB. PDFs up to 10 pages" shown before a file is chosen; numbers from `LIMITS` |
| Resume check | Target role gets `<FieldHelp>` ("The check judges your resume against this role"), `maxLength`, `<CharCount min=2 max=200>`; `<CheckAreas>` above the findings; note "Very long resumes: only the first 12,000 characters are read" |
| Tailor | Job description gets `<FieldHelp>` ("Paste the full posting. Each requirement is matched to your resume"), `<CharCount min=50 max=20000>`; no `maxLength` (the browser would cut a long paste silently), the Analyze button is disabled out of range and the text is sent trimmed; the page subtitle states the 2-credit cost and typical time |

The 6,000-character note for saved-target job descriptions belongs to the Targets screen
and ships in branch 2.

### Accessibility

- Checklist is an `<ol>`; done state is text ("Done") plus an icon, not colour alone.
- Buttons and links have a minimum 44 px target, matching the existing dashboard.
- Counters use `aria-live="polite"`; help text is tied to inputs with `aria-describedby`.
- No motion beyond what the dashboard already uses; nothing auto-opens over content.

## Error handling

The guide never blocks an action. Storage failures degrade to "nothing done, not
dismissed". A marking call that throws must not fail the upload, check, tailor or export
it follows.

## Testing

Unit (Vitest)
- `guide-progress`: read defaults; mark is idempotent; dismissed round-trips; malformed JSON
  and unknown step ids are tolerated; a throwing `localStorage` neither throws nor loses
  the calling action; progress is separate per user id.
- `guide-content` against `src/generated/api/openapi.json`: `AnalyzeRequest.jd_text`
  min/max equal `LIMITS.jdMin`/`jdMax`; `EvalRequest.target_role` min/max equal
  `LIMITS.targetRoleMin`/`targetRoleMax`. Upload size, page count, the 12,000-character
  cut and credit costs are not in the contract; each has a code comment naming the backend
  file that owns it.
- `GettingStarted`: shows five steps and "0 of 5 done"; reflects stored progress; hides on
  dismiss; updates on the progress event; hides career sections when the workspace flag is
  off.
- `CharCount`: under minimum, in range, over maximum.
- `CheckAreas`: lists four areas and the not-judged lines.
- Existing tests for the dropzone, JD form, edit page and dashboard updated for new text.

End to end (Playwright, `tests/e2e/first-time-guide.spec.ts`, mocked API like the existing
specs): first visit shows the checklist; hiding it persists across reload; Settings brings
it back; the job-description counter reports the shortfall under 50 characters.

Gates: `make verify-frontend-ci`. No backend change, so `make contracts-check` must report
no drift.

## Risks

- **Copy accuracy.** Times ("about 1 minute", "about 30 seconds") come from synthetic runs
  on 2026-12-16 and may differ on real resumes. Worded as approximate.
- **Numbers outside the contract** (upload size, pages, credit costs, 12,000 cut) can drift
  from the backend. Mitigated by one module and owner comments, not by a test.
- **Per-browser progress** can show a finished user the checklist on a new device.
- **Public preview.** The dashboard is closed to the public today, so only preview testers
  see this.

## Review fixes (2026-12-17)

- Library downloads and the saved-target tailoring flow now mark their steps.
- The job description field no longer has `maxLength`; over-limit text is reported and blocked, and the text is sent trimmed so the counter and the server count the same thing.
- The checklist moved below the page title and refreshes across tabs.
- Reopening a resume after sign-out was a known gap here. Fixed on 2026-12-18 in `fix/reopen-resume-after-signout`: `GET /api/v1/resumes/{id}/document` returns the newest editor version (or the upload) to its owner, the check screen loads it when the browser has no copy, and the Resume page lists resumes from the server.

## Branch 2: Career Evidence (2026-12-17, `feature/guide-career-evidence`)

- `GuidePanel` (`components/guide/guide-panel.tsx`) is the one explanation panel. It starts open and stays closed once the user closes it, per user and browser (`prism.guide:<userId>:panel:<id>`). `CheckAreas` now uses it, replacing its "open until the first check" rule.
- Career Coach: "How Career Coach works" (three steps, what each evidence decision does, limits: no credits, 8 replies per 24 hours, 3 per minute, 40 per session, 4,000 characters per reply).
- Evidence Notebook: "What each decision does"; the edit form explains every field and its limit, with a counter on the claim.
- Target Views: a one-line purpose and "How to read coverage" (the four states).
- Contract-checked: coach reply, claim and scope lengths. Reply rate limits are owned by `backend/app/application/interview_turn_service.py` and kept in step by hand.
- The Evidence Notebook claim field has no `maxLength`; over-limit text is reported and Save is blocked. The panel draws only after the saved open/closed choice is read, so a closed panel does not flash.
- The 6,000-character note for a saved target's job description moves to branch 3: targets are created on the LinkedIn Review screen, not on Target Views.

## Branch 3: LinkedIn Review, Library, Credits (2026-12-18, `feature/guide-remaining-sections`)

- LinkedIn Review: "How LinkedIn Review works" (export, upload limits, target, reading the review; no credits) and help under the three target fields. Priorities are the focus areas Target Views checks; seniority is the level the resume check judges against.
- `tests/e2e/first-time-guide.spec.ts` now runs in GitHub CI; before this branch it ran only by hand.
- Library: "How the Library works" (what is saved, each download costs 1 credit, why keep versions).
- Credits: "What uses credits" replaces the hard-coded line: the three paid steps, the free ones, the monthly allowance, refunds on failure.
- Contract-checked: target role length and the 20-priority limit. The monthly allowance is owned by `backend/app/core/config.py`.
- Left out on purpose, pending owner decisions:
  - Profile and onboarding. Their existing text says the name, title and profile details personalise evaluation and rewrites. The evaluator and rewriter do not read the profile; only the career-source import does. No new claims were added until the owner decides what those screens should say.
  - Applications. The page is a read-only record and no screen creates an application, so there is nothing to guide yet.
  - The note about the 6,000-character read limit for a saved target's job description. No screen lets a user attach a job description to a target.

## Rollback

Revert the commit. Stored `prism.guide:*` keys become unused and harmless.
