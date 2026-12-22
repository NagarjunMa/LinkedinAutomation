# Profile Target Feeds Resume Tools Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the Profile target (role, market, optional job description) the one source the resume check, bullet rewriter and tailoring read, and show the user what was used and where profile and resume differ.

**Architecture:** Two nullable columns on `user_profiles`, exposed through the existing preferences API. The check screen reads the profile and sends market and job description with the evaluate request; the server only validates and forwards them to the unchanged evaluator. Tailoring reads the market on the server as a template fallback. Differences are computed in the browser.

**Tech Stack:** FastAPI, SQLAlchemy, Alembic, Pydantic v2, pytest; Next.js 16, React, TypeScript, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-19-profile-target-feeds-resume-tools-design.md`

**Rules for every task**
- Branch `feature/profile-target-feeds-resume-tools`. No AI attribution in commits.
- Owner approval is needed before any commit and before any paid model run.
- Backend tests: `cd backend && OPENAI_API_KEY=test SUPABASE_URL=https://test.supabase.co SUPABASE_ANON_KEY=test SUPABASE_SERVICE_ROLE_KEY=test DATABASE_URL=sqlite:///:memory: .venv-dev/bin/python -m pytest <path> -q --no-cov`.
- Frontend tests: `cd frontend && npx vitest run <path>`.
- Do not change any prompt text or `DEFAULT_MANIFESTS`.
- Write each test first, watch it fail for the stated reason, then implement.

## File map

| File | Change |
| --- | --- |
| `backend/migrations/versions/2026_12_19_profile_target.py` | Create: add `target_market`, `target_job_description` |
| `backend/app/models/job.py` | `UserProfile` gains the two columns |
| `backend/app/schemas/profile.py` | Preferences schemas gain the two fields |
| `backend/app/application/profile_service.py` | History marker for the job description |
| `backend/app/application/profile_views.py` | Profile read returns the two fields |
| `backend/app/api/v1/endpoints/resumes_v2.py` | `EvalRequest.country`, `EvalRequest.job_description` |
| `backend/app/application/resume_service.py` | `evaluate` forwards them |
| `backend/app/application/jd_service.py` | Template fallback from profile market |
| `frontend/src/lib/guide-content.ts` | `LIMITS.targetJdMax`, target help text |
| `frontend/src/lib/profile-target.ts` | Create: read the Profile target; resume/profile differences |
| `frontend/src/app/dashboard/profile/page.tsx` | Target fields in the preferences editor |
| `frontend/src/app/onboarding/page.tsx` | Save target to profile; corrected text |
| `frontend/src/app/dashboard/page.tsx` | Corrected banner text |
| `frontend/src/app/lib/api/resume-v2.ts` | `evaluate` sends `country`, `job_description` |
| `frontend/src/app/dashboard/resume/[id]/edit/page.tsx` | Pre-fill, checkbox, "Checked against", differences |

---

### Task 1: Migration and model

**Files:** create `backend/migrations/versions/2026_12_19_profile_target.py`; modify `backend/app/models/job.py`; test `backend/tests/migrations/` (follow the newest existing migration test there; if the folder has none, add `backend/tests/models/test_profile_target_columns.py`).

- [ ] **Step 1: Failing test**

```python
# backend/tests/models/test_profile_target_columns.py
from app.models.job import UserProfile


def test_profile_stores_target_market_and_job_description(db_session):
    db_session.add(UserProfile(user_id="u-target", target_market="IN", target_job_description="Build APIs"))
    db_session.commit()
    row = db_session.query(UserProfile).filter_by(user_id="u-target").one()
    assert (row.target_market, row.target_job_description) == ("IN", "Build APIs")
```

Run it. Expected: FAIL, `'target_market' is an invalid keyword argument`.

- [ ] **Step 2: Model**

In `UserProfile`, after `company_size_preference`:

```python
    # Target the resume check, rewriter and tailoring read. Role is desired_roles[0].
    target_market = Column(String(8))
    target_job_description = Column(Text)
```

- [ ] **Step 3: Migration**

