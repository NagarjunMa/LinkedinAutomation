# Prism Pro MVP Production Runbook

This is the supported operational runbook, updated for PRI-25 on 2026-09-25. Use it with
the [deployment entrypoint](../DEPLOYMENT.md) and
[release checklist](../DEPLOYMENT_READINESS_CHECKLIST.md). Public preview and
authenticated internal product testing are separate modes; neither green CI nor
historical smoke evidence authorizes a full product launch.

## Deployment Model

- Billing is disabled: `ENABLE_BILLING=false`.
- Stripe environment variables are optional until billing is enabled.
- Freemium allowance is `FREEMIUM_MONTHLY_CREDITS=90`. Verify the
  [monthly credit job](supabase-pg-cron-setup.md) uses the same amount.
- Supabase Storage uses one private bucket: `resume`.
- Railway backend is assumed to run as a single instance for MVP.
- No Redis or Celery service is required in the current topology. An approved
  shared/edge abuse-control design and load verification are required before
  multi-instance backend deployment; a broker alone is not sufficient.

## Backend Environment

Set these in Railway for the backend service:

```bash
ENVIRONMENT=production
SQLALCHEMY_DATABASE_URI=postgresql://...
SUPABASE_URL=https://<project-ref>.supabase.co
SUPABASE_ANON_KEY=<anon-key>
SUPABASE_SERVICE_ROLE_KEY=<service-role-key>
OPENAI_API_KEY=<openai-key>
CORS_ORIGINS=https://www.prismpro.live
PUBLIC_FRONTEND_ORIGIN=https://www.prismpro.live
PRISM_PRO_PUBLIC_PREVIEW_ONLY=true
BACKEND_REPLICA_COUNT=1
WEB_CONCURRENCY=1
SECRET_KEY=<32+ character secret>
ADMIN_USER_IDS=<comma-separated-supabase-user-ids>
SUPABASE_STORAGE_BUCKET=resume
FREEMIUM_MONTHLY_CREDITS=90
ENABLE_BILLING=false
```

Do not put `SUPABASE_SERVICE_ROLE_KEY` in any frontend environment.

## Frontend Environment

Set these in Railway/Vercel for the frontend service:

```bash
NEXT_PUBLIC_API_URL=https://api.prismpro.live
NEXT_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon-key>
NEXT_PUBLIC_SITE_URL=https://www.prismpro.live
NEXT_PUBLIC_FRONTEND_URL=https://www.prismpro.live
PRISM_PRO_PUBLIC_PREVIEW_ONLY=true
```

When production preview mode is enabled, backend validation requires the single
canonical HTTPS CORS origin and both declared process counts to be one. The flag
defaults to true, but code permits an explicit false value: keeping it true on the
public deployment is also an operator release requirement. Verify actual hosted
replica/process settings, not just environment declarations.

Railway public HTTP ingress replaces caller-supplied `X-Real-IP`. Waitlist and
preview analytics can use that address when the backend is the only service
in its Railway environment and all untrusted requests enter through the HTTP
edge. Verify those conditions and the absence of a TCP proxy or private
Railway Sandbox before setting
`RAILWAY_EDGE_RATE_LIMIT_ENVIRONMENT_ID` to that service's
`RAILWAY_ENVIRONMENT_ID`. Remove the setting before adding a private caller
or any route around the HTTP edge. For the split release workflow, place the
migration service in a separate Railway environment if the web service uses
this opt-in. Both services must still target the same Supabase database.
Railway private networking and TCP proxies
skip the header replacement. Keep one replica and one worker. Use a direct
Railway HTTP domain or DNS-only CNAME. Intake rejects `CF-Connecting-IP`
and `CF-Worker` because Railway can derive `X-Real-IP` from Cloudflare headers.

