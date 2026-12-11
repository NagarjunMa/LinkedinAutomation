# Job search removal

PrismPro is a career-evidence coach, not a job aggregator. Owner decisions on 2026-12-11:

- Remove job search, job boards, URL job extraction, job matching and job-search analytics.
- Keep the Applications tracker as a **read-only** history: roles, status, and the grounded
  resume version sent (`application_submissions`). Manual entry may come later as a separate,
  owner-approved feature.
- Drop unused database tables later, in a separate reviewed Alembic migration.

The work ships as ordered PRs, so each review stays coherent and deploys stay compatible.
The frontend stops calling an endpoint before the backend removes it.

| Phase | Scope | Status |
| --- | --- | --- |
| 1. Frontend | Routes, navigation, header search, URL extractor, dead job UI, dashboard job-stats loading | This branch: `chore/remove-job-search-frontend` |
| 2. Backend | Job-search endpoints and services, `ENABLE_LEGACY_JOB_EXTRACTION`, `beautifulsoup4`, regenerated API contracts, stale docs | Next |
| 3. Database | Drop tables with no remaining code (old Gmail/RSS/search tables), after confirming they exist and are empty in production | Later; Critical tier |

`job_listings` and `job_applications` cannot simply be dropped. The tracker reads job details
through `GET /api/v1/jobs/{id}` and `application_submissions` references `job_applications`.

## Phase 1: frontend (this change)

Risk tier: Standard to Significant. This is user-visible navigation and route removal.
There is no API, backend, data, auth or billing change.

### Removed

- **Route:** `/dashboard/jobs` (a static job-board link page); it now returns 404.
- **Header search:**
  - the "Search jobs and companies" input and mobile button;
  - the hijacked ⌘/Ctrl+F shortcut, so the browser's own find works again;
  - `JobSearchModal` and `JobSearchResults`;
  - `use-job-search`, which called the non-existent `/api/v1/search/`.
- **Sidebar:** the "Job search" group and the "Jobs" item. Applications moves into
  "Resume and LinkedIn".
- **Applications:**
  - the "Extract Job URL" buttons and panel;
  - the recently-extracted card;
  - `JobURLExtractor` and `JobStatusModal` with its hook;
  - `createExtractedApplication` and `ExtractedJobPayload`.
  - Extraction called `/jobs/extract-from-url`, which is unmounted in production.
- **`DashboardProvider`:** no longer loads `/jobs/stats` and `/jobs/recent-applications` on
  every dashboard load. It now provides only the profile, which is all `app/dashboard/page.tsx`
  uses.
- **`app/lib/api/jobs.ts`:** keeps only the tracker's `fetchRecentApplications` and
  `fetchJobDetails`.
- **Dead job UI with no importers (verified with an import-graph scan):**
  - `job-search`, `ats-job-search`, `ai-job-matches`, `applied-jobs-list`, `jobs-tab`;
  - `job-cleanup-manager`, `job-extraction-calendar`, `job-extraction-chart`;
  - `application-trend-chart`, `gmail-connection`, `virtualized-application-list`;
  - `dashboard-charts`, `dashboard-cards`, `preferences-analytics-card`,
    `skills-analytics-card`;
  - `profile-tab`, `preferences-form`, `overview`;
  - the legacy `sidebar`, `dashboard-header`, `dashboard-layout` and `main-nav`;
  - `lib/enhanced-api`, `lib/analytics-api`, the empty `contexts/dashboard-context`;
  - `app/types/job`, `app/types/stats` and `components/README.md`.

Deliberately not removed (not job search; possible separate cleanup): the dead profile-setup
modal chain (location/skills autocomplete), `team-switcher`, `user-nav` and `date-range-picker`.

### Kept

- `/dashboard/applications`: list, filters, details dialog and resume-version submission panel.
- Its endpoints: `GET /jobs/recent-applications`, `GET /jobs/{id}`, and
  `GET/PUT /jobs/applications/{id}/submission`.

### Acceptance and evidence (2026-12-11, local)

| Criterion | Check | Result |
| --- | --- | --- |
| No Jobs link or "Job search" group in either sidebar mode; Applications still reachable without the extractor | `career-workspace.spec.ts`, workspace on and off, Chromium + Mobile Chrome | Red before the change, green after |
| `/dashboard/jobs` returns 404 | `career-workspace.spec.ts` (legacy mode) | Red before, green after |
| No header job search; ⌘/Ctrl+F not intercepted; no dialog | `mvp-smoke.spec.ts` | Red before, green after |
| No regressions | `npm run test:e2e` | 35 passed |
| CI-selected specs | career-coach, evidence-notebook, linkedin-review, jd-tailor, career-workspace | 28 passed, 8 mode skips; workspace mode 8 passed, 2 skips |
| Frontend gates | `make verify-contracts lint-frontend typecheck build test-frontend-unit audit-frontend` | Passed; 339 unit tests, 93.33% statements, 0 vulnerabilities |

Unit test change: the URL-extraction model test was removed with the behaviour it covered.

### Independent review (fresh read-only reviewer)

No material findings. The reviewer re-ran `tsc` and `vitest` (339 passed) and confirmed no
dangling references or live importers of deleted files.

| Suggestion | Disposition |
| --- | --- |
| Remove the now-unused `DailyStatsResponse` and `JobApplicationStatusUpdate` | Done |
| Empty-state copy implied adding applications | Reworded |
| Stray blank line in the header | Removed |
| The ⌘/Ctrl+F check covers document-level handlers only | Accepted as is; the hijack was document-level |
| Unreachable outer `catch` in `refreshData` | Pre-existing and unused; left |

After the fixes: `tsc`, lint and 339 unit tests passed. `mvp-smoke` + `career-workspace`
(36 passed) and workspace mode on Chromium + Mobile Chrome (8 passed) were re-run.

### Rollout and rollback

Deploy the frontend before phase 2. Rollback: revert the commit. There is no data change.