```python
"""Add the profile target market and job description."""

import sqlalchemy as sa
from alembic import op

revision = "2026_12_19_profile_target"
down_revision = "2026_12_13_drop_unused_tables"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("user_profiles", sa.Column("target_market", sa.String(8), nullable=True))
    op.add_column("user_profiles", sa.Column("target_job_description", sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column("user_profiles", "target_job_description")
    op.drop_column("user_profiles", "target_market")
```

Confirm `down_revision` is the current head: `cd backend && .venv-dev/bin/alembic heads` must print one head, `2026_12_19_profile_target`. If the repo has a migration-chain test, run it.

- [ ] **Step 4:** Run the test; expected PASS. Run `pytest tests/migrations -q --no-cov` if present.
- [ ] **Step 5:** Commit `feat(profile): add target market and job description columns`.

---

### Task 2: Preferences API

**Files:** `backend/app/schemas/profile.py`, `backend/app/application/profile_service.py`, `backend/app/application/profile_views.py`; test in the existing preferences test file (find with `grep -rl "preferences" backend/tests/api/v1`).

- [ ] **Step 1: Failing tests** (reuse that file's client, auth and user-id fixtures)

```python
def test_preferences_save_and_return_the_target(client, auth_headers, test_user_id):
    saved = client.put(f"/api/v1/user-profiles/{test_user_id}/preferences", headers=auth_headers,
                       json={"desired_roles": ["Backend Engineer"], "target_market": "IN",
                             "target_job_description": "  Build and run payment APIs.  "})
    assert saved.status_code == 200, saved.text
    assert saved.json()["target_market"] == "IN"
    assert saved.json()["target_job_description"] == "Build and run payment APIs."


def test_empty_job_description_clears_it(client, auth_headers, test_user_id):
    path = f"/api/v1/user-profiles/{test_user_id}/preferences"
    client.put(path, headers=auth_headers, json={"target_job_description": "Something"})
    cleared = client.put(path, headers=auth_headers, json={"target_job_description": "   "})
    assert cleared.json()["target_job_description"] is None


def test_over_long_job_description_and_unknown_market_are_rejected(client, auth_headers, test_user_id):
    path = f"/api/v1/user-profiles/{test_user_id}/preferences"
    assert client.put(path, headers=auth_headers, json={"target_job_description": "x" * 6001}).status_code == 422
    assert client.put(path, headers=auth_headers, json={"target_market": "FR"}).status_code == 422


def test_history_never_stores_the_job_description_text(client, auth_headers, test_user_id, db_session):
    from app.models.job import ProfileChangeHistory
    path = f"/api/v1/user-profiles/{test_user_id}/preferences"
    client.put(path, headers=auth_headers, json={"desired_roles": ["Engineer"]})
    client.put(path, headers=auth_headers, json={"target_job_description": "SECRET POSTING TEXT"})
    rows = db_session.query(ProfileChangeHistory).filter_by(field_changed="target_job_description").all()
    assert [row.new_value for row in rows] == ["(19 characters)"]
    assert all("SECRET" not in (row.old_value or "") + (row.new_value or "") for row in rows)
```

(Import `ProfileChangeHistory` from wherever the service imports it.) Run. Expected: FAIL, extra field forbidden (422 on the first test).

- [ ] **Step 2: Schemas**

```python
MAX_TARGET_JD_CHARS = 6000  # what the evaluator reads; reject longer text instead of cutting it
TargetMarket = Literal["US", "IN"]


class JobPreferencesResponse(BaseModel):
    desired_roles: Optional[List[str]] = None
    preferred_locations: Optional[List[str]] = None
    salary_range_min: Optional[int] = None
    salary_range_max: Optional[int] = None
    target_market: Optional[TargetMarket] = None
    target_job_description: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)
```

In `JobPreferencesUpdate` add:

```python
    target_job_description: Annotated[str, StringConstraints(strip_whitespace=True, max_length=MAX_TARGET_JD_CHARS)] | None = None

    @field_validator("target_job_description")
    @classmethod
    def empty_job_description_clears(cls, value: str | None) -> str | None:
        return value or None
```

Add the needed imports (`Literal`, `StringConstraints`, `field_validator`). A stored `target_market` outside the literal would break reads: the column is new, so none exists.

- [ ] **Step 3: History marker**

In `ProfileApplicationService._apply_updates`, replace the `_record_change` call with:

```python
            if field == "target_job_description":
                # A posting can be long and is not the user's own data: record that it changed, not its text.
                old_value, value_for_history = _length_marker(old_value), _length_marker(value)
                self._record_change(user_id, field, old_value, value_for_history)
            else:
                self._record_change(user_id, field, old_value, value)
```

and add at module level:

```python
def _length_marker(text: str | None) -> str:
    return f"({len(text):,} characters)" if text else "(removed)"
```

Check `save_preferences`' create branch (new profile row): it records no history today, so no text is stored there.

- [ ] **Step 4: Profile read**

In `profile_views.py`, where preferences are assembled for the profile response, add `target_market` and `target_job_description` from the row (and `None` in the empty-profile default). If the response schema (`UserProfileResponse` / `UserProfileBase`) lists preference fields, add the two there too.

- [ ] **Step 5:** Run the four tests; expected PASS. Run the whole profile test file.
- [ ] **Step 6:** Commit `feat(profile): save a target market and job description with preferences`.

---

### Task 3: Evaluate accepts market and job description

**Files:** `backend/app/api/v1/endpoints/resumes_v2.py`, `backend/app/application/resume_service.py`; tests `backend/tests/application/test_resume_evaluate_target_context.py` and `backend/tests/api/v1/test_resumes_v2.py`.

- [ ] **Step 1: Failing service test** (reuse the `workflow` fixture used in that file)

```python
@pytest.mark.asyncio
async def test_free_text_check_passes_market_and_job_description(workflow):
    await workflow.service.evaluate("doc-1", "Backend Engineer", "owner", country="IN", job_description="Run payment APIs")
    kwargs = workflow.evaluator.call_args.kwargs
    assert kwargs["location"] == "India"
    assert kwargs["job_description"] == "Run payment APIs"


@pytest.mark.asyncio
async def test_free_text_check_without_them_sends_none(workflow):
    await workflow.service.evaluate("doc-1", "Backend Engineer", "owner")
    kwargs = workflow.evaluator.call_args.kwargs
    assert (kwargs["location"], kwargs["job_description"]) == (None, None)
```

Run. Expected: FAIL, unexpected keyword `country`.

- [ ] **Step 2: Service**

Add keyword-only parameters `country: str | None = None, job_description: str | None = None` to `ResumeApplicationService.evaluate`. Where `evaluate_resume` is called:

```python
                    seniority=target.seniority if target else None,
                    location=target.location if target else _MARKET_NAMES.get(country or ""),
                    job_description=job_description if target is None else saved_job_description,
```

Rename the existing local `job_description` (read from the saved target) to `saved_job_description` so the parameter is not shadowed. Module level:

```python
_MARKET_NAMES = {"US": "US", "IN": "India"}  # the evaluator's market notes key on these words
```

- [ ] **Step 3: Failing API test**

```python
def test_evaluate_rejects_market_or_posting_with_a_saved_target(client, auth_headers, uploaded_resume_doc):
    path = f"/api/v1/resumes/{uploaded_resume_doc.id}/evaluate"
    for extra in ({"country": "IN"}, {"job_description": "x" * 60}):
        assert client.post(path, headers=auth_headers, json={"target_id": "t-1", **extra}).status_code == 422
    assert client.post(path, headers=auth_headers,
                       json={"target_role": "Engineer", "job_description": "x" * 6001}).status_code == 422
    assert client.post(path, headers=auth_headers, json={"target_role": "Engineer", "country": "FR"}).status_code == 422
```

- [ ] **Step 4: Request model**

In `EvalRequest` add:

```python
    country: Literal["US", "IN"] | None = None
    job_description: str | None = Field(default=None, max_length=6000)

    @model_validator(mode="after")
    def target_owns_its_context(self) -> "EvalRequest":
        if self.target_id is not None and (self.country is not None or self.job_description is not None):
            raise ValueError("A saved target supplies its own market and job description")
        return self
```

and pass `country=body.country, job_description=(body.job_description or "").strip() or None` to `service.evaluate`. Read the existing `EvalRequest` validators and the `json_schema_extra` block first so the new validator does not conflict with the "exactly one of target_role / target_id" rule.

- [ ] **Step 5:** Run both test files; expected PASS.
- [ ] **Step 6:** Commit `feat(evaluate): judge a free-text check against a market and job description`.

---

### Task 4: Tailoring page format from the profile market

**Files:** `backend/app/application/jd_service.py`; test beside the existing apply tests (find with `grep -rn "suggested_template" backend/tests | head`).

- [ ] **Step 1: Failing test**

Using that file's apply fixture, set the saved evaluation's `extracted_requirements["country_hint"] = "other"`, add `UserProfile(user_id=<owner>, target_market="IN")`, apply, and assert the response's `suggested_template` starts with `"in-"`. A second test without a profile row asserts today's template is unchanged.

- [ ] **Step 2: Implement**

In `apply` (the block that computes `country_hint`), replace

```python
        country_hint = requirements.get("country_hint", "US")
```

with

```python
        country_hint = requirements.get("country_hint", "US")
        if country_hint not in ("US", "IN"):
            # The posting named no usable country: fall back to the market the user chose in Profile.
            market = self.session.scalar(select(UserProfile.target_market).where(UserProfile.user_id == user_id))
            country_hint = market or country_hint
```

Import `UserProfile` from `app.models.job`. Do the same in the grounded apply path only if it computes a template from `country_hint` the same way; otherwise leave it.

- [ ] **Step 3:** Run; expected PASS. Run the jd application and API test folders.
- [ ] **Step 4:** Commit `feat(tailor): choose the page format from the profile market when the posting names no country`.

---

### Task 5: Contract and shared frontend pieces

**Files:** generated contract; `frontend/src/lib/guide-content.ts`; create `frontend/src/lib/profile-target.ts` and its test; `frontend/src/app/lib/api/resume-v2.ts`.

- [ ] **Step 1:** From the repo root run `make contracts-generate`. Expected diff: the two preference fields and the two `EvalRequest` fields only.

- [ ] **Step 2: guide-content**

Add to `LIMITS`: `targetJdMax: 6_000,` and to the contract test:

```ts
  it('matches the profile target limits in the API contract', () => {
    expect(text(schemas.JobPreferencesUpdate.properties.target_job_description).maxLength).toBe(LIMITS.targetJdMax);
    expect(text(schemas.EvalRequest.properties.job_description).maxLength).toBe(LIMITS.targetJdMax);
  });
```

Add:

```ts
export const PROFILE_TARGET = {
  role: 'The first role is the one the resume check, bullet rewrites and tailoring use.',
  market: 'US or India. The resume check applies that market’s norms, and tailoring uses it for the page format when a posting names no country.',
  jobDescription: `Optional. Paste a posting to have the resume check judge your resume against it. Up to ${n(LIMITS.targetJdMax)} characters.`,
  useJobDescription: (length: number) => `Use the job description from your profile (${n(length)} characters)`,
  resumeIsSent: 'Your resume is what gets sent. Change whichever one is wrong.',
} as const;
```

- [ ] **Step 3: Failing test for `profile-target.ts`**

```ts
// frontend/src/lib/__tests__/profile-target.test.ts
import { describe, expect, it } from 'vitest';
import { profileTarget, resumeDifferences } from '@/lib/profile-target';

describe('profileTarget', () => {
  it('reads role, market and job description, tolerating a profile without them', () => {
    expect(profileTarget({ desired_roles: [' Backend Engineer ', 'SRE'], target_market: 'IN', target_job_description: 'Run APIs' }))
      .toEqual({ role: 'Backend Engineer', market: 'IN', jobDescription: 'Run APIs' });
    expect(profileTarget({})).toEqual({ role: '', market: undefined, jobDescription: '' });
    expect(profileTarget(null)).toEqual({ role: '', market: undefined, jobDescription: '' });
    expect(profileTarget({ target_market: 'FR' })).toEqual({ role: '', market: undefined, jobDescription: '' });
  });
});

describe('resumeDifferences', () => {
  const contact = { name: 'Jane  Doe', email: 'jane@work.example', phone: '555' };

  it('finds nothing when resume and profile agree, ignoring case and spacing', () => {
    expect(resumeDifferences(contact, { name: 'jane doe', email: 'JANE@work.example' })).toEqual([]);
  });

  it('points out a different name and email', () => {
    expect(resumeDifferences(contact, { name: 'Janet Doe', email: 'jane@home.example' })).toEqual([
      'The name on your resume (Jane  Doe) differs from your profile (Janet Doe).',
      'The email on your resume differs from your account email.',
    ]);
  });

  it('points out missing contact details and skips comparisons with nothing to compare', () => {
    expect(resumeDifferences({ name: 'Jane Doe', email: null, phone: null }, { name: '', email: 'a@b.example' })).toEqual([
      'Your resume has no email. Recruiters need a way to reach you.',
      'Your resume has no phone number. Recruiters need a way to reach you.',
    ]);
  });
});
```

- [ ] **Step 4: Implement**

```ts
// frontend/src/lib/profile-target.ts
export type Market = 'US' | 'IN';
export interface ProfileTarget { role: string; market: Market | undefined; jobDescription: string }

type Preferences = { desired_roles?: string[] | null; target_market?: string | null; target_job_description?: string | null };

/** The target the resume tools read. Tolerates an older backend or an unset profile. */
export function profileTarget(preferences: Preferences | null | undefined): ProfileTarget {
  const market = preferences?.target_market;
  return {
    role: preferences?.desired_roles?.find((role) => role.trim())?.trim() ?? '',
    market: market === 'US' || market === 'IN' ? market : undefined,
    jobDescription: preferences?.target_job_description?.trim() ?? '',
  };
}

const same = (a: string, b: string) => a.trim().replace(/\s+/g, ' ').toLowerCase() === b.trim().replace(/\s+/g, ' ').toLowerCase();

/** Differences that affect an application. Computed in the browser; nothing is sent anywhere. */
export function resumeDifferences(
  contact: { name?: string | null; email?: string | null; phone?: string | null },
  profile: { name?: string | null; email?: string | null },
): string[] {
  const found: string[] = [];
  if (contact.name && profile.name && !same(contact.name, profile.name)) {
    found.push(`The name on your resume (${contact.name}) differs from your profile (${profile.name}).`);
  }
  if (contact.email && profile.email && !same(contact.email, profile.email)) {
    found.push('The email on your resume differs from your account email.');
  }
  if (!contact.email) found.push('Your resume has no email. Recruiters need a way to reach you.');
  if (!contact.phone) found.push('Your resume has no phone number. Recruiters need a way to reach you.');
  return found;
}
```

- [ ] **Step 5: API client**

In `resumeV2Api.evaluate` add a fifth parameter `context?: { country?: 'US' | 'IN'; jobDescription?: string }` and, only when no `targetId` is used, spread `...(context?.country ? { country: context.country } : {}), ...(context?.jobDescription ? { job_description: context.jobDescription } : {})` into the body. Update `useEvaluateResume` in `src/hooks/use-resume.ts` to pass it through, and extend `src/app/lib/api/__tests__/resume-v2.test.ts` with one case asserting the body with and without a target.

- [ ] **Step 6:** Run the lib and api tests; expected PASS. `npx tsc --noEmit -p .` clean.
- [ ] **Step 7:** Commit `feat(profile): shared target reader, differences check and evaluate context`.

---

### Task 6: Profile page target fields

**Files:** `frontend/src/app/dashboard/profile/page.tsx`, `types.ts`; test `frontend/src/app/dashboard/profile/__tests__/` (extend the existing page test; create one mirroring its mocks if none exists).

- [ ] **Step 1: Failing test**: open the preferences editor; assert a "Target market" select with US and India, a "Job description" box whose description contains "Up to 6,000 characters", a counter, that 6,001 characters disables Save and shows "1 over the limit", and that saving sends `{ target_market: 'IN', target_job_description: '<text>' }` in the preferences patch.

- [ ] **Step 2: Implement**
  - `JobPreferences` type gains `market: '' | 'US' | 'IN'` and `jobDescription: string`; `profilePreferences()` fills them from the response.
  - In the preferences editor add a native `<select id="profile-market">` (options: "Not set", "US", "India") and a `<Textarea id="profile-target-jd">` without `maxLength`, each with `<FieldHelp>` from `PROFILE_TARGET` and, for the textarea, `<CharCount value={editedPrefs.jobDescription.trim().length} max={LIMITS.targetJdMax} />`. Add `PROFILE_TARGET.role` as help under the roles input.
  - In `handleSavePrefs` add to the patch when changed: `target_market: editedPrefs.market || null` and `target_job_description: editedPrefs.jobDescription.trim() || null`. Disable Save while the job description is over the limit.
  - In the read-only view show "Target market" and "Job description: n characters" (or "Not set").

- [ ] **Step 3:** Run; expected PASS.
- [ ] **Step 4:** Commit `feat(profile): edit the target market and job description`.

---

### Task 7: Onboarding and corrected text

**Files:** `frontend/src/app/onboarding/page.tsx`, `frontend/src/app/dashboard/page.tsx`; tests for onboarding (create `frontend/src/app/onboarding/__tests__/page.test.tsx` mocking `@/lib/supabase`, `next/navigation`, `@/contexts/auth-context` and `@/app/lib/api/profile`).

- [ ] **Step 1: Failing tests**: (a) completing onboarding calls `profileApi.savePreferences(userId, { desired_roles: ['Staff Engineer'], target_market: 'IN' })` and navigates to `/dashboard`; (b) when `savePreferences` rejects, it still navigates and shows no error; (c) step 1 shows "It is not sent to the AI." and step 2 shows "Change them any time in Profile."; (d) the dashboard banner shows "Set your target role and market in Profile."

- [ ] **Step 2: Implement**
  - In `handleComplete`, after the Supabase `updateUser` succeeds: `await profileApi.savePreferences(user.id, { desired_roles: [formData.targetRole.trim()], target_market: formData.targetCountry }).catch(() => undefined);` (only send `target_market` when it is `US` or `IN`; check the values the country select offers).
  - Replace the step 1 and step 2 paragraphs and the dashboard banner paragraph with the texts in the spec. Update `src/app/dashboard/__tests__/guide-entry.test.tsx` if it asserted the old banner.

- [ ] **Step 3:** Run; expected PASS.
- [ ] **Step 4:** Commit `feat(onboarding): save the target to the profile and say what it is used for`.

---

### Task 8: Check screen

**Files:** `frontend/src/app/dashboard/resume/[id]/edit/page.tsx`; test `…/edit/__tests__/page.test.tsx` (add `vi.mock('@/app/lib/api/profile', …)` with a `getProfile` mock returning preferences).

- [ ] **Step 1: Failing tests**
  1. With profile `{ desired_roles: ['Backend Engineer'], target_market: 'IN', target_job_description: 'Run payment APIs' }` and no cached editor state: the role box shows "Backend Engineer", the country select shows IN, a checked checkbox reads "Use the job description from your profile (16 characters)", and a link "Change in Profile" points to `/dashboard/profile`.
  2. Evaluate sends `context: { country: 'IN', jobDescription: 'Run payment APIs' }`; after unticking the checkbox it sends no `jobDescription`. With a saved target selected it sends no context.
  3. After a check: "Checked against: Backend Engineer · India · job description from your profile". After editing the role box: the line shows the edited role without "(from your profile)".
  4. Cached editor state (`targetRole: 'Data Engineer'`) wins over the profile role.
  5. The rewrite modal receives `jdContext: 'Run payment APIs'` when the box is ticked.
  6. Differences: resume contact name "Synthetic", profile name "Someone Else" shows the name line and `PROFILE_TARGET.resumeIsSent`; equal names and present email and phone show no notice.
  7. `getProfile` rejecting leaves "Software Engineer" / "US" and no checkbox, and shows no error.

- [ ] **Step 2: Implement**
  - Load the profile once per mount: `profileApi.getProfile(userId)` in an effect with a `current` flag; on success `setProfile(profileTarget(response.preferences ?? response))` (read `profileApi.getProfile`'s return shape first and pass the object that holds `desired_roles`); on failure do nothing.
  - Track whether the user typed: `roleEdited`, `marketEdited` refs set in the two `onChange` handlers and when cached editor state supplied a role. When the profile arrives and the value was not edited or restored, set it from the profile.
  - State `useProfileJd` default `true`. Render the checkbox and link only when `profile.jobDescription` is non-empty and no saved target is selected.
  - `runEvaluate`: when `!targetId`, pass `context: { country: country as Market, jobDescription: useProfileJd ? profile.jobDescription : undefined }`. Record what was sent in `checkedAgainst` state on success.
  - Render under the results heading: `Checked against: {role}{fromProfile(role)} · {marketName} · job description from your profile` (omit the last part when not sent). With a saved target: `Checked against your saved target: {role_family}`.
  - Pass `jdContext={!targetId && useProfileJd ? profile.jobDescription || undefined : undefined}` to `RewriteModal`.
  - Differences: `resumeDifferences(doc.contact, { name: user.user_metadata?.full_name, email: user.email })` (the page's wrapper already has `user` from `useAuth`; pass `profileName` and `accountEmail` into `ResumeEditor` as props). Render as a `role="note"` block with a heading "Your profile and resume differ", the lines, and `PROFILE_TARGET.resumeIsSent`.
  - The country select gains `<FieldHelp>` with `PROFILE_TARGET.market`.

- [ ] **Step 3:** Run; expected PASS. Run the whole frontend unit suite.
- [ ] **Step 4:** Commit `feat(check): use the profile target and show what was used`.

---

### Task 9: Guide text, end-to-end, gates, paid check

- [ ] **Step 1:** In `guide-content.ts`, change the check step's `needs` to start "Uses the target role and market from your Profile." and keep the cost and time. Update `guide-content.test.ts` if it asserts that string.
- [ ] **Step 2:** Add to `tests/e2e/first-time-guide.spec.ts` a test that mocks `GET /api/v1/user-profiles/*` with a target, seeds a resume in session storage as `resume-polish.spec.ts` does, opens the check screen and asserts the pre-filled role, the checkbox and, after a mocked evaluate, the "Checked against" line. Mock shapes must match the real responses.
- [ ] **Step 3:** `make verify-backend-ci` and `make verify-frontend-ci`; run the CI end-to-end command from `.github/workflows/ci.yml` in both workspace modes.
- [ ] **Step 4:** Update `docs/model-manifests.md` with a short section "Free-text check context (2026-12)": the two new inputs, prompts unchanged, and a table left for the paid check.
- [ ] **Step 5: Paid check, only with the owner's approval.** Three synthetic resumes from `backend/tests/golden` fixtures, each evaluated three ways (no market; `IN`; a synthetic 1,500-character posting), 9 calls. Record readiness label and whether findings cite the posting. Never use a real resume.
- [ ] **Step 6:** Commit `docs(models): record the free-text check context and its paid check`.

## Self-review against the spec

| Spec section | Task |
| --- | --- |
| Storage, migration | 1 |
| Profile API, history marker | 2 |
| Resume check inputs and validation | 3 |
| Tailoring fallback | 4 |
| Contract, shared reader, differences, client | 5 |
| Profile page | 6 |
| Onboarding, corrected text | 7 |
| Check screen: pre-fill, checkbox, line, differences, rewriter | 8 |
| Guide text, end-to-end, gates, paid check | 9 |