Rehearse on the isolated development backend. The opt-in also applies production
intake limits there. Submit synthetic honeypot requests from one client while
rotating Bearer, `X-Real-IP` and other forwarding headers. Expect three 202
responses and a fourth 429. Verify that a second network retains its own
budget and that the approved browser origin can read the 429. Public
`OPTIONS` requests use a separate budget. Other routes continue to use
their existing identity rules. Keep Uvicorn proxy trust restricted to
verified peers. [Railway HTTP ingress and private-network behavior](https://station.railway.com/questions/need-authoritative-client-ip-proxy-tru-090eac86)

## Public-preview release verification (PRI-5)

### Supabase Auth lockdown

In the PrismPro Supabase project, open **Authentication → General
Configuration** and disable both:

- **Allow new users to sign up**
- **Allow anonymous sign-ins**

The release verifier reads these settings through the Supabase Management API;
it does not attempt to create a real auth user. Use a short-lived personal
access token with Auth config read access and never commit it.

### Waitlist retention schedule

Enable Supabase Cron before applying the latest Alembic migration. Migration
`2026_09_07_waitlist_retention` creates or replaces a daily 03:17 UTC job named
`prismpro-waitlist-retention-daily`. It deletes only rows whose explicit
`retention_expires_at` deadline has passed.

If Cron was enabled after the migration, an authorized operator must review the
target and approve this narrowly scoped schedule change before executing it:

```sql
select cron.schedule(
  'prismpro-waitlist-retention-daily',
  '17 3 * * *',
  $$delete from public.waitlist_entries
    where retention_expires_at <= current_timestamp$$
);
```

Verify the job and recent execution history:

```sql
select jobid, schedule, command, active
from cron.job
where jobname = 'prismpro-waitlist-retention-daily';

select status, return_message, start_time, end_time
from cron.job_run_details
where jobid = (
  select jobid from cron.job
  where jobname = 'prismpro-waitlist-retention-daily'
)
order by start_time desc
limit 10;
```

Do not clear the retention gate until `cron.job_run_details` contains at least
one completed `succeeded` run for this job. If the daily run has not occurred
yet, leave the release pending and inspect it after the next 03:17 UTC run.

### Executable production gate

From an authorized operator machine with the production database URL and a
short-lived Supabase Management API token:

```bash
cd backend
export SQLALCHEMY_DATABASE_URI='postgresql://...'
export SUPABASE_ACCESS_TOKEN='sbp_...'
python scripts/verify_public_preview_release.py \
  --backend-url https://api.prismpro.live \
  --frontend-origin https://www.prismpro.live \
  --supabase-project-ref '<prismpro-project-ref>'
```

That default command is read-only. After reviewing the target project and
database, add `--write-smoke` to create one unique `example.com` waitlist row,
verify the 8 KiB limit, neutral duplicate response, unique persistence, and
burst limit, then delete only that generated row. Run the write smoke from an
approved test egress address with an unused waitlist submission budget. The
final request adds an unverified Bearer header and must still receive `429`.

Do not pass `--allow-http` in production. It exists only for local testing.

### Waitlist access and deletion requests

1. Accept requests only through `support@prismpro.live`.
2. Confirm control of the submitted address by sending a single-use nonce and
   requiring a reply from the same address. Do not disclose whether an address
   is present before verification.
3. Have an authorized operator query only the normalized email requested.
4. For access, return the record through an approved encrypted channel. For
   deletion, delete only that normalized email inside a transaction and record
   the request timestamp and outcome outside the waitlist table without copying
   the optional free-text response.
5. Have a second operator review destructive requests when practical. Never
   paste production records into Linear, GitHub, application logs, or chat.
6. Confirm completion to the requester without exposing internal identifiers.

## OAuth Redirects

These settings apply to an authorized internal product environment. Keep public
preview auth lockdown intact. For local testing, allow
`http://localhost:3000/api/auth/callback` in that environment's Supabase redirect
list and use localhost site URLs in the frontend environment. Google still
returns to the hosted Supabase callback below, not a localhost `/auth/v1/callback`.
See [Supabase Google OAuth](https://supabase.com/docs/guides/auth/social-login/auth-google)
and [redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls)
(checked 2026-09-18). Never copy callback tokens into a ticket.

Supabase Auth URL configuration for that internal environment (replace the
example host with its actual authorized origin):

- Site URL: `https://internal.example.com`
- Redirect URLs:
  - `https://internal.example.com/api/auth/callback`
  - `http://localhost:3000/api/auth/callback` for authorized local development

Google OAuth client:

- Authorized JavaScript origins: the internal origin and `http://localhost:3000`
  for authorized local development
- Authorized redirect URI:
  - `https://<project-ref>.supabase.co/auth/v1/callback`

## Storage Setup

Create a private Supabase Storage bucket:

- Name: `resume`
- Public: disabled
- Max file size: 10 MB
- MIME types:
  - `application/pdf`
  - `application/vnd.openxmlformats-officedocument.wordprocessingml.document`

Object paths must be user-scoped, for example:

```text
<user_id>/<resume_document_id>.<extension>
<user_id>/<export_id>.pdf
```

## RLS And Storage Audit

Run these read-only checks only against an authorized target before publication.
Store a sanitized pass/fail summary and reviewer in the release ticket, not raw
production identifiers or records. Include any additional exposed tables found
in the live schema; the list below is not a complete inventory. Retired tables
still need protection until a separately approved migration removes them.
The unused job-search and Gmail tables are removed by migration
`2026_12_13_drop_unused_tables`; follow the gated procedure in
[job-search-removal.md](job-search-removal.md#phase-3-database) before releasing it.

RLS does not replace grants or backend ownership checks, and privileged roles
can bypass it. See [Supabase RLS guidance](https://supabase.com/docs/guides/database/postgres/row-level-security)
(checked 2026-09-18). Test both allowed and denied operations with two sandbox
users; merely listing policy text is not an isolation test.

```sql
-- User-owned tables must have RLS enabled.
select schemaname, tablename, rowsecurity
from pg_tables
where schemaname = 'public'
  and tablename in (
    'users',
    'resume_documents',
    'resume_evaluations_v2',
    'resume_versions',
    'jd_evaluations',
    'resume_exports',
    'credit_ledger',
    'job_applications',
    'job_listings',
    'user_profiles'
  )
order by tablename;

-- Policies must enforce ownership predicates, not only TO authenticated.
select schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
from pg_policies
where schemaname = 'public'
  and tablename in (
    'users',
    'resume_documents',
    'resume_evaluations_v2',
    'resume_versions',
    'jd_evaluations',
    'resume_exports',
    'credit_ledger',
    'job_applications',
    'job_listings',
    'user_profiles'
  )
order by tablename, policyname;

-- Update policies should include WITH CHECK.
select tablename, policyname, cmd, with_check
from pg_policies
where schemaname = 'public'
  and cmd in ('UPDATE', 'ALL')
order by tablename, policyname;

-- Storage bucket must be private and named resume.
select id, name, public, file_size_limit, allowed_mime_types
from storage.buckets
where id = 'resume';

-- Storage policies must scope object paths by authenticated user.
select policyname, cmd, qual, with_check
from pg_policies
where schemaname = 'storage'
  and tablename = 'objects'
order by policyname;
```

Release is blocked if:

- Any user-owned table reports `rowsecurity=false`.
- A user-data policy grants broad `TO authenticated` access without a user
  ownership predicate.
- An update policy lacks a `WITH CHECK` clause.
- The `resume` bucket is public.
- Storage object policies do not enforce user-scoped paths.

For the private `resume` bucket, the backend service role performs uploads and
deletes. The `2026_11_09_resume_storage` migration adds restrictive policies that
deny browser-role inserts, updates, and deletes in this bucket even when a
permissive policy or table grant exists. The read policies allow authenticated
owners and keep other browser identities out of the bucket. Preserve other
buckets' access when reviewing Storage grants.

Set the `resume` bucket to private with a 10 MiB limit and a PDF/DOCX MIME allowlist
using the Supabase Storage API or dashboard. Verify with two synthetic accounts
that only the owner can read a fixture, both accounts are denied direct writes,
and app upload and delete still succeed. Delete all fixtures and verify cleanup.
Check that a browser cannot issue a new signed upload URL. Previously issued
[Supabase signed upload URLs](https://supabase.com/docs/reference/javascript/storage-from-createsigneduploadurl)
can remain valid for two hours. Allow that window to expire after the policy
change before closing the production gate.

When rolling back the app image, run the reviewed Alembic downgrade from the
candidate image before restoring the previous image. The downgrade retains the
Storage protections and moves the revision marker. Keep the bucket private.

### Historical 2026-06-30 audit (not current release evidence)

Result:

- All public tables report RLS enabled.
- User-owned write policies use ownership predicates and `WITH CHECK`.
- `resume` storage bucket is private.
- `resume` storage bucket allows only PDF and DOCX with a 10 MB limit.
- Storage object policies scope paths to the authenticated user's folder.
- `public.grant_monthly_credits(p_amount integer)` has `search_path=public`.
- Alembic production version is `8a7c2d19f4b3`.

That audit recorded this Supabase Security Advisor warning; recheck current state:

- Leaked password protection is disabled. This is not a blocker if password
  auth is disabled and Google OAuth is the only launch sign-in method. Enable
  it before offering email/password sign-in.

## Monthly Credits

The allowance is configured as 90 credits; scheduling is database-side, not a
Celery task. Do not use the old ad-hoc backfill SQL: checking for an existing row
does not by itself establish concurrency-safe balance updates.

Before enabling or changing a schedule/backfill, the backend/database owner must
inspect the installed grant function, its permissions, transaction/locking and
idempotency behavior against the current ledger, then test concurrent grant/debit
and repeat execution in an isolated PostgreSQL environment. Record the approved
SQL/revision, amount, schedule, successful execution and reviewer in Linear.
The historical monthly-credit setup guide is not authorization to mutate balances.
No monthly schedule or production balance was inspected or changed by PRI-18.

## Deployment Order

### Browser headers and development CORS

The frontend Proxy generates a fresh CSP script nonce for each HTML request and
passes it through the root layout to Next.js and `next-themes` scripts. This
requires dynamic HTML rendering in the current Next.js version, including the
public landing page; account for the loss of static HTML/CDN caching when
reviewing hosting cost and latency. Inline styles remain permitted because the
current React UI and sandboxed resume `srcDoc` preview use them. The policy
keeps `frame-ancestors 'none'`, `object-src 'none'`, and production HSTS. Site-wide
COEP/COOP/CORP headers are omitted because cross-origin isolation is not a
product requirement and can block the current auth and preview resources.

The backend permits credentialed development CORS only for exact configured
origins, defaulting to `http://localhost:3000` and
`http://127.0.0.1:3000`; a configured `*` is rejected. Production still requires
the explicit HTTPS origin list. Before a header rollout, inspect the delivered
CSP and browser console on the landing, login, authenticated dashboard, and
resume preview flows; exercise Supabase callback/confirmation and allowed and
denied CORS preflights. A CI or local smoke does not establish live Supabase
compatibility. If a header change breaks a required flow, revert the reviewed
header revision and investigate the blocked resource before reapplying it.

### Updating CI actions and the secret scanner

The release gates in [CI](../.github/workflows/ci.yml) use full action commit SHAs.
Each adjacent version comment identifies the upstream release reviewed when the SHA
was selected. To update an action, choose a published release in the publisher's
repository, inspect its release notes and action definition for input/runtime or
permission changes, resolve the tag to its commit (including annotated-tag
peeling), and verify the full SHA belongs to that repository. Update every use of
that action and its version comments together. Do not replace the SHA with a
branch or version tag. [GitHub's secure-use guidance](https://docs.github.com/en/actions/reference/security/secure-use)
explains why the full SHA is the immutable action reference.

TruffleHog runs directly from a digest-pinned container. Review the upstream
release, then resolve its matching `ghcr.io/trufflesecurity/trufflehog` image's
multi-platform digest with `docker buildx imagetools inspect`. Update the digest
and nearby release comment together, and verify the pulled image reports the
expected version. Do not fall back to `latest`. The upstream action wrapper's
PR/push defaults scan only the event's commit range, and its command cannot
express an omitted `--since-commit` argument when `head` is supplied. The
direct invocation instead uses `fetch-depth: 0`, `--branch "$GITHUB_SHA"`, no
`--since-commit`, and `--only-verified` to scan the full reachable history for
verified findings. A full-history scan may identify a verified legacy finding;
investigate and remediate it rather than narrowing the scan without an approved
security decision.

Run the focused CI pin test, inspect the complete workflow diff, and validate the
workflow syntax. After owner-authorized push, require the actual PR CI jobs to
pass, including the verified secret scan, PostgreSQL/Docker checks, and both
application suites. A local structural test cannot prove the hosted action and
container executed successfully. Roll back to the previously reviewed SHAs and
digest if an update breaks CI, then investigate before attempting another update.

1. Confirm CI is green on the PR branch.
2. Confirm the repository's dependency audits pass without unapproved exceptions.
3. Confirm CI builds backend, frontend and root multi-stage images, then verify
   the exact image selected by the deployment target.
4. Test the migration chain on clean and representative existing-schema staging
   databases; verify a backup and migration-specific rollback plan.
5. Obtain explicit operator approval and verify the target, backup and
   migration-specific recovery plan. Use the backend release instructions in
   [DEPLOYMENT.md](../DEPLOYMENT.md) for the target's configured release mode.
6. Verify Supabase auth redirects, RLS policies, and storage bucket.
7. Complete the backend release and verify the recorded migration and web results.
8. Deploy frontend.
9. Run the mode-specific smoke and record owner approval before publishing links.
   Do not disable public preview as an incidental deployment step.

## Rollback

1. Roll back frontend to the previous healthy deployment.
2. Redeploy a known healthy, schema-compatible backend revision with the
   approved restricted database URL and current web service settings.
   Railway's native rollback restores custom variables from the target
   deployment. For a split service, use it only after verifying the target
   already has the restricted configuration. [Railway rollback](https://docs.railway.com/deployments/deployment-actions#rollback)
3. Do not roll back migrations unless a migration-specific rollback has been
   reviewed and tested.
4. If credit grants are duplicated, do not delete ledger rows manually. Obtain
   approval for an audited reconciliation/compensating-entry plan with explicit
   identity, locking and idempotency checks.

## Manual MVP Smoke

Run these product checks on a separately authorized internal deployment, not the
public trailer. Record pass/fail, revision, environment, reviewer and timestamp.
Local browser tests do not constitute a fresh production smoke result.

- Google sign-in succeeds from the authorized internal origin and returns there.
- User row is created.
- User receives exactly 90 credits for the current month.
- PDF resume upload succeeds.
- DOCX resume upload succeeds.
- Resume evaluation debits 1 credit.
- JD tailor/analyze debits 2 credits.
- Pointer select/edit/apply persists the tailored JSON.
- Tailored resume library lists the company-specific resume.
- PDF download renders from saved JSON and debits 1 credit.
- Low/zero credit paths return `402`.
- Second test user cannot read the first user's resume, JD, export, profile, or application data.
- Job search, URL extraction and job-listing endpoints are removed; `/api/v1/jobs` serves only the Applications tracker.
- No Stripe/payment/top-up UI appears.

## Career Evidence release gate (PRI-60)

Run this gate on the authorized internal deployment before opening public access.
Record the frontend and backend commit SHAs, Railway deployment IDs, verified
Alembic head, previous healthy revisions and CI link in PRI-60. Check the active
revision of each service separately against its intended build. A healthy backend
can still be an older candidate. Use the deployment order and rollback procedures
above for the configured release mode.

Use two synthetic non-admin accounts in independent browser sessions. Record the
expected and observed result, pass/fail/blocked, reviewer and time for each check.
Keep raw résumés, transcripts, identities, tokens and signed URLs out of evidence.

All checks below remain pending on the deployed pair until the testing session records
the result for each workflow. Capture the request count on a fresh Profile load using
the browser Network panel. Record counts and status codes only.

| Check | Passing observation |
| --- | --- |
| Access and navigation | Both accounts can sign in internally. With the Career workspace enabled at frontend build time, desktop and mobile users can open Coach, Notebook and existing tools. The public preview continues to restrict signed-in access. |
| Résumé and Profile | Upload and evaluate a synthetic résumé. Profile labels the primary and archived rows correctly. Loading the list makes zero résumé-detail requests. Review shows findings and document parseability separately. Profile and the editor show no combined résumé score. |
| Coach and Notebook | Disconnect and reconnect a synthetic turn. The transcript has one user message and one final reply for that turn. A proposed claim becomes confirmed only after the owner's decision. |
| LinkedIn and targets | Upload a synthetic profile PDF, select a Career Target and inspect a recommendation and its evidence revision. Private evidence is excluded. Changing targets preserves the underlying evidence. |
| Tailor and artifacts | Preview an eligible grounded bullet with `suggest_wording=false`. Apply the deterministic wording, reopen the saved version and export it. Confirm the selected facts cite the expected current revisions. Also exercise controlled provider unavailability on the authorized internal candidate and verify safe recovery. |
| Isolation, invalidation and credits | Account B is denied access to A's saved version, preparation and export. Make one of A's cited claims private and supersede another. Verify fresh output excludes the withheld revisions and affected older artifacts are blocked. Record balances before and after a denied export and a successful billed operation. |
| Deletion and pilot consent | Exercise opt-in, feedback deletion and revocation with synthetic data. Verify readback and account isolation. Delete only the designated disposable fixtures or account and verify removal through the supported workflow. |

From the candidate backend directory, generate the aggregate report:

```sh
python -m app.evaluation.career tests/fixtures/career_eval/suite.json \
  tests/fixtures/career_eval/observations.json --release-readiness
```

Use the [evaluation guide](career-evidence-evaluation.md) to interpret the exit status.
Record separate candidate
measurements, the access-controlled holdout result and the blinded human comparison.
A passing synthetic replay alone leaves release thresholds blocked. Carry forward the
PRI-59 hosted ingress and recovery checks with their tested revision and outcome.

Record the owner's launch decision only after CI (including Docker image smoke and
secret scanning), deployed security checks and release measurements pass. For launch,
record the approved environment, audience, frontend build flag
(`NEXT_PUBLIC_PRISM_PRO_CAREER_WORKSPACE`) and public-preview settings on both
services. Verify the intended access with a signed-out browser and both test accounts.

If a gate fails, keep or restore restricted access, record the failing revision and
repeat the affected smoke on the corrected candidate. For a frontend regression,
restore the previous compatible frontend build. For backend recovery, preserve the
active schema, transcript key, credits and pilot withdrawal/deletion capability.
Verify health, access restrictions and the affected workflow after recovery. Follow
the [schema-specific deployment guidance](../DEPLOYMENT.md) before any database rollback.

### Development verification, 2026-12-04

Both Railway development services reached SUCCESS for main `8b3b2257431a43a48df35d20096bbfe01b1ece74`.
[Main CI passed](https://github.com/NagarjunMa/LinkedinAutomation/actions/runs/47397538661).
The frontend was already on that commit (deployment `0ab63ed0-cd9a-4563-8217-442d320cd3b0`).
The backend was deployed from a clean Git archive (deployment `b208fa5e-ca8a-468d-8180-95901cdf6610`).
Startup logs reported `2026_12_01_career_pilot`. After cutover, the public development
health endpoint returned HTTP 200 with a connected database.

An authenticated desktop Profile check during rollout showed one active and three
archived résumés and no combined score. The request count, mobile view and separate
account remain to be verified on the deployed pair. The candidate's local evaluation
replayed three synthetic cases with zero failures. Release readiness exited 1 with
12 blocked measurements and 15 blocked thresholds. Holdout and blinded human
comparison evidence remain outstanding.

### Railway configuration verified December 6, 2026

The following active deployments showed SUCCESS at `8b3b225`. Railway deployment
metadata and the configured preview flags were inspected read-only.

| Environment | Backend in `ample-perception` | Frontend in `passionate-curiosity` | Access configuration |
| --- | --- | --- | --- |
| Development | `development-backend / remarkable-reverence`, no pre-deploy command, readiness at `/health` | `development / pure-warmth`, no Railway health check | Public preview false on both services. Career workspace flag true on frontend. |
| Production | `production / LinkedinAutomation`, pre-deploy runs `sh scripts/migrate.sh`, readiness at `/health` | `production / LinkedinAutomation`, no Railway health check | Public preview true on both services. |

Before a release, refresh the active deployment IDs with
`railway deployment list -p PROJECT -e ENVIRONMENT -s SERVICE --limit 2 --json`
for each service above. Record its commit (or the verified archive revision),
previous healthy image, and effective flags. Keep backend and frontend releases
separate when ordering matters. Independent GitHub deployments can start together.

1. In development, apply any pending reviewed migration to the development database
   using the authorized migration procedure. Web startup checks the Alembic head.
   In production the observed web service runs the migration during pre-deploy.
   Follow the split-service procedure in [DEPLOYMENT.md](../DEPLOYMENT.md) only
   after confirming that the target has actually switched to that configuration.
2. Verify the backend revision, schema head and an HTTP 200 with a connected
   database at `/health` before exposing a dependent frontend. Verify the frontend
   revision and open the expected page in a browser. Rebuild the frontend when
   changing `NEXT_PUBLIC_PRISM_PRO_CAREER_WORKSPACE`. Keep both production
   preview flags true until the owner approves opening access.
3. If recovery is needed, identify the last successful compatible build **for that
   environment**. In Railway, open the service's Deployments tab and select the
   previous deployment's rollback action. It restores its image and custom variables.
   Check preview mode, credential scope and schema compatibility before confirming.
   If historical variables are unsafe or the deployment has aged out, release the
   reviewed compatible revision with current approved settings. Keep preview
   restrictions in effect during recovery and recheck health and browser access.
   [Railway deployment actions](https://docs.railway.com/deployments/deployment-actions)

The preceding development revisions were `99d0307` (backend) and `678aa5d`
(frontend). Both preceding production deployments were at `678aa5d`. These are
historical references. Their compatibility, retention and effective configuration
must be checked at rollback time. A live rollback rehearsal, the full two-account
smoke, release evaluations and owner launch approval remain pending.
