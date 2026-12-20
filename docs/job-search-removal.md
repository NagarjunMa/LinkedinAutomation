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
| 1. Frontend | Routes, navigation, header search, URL extractor, dead job UI, dashboard job-stats loading | Merged (PR #128) |
| 2. Backend | Job-search endpoints and services, `ENABLE_LEGACY_JOB_EXTRACTION`, `beautifulsoup4`, regenerated API contracts, stale docs | This branch: `chore/remove-job-search-backend` |
| 3. Database | Drop the seven tables with no remaining code, after a read-only production check | This branch: `chore/drop-unused-job-search-tables`; Critical tier |

`job_listings` and `job_applications` cannot simply be dropped. The tracker reads job details
through `GET /api/v1/jobs/{id}` and `application_submissions` references `job_applications`.

## Phase 1: frontend (merged)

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

## Phase 2: backend

Risk tier: Significant. This removes public API operations and a dependency. The only client
(this frontend) stopped calling them in phase 1. There is no schema, data, auth or billing
change; ownership checks on the kept endpoints are unchanged.

### Removed

- **Job-search and listing endpoints:**
  - `GET /jobs/`, `GET /jobs/counts`, `GET /jobs/stats`;
  - `POST /jobs/`, `POST /jobs/applications/{job_id}/apply`;
  - `PUT /jobs/{id}`, `DELETE /jobs/{id}`, `PUT /jobs/{id}/status`,
    `PUT /jobs/{id}/application-status`;
  - the hidden 410 stubs `POST /jobs/scrape` and `/jobs/cleanup/*`.
- **Service, repository and schema code used only by those endpoints:**
  - `JobApplicationService`: list, counts, stats, create, update, delete, apply, set-applied;
  - `JobRepository` methods: `list_owned`, `count_owned_by_status`, `all_owned`,
    `other_owner_count`, `remove_owned_associations`, `add`, `_filtered`;
  - schemas: `TimeRange`, `JobListingCreate`, `JobListingUpdate`, `JobAppliedUpdate`,
    `JobApplicationStatusUpdate`, `DailyJobStats`, `JobStats`, `RecentApplication`.
- **URL extraction stack:**
  - `endpoints/job_extraction.py`, `services/url_job_extractor.py`,
    `services/smart_job_scorer.py`, `services/job_cleanup_service.py`, `core/ai_service.py`;
  - the `ENABLE_LEGACY_JOB_EXTRACTION` setting.
- **Dependencies:**
  - `beautifulsoup4` and its `soupsieve` security floor; `pip-compile` removed only those
    lock entries.
  - Both are now in the retired-packages test. That replaces the obsolete soupsieve-floor test.
- **Contracts:** the regenerated OpenAPI/TypeScript contracts drop 11 operations and 12 schemas;
  nothing is added or changed.
- **Docs:** the stale job-search and Gmail docs (`SEARCH_FUNCTIONALITY`, `AI_JOB_MATCHING_GUIDE`,
  `EMAIL_*`, `REALTIME_EMAIL_MONITORING`, `GOOGLE_OAUTH_SETUP`). The local-infrastructure
  and runbook notes are updated.

### Kept: the read-only Applications tracker API

- `GET /jobs/recent-applications`
- `GET /jobs/{job_id}`
- `GET/PUT /jobs/applications/{id}/submission` (records which grounded resume version was sent)

The paged list `GET /jobs/applications/{user_id}` and the status write
`PUT /jobs/applications/{id}/status` had no client once the tracker became read-only. A review
flagged them as unused, so they were removed along with their service, repository, view and
schema code. A future manual-entry feature should design its own endpoint.

### Evidence (local)

| Check | Result |
| --- | --- |
| New smoke tests: the jobs API exposes exactly the tracker routes; removed and hidden routes are not served; the setting is retired | Red before (14 failed), green after |
| Tracker coverage kept: detail ownership and projection, owner context, recent scoped to the owner | Rewritten onto the kept endpoints; passed |
| `make verify-backend-ci` | Ruff clean; 1270 passed, 134 skipped, 80.30% coverage; pip-audit clean |
| `make audit-backend` with the machine's default Python 3.11.1 | Passes now; `soupsieve==4.1` had required at least 3.11.5 |

Frontend gate (`make verify-frontend-ci`) against the regenerated contracts passed:
contracts current, lint, typecheck, build, unit tests, MVP smoke (35) and the audit.

Independent review: no material findings. The reviewer re-ran 701 backend tests and
programmatically confirmed the contract diff is a pure removal. Its one stale coverage-config
comment was fixed. The loose `{404, 405, 422}` runtime check is backed by the exact
OpenAPI path and method equality test.

### Rollout and rollback

Deploy only after phase 1 is live. Rollback: revert the commit. No data or migration is involved.

## Phase 3: database

Risk tier: Critical (destructive schema change in production). This branch only adds a
reviewed migration and a read-only check. Nothing runs against production until the owner
authorizes each step below.

### Tables

A clean `alembic upgrade` of `2026_12_01_career_pilot` on PostgreSQL 17 was inspected. Seven
tables have no ORM model and no reference in `backend/app`, `scripts` or `tests`. No foreign
key, view, policy or trigger points into them; their only links point outward, to the live
`users` and `job_listings` tables.

| Table | Created by | Former use |
| --- | --- | --- |
| `search_results` | `0001_initial_core_schema` | job search results |
| `user_gmail_connections` | `0001_initial_core_schema` | Gmail OAuth link (**held access and refresh tokens**) |
| `email_events`, `email_sync_logs` | `0001_initial_core_schema` | Gmail sync |
| `email_scan_history`, `processed_emails` | `add_email_scanning_schema` | Gmail job-email parsing |
| `user_job_preferences` | `52127d5025ad` | job matching preferences |

Correction to the earlier inventory: `job_contacts`, `apollo_usage` and
`rss_feed_configurations` are already dropped by the upgrade of `e6c7d60b7492`.
`job_listings` and `job_applications` stay because the Applications tracker uses them.

### What this branch adds

- **`backend/scripts/check_unused_tables.py`:** a read-only check.
  - It connects to `SQLALCHEMY_DATABASE_URI`, the URL the release migration uses, falling back
    to `DATABASE_URL`. It prints the target host and database first, never credentials.
  - It runs in a READ ONLY transaction with a 30s statement timeout.
  - Per table, it reports whether the table exists, its row count, and any foreign key, view,
    or function body that names it. It never prints row contents.
  - Exit codes: 0 safe, 1 blocked, 2 no URL set, 3 the check could not complete.
- **Migration `2026_12_13_drop_unused_tables`:**
  - sets `lock_timeout` to 5s and `statement_timeout` to 60s, so it fails and rolls back
    instead of stalling queries on `users` and `job_listings`;
  - takes an exclusive lock on each existing table;
  - refuses with an error naming any table that still holds rows; the transaction rolls
    back, leaving the schema and version unchanged;
  - otherwise drops each table **without CASCADE**, so an unexpected dependent fails the
    migration instead of silently removing other objects.
  - Downgrade recreates the same empty tables from definitions captured by `pg_dump`, with
    row-level security enabled. The originals had none, and one table held OAuth tokens. The
    downgrade cannot restore data, and fails loudly if any of the tables already exists.
- An architecture test keeps the script's and the migration's table lists identical.

### Production procedure (each step needs owner authorization)

1. **Back up.** Take a Supabase backup or point-in-time recovery mark, and record its ID in
   the release ticket. Data in these tables can only come back from a backup.
2. **Read-only check, immediately before release.** From `backend/`, using the same
   connection string the release migration will use:
   `SQLALCHEMY_DATABASE_URI='…' python -m scripts.check_unused_tables`. Confirm the printed
   `Target:` host and database match the release target. Store only the SAFE/BLOCKED summary
   and counts in the ticket, not row data. The migration re-checks emptiness under lock, so
   rows written after the check still block the drop.
3. **If BLOCKED:** decide per table; this needs a separate approval. For
   `user_gmail_connections`, revoke the Google OAuth grants before deleting rows. Do not
   delete data as an incidental migration step.
4. **Release, in a low-traffic window.** Ship the backend through the normal release mode
   in `docs/production-mvp-runbook.md`, which runs `scripts/migrate.sh`. A lock timeout rolls
   the migration back; retry once the blocking session ends. Confirm
   `alembic current` shows `2026_12_13_drop_unused_tables`.
5. **Verify.** Re-run the check; every table should report `absent`.

Rollback: redeploy the previous backend (no code uses these tables). Run
`alembic downgrade 2026_12_01_career_pilot` only if an old revision needs the tables to exist;
that recreates them empty. Restore data only from the step-1 backup.

### Evidence (local, disposable PostgreSQL 17 on 127.0.0.1)

| Check | Result |
| --- | --- |
| `tests/integration/test_drop_unused_job_tables.py` (written red-first), covering:<br>• drops only the 7, and tolerates an already-missing table<br>• refuses and preserves when **any** of the 7 holds a row (parametrized)<br>• refuses rather than cascading into a dependent view<br>• times out quickly behind a held lock<br>• downgrade restores identical columns, defaults, keys, delete rules and index uniqueness<br>• script reports rows, absence, and foreign-key, view and function dependents | 16 passed; with the architecture and script unit tests, 22 |
| Mutation check: `DROP … CASCADE` | The cascade-guard test fails; restored |
| All CI PostgreSQL integration tests including the new file (added to `ci.yml`) | 123 passed, 3 skipped (they need CI's container) |
| CLI walk-through | SAFE (exit 0); BLOCKED with the OAuth warning (exit 1); migration refused; drop applied; all tables absent |
| `make verify-backend-ci` | Ruff clean; 1267 passed; 80.23% coverage; pip-audit clean |

Independent review (fresh reviewer, Critical tier): no data-loss defect. Material findings were
all fixed: a missing CASCADE regression test, the check and migration reading different URL
variables, and no lock timeout. Also applied: a function-body scan, the script's statement
timeout and error exit code, deeper downgrade-fidelity checks, an architecture check that
`RECREATE_TABLES` covers all 7 tables, and RLS on downgrade.

The first revision ID was 33 characters, longer than the 32 that `alembic_version` allows. The
tests caught it before production and it was shortened.

## Update 2026-12-19: Applications is no longer linked

The read-only Applications page had no way to record an application, so a first-time user always saw it empty. It is removed from the menu, the dashboard cards and the getting-started guide until recording exists. The page still opens at `/dashboard/applications`; no code or data was deleted.
