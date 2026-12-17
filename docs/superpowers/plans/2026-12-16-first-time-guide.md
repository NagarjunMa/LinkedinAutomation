# First-Time Guide Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give a first-time user a getting-started checklist, visible field limits and a plain explanation of what the resume check looks at, for the resume path (upload, check, tailor, apply, export).

**Architecture:** One content module holds every guide string and limit number; one storage module keeps per-user progress in `localStorage`; three small components render them. Existing screens call `markGuideStep` where an action already succeeds. Frontend only: no backend, schema or API contract change.

**Tech Stack:** Next.js 16 (read `frontend/node_modules/next/dist/docs/` before using any Next API you are unsure of), React, TypeScript, Tailwind, Radix `collapsible`, Vitest + Testing Library (happy-dom), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-16-first-time-guide-design.md`

**Rules for every task**
- Work in `frontend/` on branch `feature/first-time-guide`. All paths below are relative to `frontend/`.
- Commit messages carry no AI attribution of any kind.
- Do not touch backend files or `src/generated/`.
- Run a single test file with `npx vitest run <path>`.
- A guide call must never be able to fail the user action it follows.

## File map

| File | Responsibility |
| --- | --- |
| Create `src/lib/guide-content.ts` | All guide text, limits and credit costs |
| Create `src/lib/guide-progress.ts` | Read/write per-user progress in `localStorage` |
| Create `src/components/guide/field-help.tsx` | `FieldHelp`, `CharCount` |
| Create `src/components/guide/check-areas.tsx` | "What this check looks at" panel |
| Create `src/components/guide/getting-started.tsx` | Dashboard checklist |
| Modify `src/app/dashboard/page.tsx` | Mount checklist, fix credits text, drop old hint |
| Modify `src/app/dashboard/settings/page.tsx` | "Show the getting-started guide" |
| Modify `src/components/resume/resume-upload-dropzone.tsx` | Limits line, mark `upload` |
| Modify `src/app/dashboard/resume/[id]/edit/page.tsx` | Role help + counter, `CheckAreas`, mark `check` |
| Modify `src/components/jd/jd-input-form.tsx` | JD help + counter |
| Modify `src/app/dashboard/resume/tailor/page.tsx` | Subtitle with cost and time |
| Modify `src/hooks/use-tailor-workflow.ts` | Mark `tailor`, `apply` |
| Modify `src/components/tailor/preview-panel.tsx` | Mark `export` |
| Create `tests/e2e/first-time-guide.spec.ts` | End-to-end check |

---

### Task 1: Content module

**Files:**
- Create: `src/lib/guide-content.ts`
- Test: `src/lib/__tests__/guide-content.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// src/lib/__tests__/guide-content.test.ts
import { describe, expect, it } from 'vitest';
import openapi from '@/generated/api/openapi.json';
import { CHECK_AREAS, CHECK_NOT_JUDGED, CREDITS, GUIDE_STEPS, LIMITS, OTHER_SECTIONS } from '@/lib/guide-content';

type Schema = { minLength?: number; maxLength?: number; anyOf?: Schema[] };
const schemas = (openapi as unknown as { components: { schemas: Record<string, { properties: Record<string, Schema> }> } }).components.schemas;
const text = (schema: Schema): Schema => schema.anyOf?.find((s) => s.maxLength !== undefined) ?? schema;

describe('guide content', () => {
  it('matches the job description limits in the API contract', () => {
    const jd = text(schemas.AnalyzeRequest.properties.jd_text);
    expect([jd.minLength, jd.maxLength]).toEqual([LIMITS.jdMin, LIMITS.jdMax]);
  });

  it('matches the target role limits in the API contract', () => {
    const role = text(schemas.EvalRequest.properties.target_role);
    expect([role.minLength, role.maxLength]).toEqual([LIMITS.targetRoleMin, LIMITS.targetRoleMax]);
  });

  it('lists the five steps in order, each with complete text and a dashboard link', () => {
    expect(GUIDE_STEPS.map((s) => s.id)).toEqual(['upload', 'check', 'tailor', 'apply', 'export']);
    for (const step of GUIDE_STEPS) {
      for (const field of [step.title, step.what, step.why, step.needs, step.cta]) expect(field.trim()).not.toBe('');
      expect(step.href.startsWith('/dashboard')).toBe(true);
    }
  });

  it('states limits and costs from the shared numbers', () => {
    const needs = Object.fromEntries(GUIDE_STEPS.map((s) => [s.id, s.needs]));
    expect(needs.upload).toContain(`${LIMITS.uploadMaxMb} MB`);
    expect(needs.check).toContain(`${LIMITS.targetRoleMin}-${LIMITS.targetRoleMax} characters`);
    expect(needs.tailor).toContain('50-20,000 characters');
    expect(needs.tailor).toContain(`${CREDITS.tailor} credits`);
    expect(needs.export).toContain(`${CREDITS.export} credit`);
  });

  it('explains the four check areas and what is not judged', () => {
    expect(CHECK_AREAS.map((a) => a.id)).toEqual(['evidence_strength', 'role_fit', 'content_quality', 'recruiter_readability']);
    expect(CHECK_NOT_JUDGED.length).toBeGreaterThanOrEqual(4);
  });

  it('marks which other sections need the career workspace', () => {
    expect(OTHER_SECTIONS.filter((s) => s.careerWorkspace).map((s) => s.title)).toEqual(['Career Coach', 'Evidence Notebook', 'Targets']);
  });
});
```

- [ ] **Step 2: Run it and confirm it fails**

Run: `npx vitest run src/lib/__tests__/guide-content.test.ts`
Expected: FAIL, cannot resolve `@/lib/guide-content`.
If the JSON import itself errors, check `tsconfig.json` has `resolveJsonModule`; other tests already import this file via `src/app/lib/api`, follow their import form.

- [ ] **Step 3: Write the module**

```ts
// src/lib/guide-content.ts
// Single source for first-time guide text and numbers.
// jdMin/jdMax and targetRoleMin/targetRoleMax are checked against the API contract in
// __tests__/guide-content.test.ts. The rest is owned by backend code and must be kept in
// step by hand:
//   uploadMaxMb, uploadMaxPages  backend/app/core/config.py (MAX_UPLOAD_SIZE, MAX_PDF_PAGES)
//   resumeCharsRead              backend/app/services/resume/evaluator.py (raw_text cut)
//   targetJdCharsRead            backend/app/services/resume/evaluator.py (MAX_EVALUATOR_JD_CHARS)
//   CREDITS                      backend/app/application/{resume,jd,export}_service.py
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

export const GUIDE_STEP_IDS = ['upload', 'check', 'tailor', 'apply', 'export'] as const;
export type GuideStepId = (typeof GUIDE_STEP_IDS)[number];

export interface GuideStep {
  id: GuideStepId;
  title: string;
  what: string;
  why: string;
  needs: string;
  href: string;
  cta: string;
}

const n = (value: number) => value.toLocaleString('en-US');
export const UPLOAD_LIMITS_TEXT =
  `${LIMITS.uploadTypes.join(' or ')}, up to ${LIMITS.uploadMaxMb} MB. PDFs up to ${LIMITS.uploadMaxPages} pages.`;

export const GUIDE_STEPS: readonly GuideStep[] = [
  {
    id: 'upload',
    title: 'Upload your resume',
    what: 'Reads your file into sections and bullets.',
    why: 'Every later step works from this file.',
    needs: `${UPLOAD_LIMITS_TEXT} Free.`,
    href: '/dashboard/resume',
    cta: 'Upload',
  },
  {
    id: 'check',
    title: 'Check your resume',
    what: 'Reviews it against one target role in four areas.',
    why: 'Shows what a recruiter and a hiring manager would question.',
    needs: `A target role, ${LIMITS.targetRoleMin}-${LIMITS.targetRoleMax} characters. ${CREDITS.check} credit. About 1 minute.`,
    href: '/dashboard/resume',
    cta: 'Open resume',
  },
  {
    id: 'tailor',
    title: 'Tailor to a job',
    what: 'Compares your resume with a job description and proposes edits.',
    why: 'Each posting weighs skills differently.',
    needs: `A job description, ${n(LIMITS.jdMin)}-${n(LIMITS.jdMax)} characters. ${CREDITS.tailor} credits. About 30 seconds.`,
    href: '/dashboard/resume/tailor',
    cta: 'Tailor',
  },
  {
    id: 'apply',
    title: 'Review the changes',
    what: 'You accept or skip each proposed edit.',
    why: 'Only you know which changes your experience supports.',
    needs: 'At least one accepted change. Free.',
    href: '/dashboard/resume/tailor',
    cta: 'Review',
  },
  {
    id: 'export',
    title: 'Export',
    what: 'Downloads the tailored version.',
    why: 'This is the file you send.',
    needs: `${CREDITS.export} credit.`,
    href: '/dashboard/library',
    cta: 'Open library',
  },
];

export const OTHER_SECTIONS: readonly { title: string; what: string; href: string; careerWorkspace?: true }[] = [
  { title: 'Career Coach', what: 'Answer one question at a time about your work; it proposes facts for you to confirm.', href: '/dashboard/career', careerWorkspace: true },
  { title: 'Evidence Notebook', what: 'Confirm, edit, reject or mark private each proposed fact.', href: '/dashboard/evidence', careerWorkspace: true },
  { title: 'Targets', what: 'Save a target role and see which confirmed evidence supports it.', href: '/dashboard/targets', careerWorkspace: true },
  { title: 'LinkedIn review', what: 'Upload your LinkedIn profile PDF for suggestions.', href: '/dashboard/linkedin-review' },
  { title: 'Library', what: 'Saved tailored resumes with their job descriptions.', href: '/dashboard/library' },
  { title: 'Applications', what: 'A record of roles you applied to and the version you sent.', href: '/dashboard/applications' },
  { title: 'Credits', what: 'Your remaining monthly credits.', href: '/dashboard/credits' },
];

export const CHECK_AREAS: readonly { id: string; title: string; covers: string }[] = [
  { id: 'evidence_strength', title: 'Evidence strength', covers: 'Whether your own contribution is clear apart from the team’s; the scale of the work (users, data, team size, money); how the result was achieved; links that back the work up.' },
  { id: 'role_fit', title: 'Role fit', covers: 'Match to the target role and job description; whether the level fits; growth across roles.' },
  { id: 'content_quality', title: 'Content quality', covers: 'Typos, consistent tense and dates, generic wording, weak verbs.' },
  { id: 'recruiter_readability', title: 'Recruiter readability', covers: 'Titles and dates easy to find; simple layout; strongest evidence near the top.' },
];

export const CHECK_NOT_JUDGED: readonly string[] = [
  'It does not predict a hiring outcome.',
  'Employer or school prestige does not change the result.',
  'Employment gaps and short tenures do not lower it.',
  'A two-page resume is not penalised.',
];

export const RESUME_LENGTH_NOTE = `Very long resumes: only the first ${n(LIMITS.resumeCharsRead)} characters are read.`;
export const CREDITS_SUMMARY =
  `A resume check costs ${CREDITS.check} credit, tailoring ${CREDITS.tailor} and an export ${CREDITS.export}.`;
```

- [ ] **Step 4: Run the test and confirm it passes**

Run: `npx vitest run src/lib/__tests__/guide-content.test.ts`
Expected: 6 passed.

- [ ] **Step 5: Commit**

```bash
git add src/lib/guide-content.ts src/lib/__tests__/guide-content.test.ts
git commit -m "feat(guide): add one source for guide text, limits and credit costs"
```

---

### Task 2: Progress storage

**Files:**
- Create: `src/lib/guide-progress.ts`
- Test: `src/lib/__tests__/guide-progress.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// src/lib/__tests__/guide-progress.test.ts
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GUIDE_PROGRESS_EVENT, markGuideStep, readGuideProgress, setGuideDismissed } from '@/lib/guide-progress';

describe('guide progress', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it('starts empty', () => {
    expect(readGuideProgress('u1')).toEqual({ done: [], dismissed: false });
  });

  it('marks a step once and keeps users apart', () => {
    markGuideStep('u1', 'upload');
    markGuideStep('u1', 'upload');
    expect(readGuideProgress('u1').done).toEqual(['upload']);
    expect(readGuideProgress('u2').done).toEqual([]);
  });

  it('round-trips dismissed without losing steps', () => {
    markGuideStep('u1', 'check');
    setGuideDismissed('u1', true);
    expect(readGuideProgress('u1')).toEqual({ done: ['check'], dismissed: true });
    setGuideDismissed('u1', false);
    expect(readGuideProgress('u1').dismissed).toBe(false);
  });

  it('tolerates malformed and unknown stored data', () => {
    localStorage.setItem('prism.guide:u1', '{not json');
    expect(readGuideProgress('u1')).toEqual({ done: [], dismissed: false });
    localStorage.setItem('prism.guide:u1', JSON.stringify({ done: ['upload', 'bogus', 7], dismissed: 'yes' }));
    expect(readGuideProgress('u1')).toEqual({ done: ['upload'], dismissed: false });
    localStorage.setItem('prism.guide:u1', JSON.stringify(['upload']));
    expect(readGuideProgress('u1')).toEqual({ done: [], dismissed: false });
  });

  it('never throws when storage is unavailable', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    expect(() => markGuideStep('u1', 'upload')).not.toThrow();
    expect(() => setGuideDismissed('u1', true)).not.toThrow();
    expect(readGuideProgress('u1')).toEqual({ done: [], dismissed: false });
  });

  it('announces changes', () => {
    const heard = vi.fn();
    window.addEventListener(GUIDE_PROGRESS_EVENT, heard);
    markGuideStep('u1', 'tailor');
    setGuideDismissed('u1', true);
    window.removeEventListener(GUIDE_PROGRESS_EVENT, heard);
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it('ignores an empty user id', () => {
    markGuideStep('', 'upload');
    expect(localStorage.length).toBe(0);
  });
});
```

- [ ] **Step 2: Run it and confirm it fails**

Run: `npx vitest run src/lib/__tests__/guide-progress.test.ts`
Expected: FAIL, cannot resolve `@/lib/guide-progress`.

- [ ] **Step 3: Write the module**

```ts
// src/lib/guide-progress.ts
import { GUIDE_STEP_IDS, type GuideStepId } from '@/lib/guide-content';

export interface GuideProgress { done: GuideStepId[]; dismissed: boolean }
export const GUIDE_PROGRESS_EVENT = 'prism:guide-progress';

// Not under the `prism.resume:` prefix: sign-out clears that prefix and must not reset the guide.
const key = (userId: string) => `prism.guide:${userId}`;
const empty = (): GuideProgress => ({ done: [], dismissed: false });

export function readGuideProgress(userId: string): GuideProgress {
  if (!userId) return empty();
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(key(userId)) ?? 'null');
    if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return empty();
    const { done, dismissed } = stored as { done?: unknown; dismissed?: unknown };
    return {
      done: GUIDE_STEP_IDS.filter((id) => Array.isArray(done) && done.includes(id)),
      dismissed: dismissed === true,
    };
  } catch {
    return empty();
  }
}

// The guide must never fail the action it follows, so every write swallows storage errors.
function write(userId: string, next: GuideProgress) {
  if (!userId) return;
  try {
    localStorage.setItem(key(userId), JSON.stringify(next));
    window.dispatchEvent(new Event(GUIDE_PROGRESS_EVENT));
  } catch {}
}

export function markGuideStep(userId: string, step: GuideStepId) {
  const current = readGuideProgress(userId);
  if (!current.done.includes(step)) write(userId, { ...current, done: [...current.done, step] });
}

export function setGuideDismissed(userId: string, dismissed: boolean) {
  write(userId, { ...readGuideProgress(userId), dismissed });
}
```

Note for the "marks a step once" + "announces changes" tests: a repeated mark writes nothing and fires no event.

- [ ] **Step 4: Run the test and confirm it passes**

Run: `npx vitest run src/lib/__tests__/guide-progress.test.ts`
Expected: 7 passed.

- [ ] **Step 5: Commit**

```bash
git add src/lib/guide-progress.ts src/lib/__tests__/guide-progress.test.ts
git commit -m "feat(guide): keep first-run progress per user in the browser"
```

---

### Task 3: Field help and character counter

**Files:**
- Create: `src/components/guide/field-help.tsx`
- Test: `src/components/guide/__tests__/field-help.test.tsx`

- [ ] **Step 1: Write the failing test**

```tsx
// src/components/guide/__tests__/field-help.test.tsx
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { CharCount, FieldHelp } from '@/components/guide/field-help';

describe('FieldHelp', () => {
  it('renders help text under the given id', () => {
    render(<FieldHelp id="role-help">Why we ask</FieldHelp>);
    expect(screen.getByText('Why we ask')).toHaveAttribute('id', 'role-help');
  });
});

describe('CharCount', () => {
  it('shows the count against the maximum', () => {
    render(<CharCount id="c" value={1240} min={50} max={20000} />);
    expect(screen.getByText('1,240 / 20,000')).toBeInTheDocument();
  });

  it('says how many more are needed under the minimum', () => {
    render(<CharCount id="c" value={38} min={50} max={20000} />);
    expect(screen.getByText('38 / 20,000 · 12 more needed')).toBeInTheDocument();
  });

  it('says how far over the maximum', () => {
    render(<CharCount id="c" value={20340} min={50} max={20000} />);
    expect(screen.getByText('20,340 / 20,000 · 340 over the limit')).toBeInTheDocument();
  });

  it('stays quiet while empty and is announced politely', () => {
    render(<CharCount id="c" value={0} min={50} max={20000} />);
    const count = screen.getByText('0 / 20,000');
    expect(count).toHaveAttribute('aria-live', 'polite');
    expect(count).toHaveAttribute('id', 'c');
  });
});
```

- [ ] **Step 2: Run it and confirm it fails**

Run: `npx vitest run src/components/guide/__tests__/field-help.test.tsx`
Expected: FAIL, cannot resolve `@/components/guide/field-help`.

- [ ] **Step 3: Write the components**

```tsx
// src/components/guide/field-help.tsx
import type { ReactNode } from 'react';

export function FieldHelp({ id, children }: { id: string; children: ReactNode }) {
  return <p id={id} className="mt-1 text-xs opacity-70">{children}</p>;
}

const n = (value: number) => value.toLocaleString('en-US');

export function CharCount({ id, value, min = 0, max }: { id: string; value: number; min?: number; max: number }) {
  // An empty field is not an error yet; the shortfall shows once the user types.
  const problem = value > max
    ? `${n(value - max)} over the limit`
    : value > 0 && value < min
      ? `${n(min - value)} more needed`
      : null;
  return (
    <p id={id} aria-live="polite" className={`mt-1 text-xs tabular-nums ${problem ? 'font-medium text-amber-600' : 'opacity-70'}`}>
      {`${n(value)} / ${n(max)}${problem ? ` · ${problem}` : ''}`}
    </p>
  );
}
```

- [ ] **Step 4: Run the test and confirm it passes**

Run: `npx vitest run src/components/guide/__tests__/field-help.test.tsx`
Expected: 5 passed.

- [ ] **Step 5: Commit**

```bash
git add src/components/guide/field-help.tsx src/components/guide/__tests__/field-help.test.tsx
git commit -m "feat(guide): add field help text and a live character counter"
```

---

### Task 4: "What this check looks at" panel

**Files:**
- Create: `src/components/guide/check-areas.tsx`
- Test: `src/components/guide/__tests__/check-areas.test.tsx`

- [ ] **Step 1: Write the failing test**

```tsx
// src/components/guide/__tests__/check-areas.test.tsx
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { CheckAreas } from '@/components/guide/check-areas';

describe('CheckAreas', () => {
  it('lists the four areas and what is not judged when open', () => {
    render(<CheckAreas defaultOpen />);
    for (const title of ['Evidence strength', 'Role fit', 'Content quality', 'Recruiter readability']) {
      expect(screen.getByText(title)).toBeInTheDocument();
    }
    expect(screen.getByText(/scale of the work/)).toBeInTheDocument();
    expect(screen.getByText('It does not predict a hiring outcome.')).toBeInTheDocument();
  });

  it('starts closed when asked and opens on click', () => {
    render(<CheckAreas defaultOpen={false} />);
    expect(screen.queryByText('Evidence strength')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'What this check looks at' }));
    expect(screen.getByText('Evidence strength')).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run it and confirm it fails**

Run: `npx vitest run src/components/guide/__tests__/check-areas.test.tsx`
Expected: FAIL, cannot resolve `@/components/guide/check-areas`.

- [ ] **Step 3: Write the component**

```tsx
// src/components/guide/check-areas.tsx
"use client";
import { ChevronDown } from 'lucide-react';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { CHECK_AREAS, CHECK_NOT_JUDGED, RESUME_LENGTH_NOTE } from '@/lib/guide-content';

export function CheckAreas({ defaultOpen }: { defaultOpen: boolean }) {
  return (
    <Collapsible defaultOpen={defaultOpen} className="rounded-md border border-app-text/10 p-4 text-sm">
      <CollapsibleTrigger className="group flex min-h-11 w-full items-center justify-between text-left font-semibold">
        What this check looks at
        <ChevronDown aria-hidden="true" className="size-4 transition-transform group-data-[state=open]:rotate-180" />
      </CollapsibleTrigger>
      <CollapsibleContent className="space-y-4 pt-2">
        <dl className="space-y-3">
          {CHECK_AREAS.map((area) => (
            <div key={area.id}>
              <dt className="font-semibold">{area.title}</dt>
              <dd className="opacity-80">{area.covers}</dd>
            </div>
          ))}
        </dl>
        <div>
          <p className="font-semibold">What it does not judge</p>
          <ul className="list-disc pl-5 opacity-80">
            {CHECK_NOT_JUDGED.map((line) => <li key={line}>{line}</li>)}
          </ul>
        </div>
        <p className="opacity-80">{RESUME_LENGTH_NOTE}</p>
      </CollapsibleContent>
    </Collapsible>
  );
}
```

- [ ] **Step 4: Run the test and confirm it passes**

Run: `npx vitest run src/components/guide/__tests__/check-areas.test.tsx`
Expected: 2 passed.

- [ ] **Step 5: Commit**

```bash
git add src/components/guide/check-areas.tsx src/components/guide/__tests__/check-areas.test.tsx
git commit -m "feat(guide): explain what the resume check looks at"
```

---

### Task 5: Getting-started checklist

**Files:**
- Create: `src/components/guide/getting-started.tsx`
- Test: `src/components/guide/__tests__/getting-started.test.tsx`

- [ ] **Step 1: Write the failing test**

```tsx
// src/components/guide/__tests__/getting-started.test.tsx
import { beforeEach, describe, expect, it } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { GettingStarted } from '@/components/guide/getting-started';
import { markGuideStep, readGuideProgress } from '@/lib/guide-progress';

describe('GettingStarted', () => {
  beforeEach(() => localStorage.clear());

  it('shows five steps with nothing done on a first visit', () => {
    render(<GettingStarted userId="u1" showCareerSections={false} />);
    expect(screen.getByRole('heading', { name: 'Getting started' })).toBeInTheDocument();
    expect(screen.getByText('0 of 5 done')).toBeInTheDocument();
    const steps = within(screen.getByRole('list', { name: 'First-run steps' })).getAllByRole('listitem');
    expect(steps).toHaveLength(5);
    expect(within(steps[2]).getByText(/50-20,000 characters/)).toBeInTheDocument();
    expect(within(steps[0]).getByRole('link', { name: 'Upload' })).toHaveAttribute('href', '/dashboard/resume');
  });

  it('reflects stored progress and updates when a step is marked', () => {
    markGuideStep('u1', 'upload');
    render(<GettingStarted userId="u1" showCareerSections={false} />);
    expect(screen.getByText('1 of 5 done')).toBeInTheDocument();
    act(() => markGuideStep('u1', 'check'));
    expect(screen.getByText('2 of 5 done')).toBeInTheDocument();
    expect(screen.getAllByText('Done')).toHaveLength(2);
  });

  it('hides for good when dismissed', () => {
    const { unmount } = render(<GettingStarted userId="u1" showCareerSections={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Hide guide' }));
    expect(screen.queryByRole('heading', { name: 'Getting started' })).not.toBeInTheDocument();
    expect(readGuideProgress('u1').dismissed).toBe(true);
    unmount();
    render(<GettingStarted userId="u1" showCareerSections={false} />);
    expect(screen.queryByRole('heading', { name: 'Getting started' })).not.toBeInTheDocument();
  });

  it('changes the heading when all five are done', () => {
    for (const step of ['upload', 'check', 'tailor', 'apply', 'export'] as const) markGuideStep('u1', step);
    render(<GettingStarted userId="u1" showCareerSections={false} />);
    expect(screen.getByRole('heading', { name: 'You have completed the first run' })).toBeInTheDocument();
  });

  it('lists career sections only when the workspace is on', () => {
    const { unmount } = render(<GettingStarted userId="u1" showCareerSections={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Other sections' }));
    expect(screen.getByRole('link', { name: 'Library' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Career Coach' })).not.toBeInTheDocument();
    unmount();
    render(<GettingStarted userId="u1" showCareerSections />);
    fireEvent.click(screen.getByRole('button', { name: 'Other sections' }));
    expect(screen.getByRole('link', { name: 'Career Coach' })).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run it and confirm it fails**

Run: `npx vitest run src/components/guide/__tests__/getting-started.test.tsx`
Expected: FAIL, cannot resolve `@/components/guide/getting-started`.

- [ ] **Step 3: Write the component**

```tsx
// src/components/guide/getting-started.tsx
"use client";
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, ChevronDown, Circle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { GUIDE_STEPS, OTHER_SECTIONS } from '@/lib/guide-content';
import { GUIDE_PROGRESS_EVENT, readGuideProgress, setGuideDismissed, type GuideProgress } from '@/lib/guide-progress';

export function GettingStarted({ userId, showCareerSections }: { userId: string; showCareerSections: boolean }) {
  // Storage is read after mount so server and first client render match.
  const [progress, setProgress] = useState<GuideProgress | null>(null);

  useEffect(() => {
    const sync = () => setProgress(readGuideProgress(userId));
    sync();
    window.addEventListener(GUIDE_PROGRESS_EVENT, sync);
    return () => window.removeEventListener(GUIDE_PROGRESS_EVENT, sync);
  }, [userId]);

  if (!progress || progress.dismissed) return null;
  const done = GUIDE_STEPS.filter((step) => progress.done.includes(step.id)).length;
  const sections = OTHER_SECTIONS.filter((section) => showCareerSections || !section.careerWorkspace);

  return (
    <section aria-labelledby="getting-started-title" className="mb-10 space-y-4 rounded-lg border border-app-text/10 bg-app-card p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="getting-started-title" className="text-2xl font-serif-italic tracking-tight">
            {done === GUIDE_STEPS.length ? 'You have completed the first run' : 'Getting started'}
          </h2>
          <p className="text-sm text-app-text/75">{`${done} of ${GUIDE_STEPS.length} done`}</p>
        </div>
        <Button variant="outline" className="min-h-11" onClick={() => setGuideDismissed(userId, true)}>Hide guide</Button>
      </div>

      <ol aria-label="First-run steps" className="space-y-3">
        {GUIDE_STEPS.map((step, index) => {
          const isDone = progress.done.includes(step.id);
          return (
            <li key={step.id} className="flex flex-wrap items-start gap-3 border-t border-app-text/10 pt-3">
              {isDone
                ? <CheckCircle2 aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
                : <Circle aria-hidden="true" className="mt-0.5 size-5 shrink-0 opacity-40" />}
              <div className="min-w-0 flex-1 text-sm">
                <p className="font-semibold">
                  {`${index + 1}. ${step.title}`}
                  {isDone && <span className="ml-2 text-xs font-medium opacity-70">Done</span>}
                </p>
                <p className="text-app-text/80">{step.what} {step.why}</p>
                <p className="text-xs text-app-text/70">{step.needs}</p>
              </div>
              <Button asChild variant={isDone ? 'outline' : 'default'} className="min-h-11">
                <Link href={step.href}>{step.cta}</Link>
              </Button>
            </li>
          );
        })}
      </ol>

      <Collapsible className="border-t border-app-text/10 pt-2 text-sm">
        <CollapsibleTrigger className="group flex min-h-11 w-full items-center justify-between text-left font-semibold">
          Other sections
          <ChevronDown aria-hidden="true" className="size-4 transition-transform group-data-[state=open]:rotate-180" />
        </CollapsibleTrigger>
        <CollapsibleContent>
          <ul className="space-y-2 pt-1">
            {sections.map((section) => (
              <li key={section.href}>
                <Link href={section.href} className="font-medium underline">{section.title}</Link>
                <span className="text-app-text/75">{` - ${section.what}`}</span>
              </li>
            ))}
          </ul>
        </CollapsibleContent>
      </Collapsible>
    </section>
  );
}
```

If `Button` has no `asChild` or `variant="outline"` in `src/components/ui/button.tsx`, check that file and use what it offers; `dashboard/page.tsx` already uses `<Button asChild>`.

- [ ] **Step 4: Run the test and confirm it passes**

Run: `npx vitest run src/components/guide/__tests__/getting-started.test.tsx`
Expected: 5 passed.

- [ ] **Step 5: Commit**

```bash
git add src/components/guide/getting-started.tsx src/components/guide/__tests__/getting-started.test.tsx
git commit -m "feat(guide): add the getting-started checklist"
```

---

### Task 6: Dashboard home and Settings

**Files:**
- Modify: `src/app/dashboard/page.tsx`
- Modify: `src/app/dashboard/settings/page.tsx`
- Test: `src/app/dashboard/__tests__/guide-entry.test.tsx` (create)

- [ ] **Step 1: Write the failing test**

```tsx
// src/app/dashboard/__tests__/guide-entry.test.tsx
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { readGuideProgress, setGuideDismissed } from '@/lib/guide-progress';

vi.mock('@/contexts/auth-context', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
vi.mock('@/app/contexts/dashboard-context', () => ({ useDashboard: () => ({ userProfile: null, loading: false }) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('next/dynamic', () => ({ default: () => () => null }));

import DashboardPage from '@/app/dashboard/page';
import SettingsPage from '@/app/dashboard/settings/page';

describe('guide entry points', () => {
  beforeEach(() => localStorage.clear());

  it('shows the checklist and correct credit costs on the dashboard', () => {
    render(<DashboardPage />);
    expect(screen.getByRole('heading', { name: 'Getting started' })).toBeInTheDocument();
    expect(screen.getByText(/A resume check costs 1 credit, tailoring 2 and an export 1\./)).toBeInTheDocument();
    expect(screen.queryByText(/New here\?/)).not.toBeInTheDocument();
  });

  it('brings a hidden guide back from Settings', () => {
    setGuideDismissed('u1', true);
    render(<SettingsPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Show the getting-started guide' }));
    expect(readGuideProgress('u1').dismissed).toBe(false);
    expect(screen.getByText('The guide is back on your dashboard.')).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run it and confirm it fails**

Run: `npx vitest run src/app/dashboard/__tests__/guide-entry.test.tsx`
Expected: FAIL, "Getting started" heading not found. If it fails earlier on an unmocked import (for example `framer-motion` or `TargetCoverage`), add the smallest mock needed and rerun until the failure is the missing heading.

- [ ] **Step 3: Change the dashboard**

In `src/app/dashboard/page.tsx`:

Add imports:
```tsx
import { useAuth } from '@/contexts/auth-context';
import { GettingStarted } from '@/components/guide/getting-started';
import { CREDITS_SUMMARY } from '@/lib/guide-content';
```

Replace the "View Credits" description string
`'Check your remaining evaluation credits and export quota. Each AI evaluation costs one credit.'`
with
```tsx
        description: `Check your remaining monthly credits. ${CREDITS_SUMMARY}`,
```

Inside `DashboardPage`, after `const router = useRouter();` add:
```tsx
    const { user } = useAuth();
```

As the first child of the outer `<div className="min-h-screen ...">`, before `{careerWorkspaceEnabled && (`, add:
```tsx
            {user?.id && <GettingStarted key={user.id} userId={user.id} showCareerSections={careerWorkspaceEnabled} />}
```

Delete the whole `{/* Quick-start hint */}` block (the `{!careerWorkspaceEnabled && (<motion.div ...> ... New here? Start with Resume Polish. ... </motion.div>)}` expression) and remove the now-unused `Zap` import.

- [ ] **Step 4: Change Settings**

In `src/app/dashboard/settings/page.tsx`:

Add imports:
```tsx
import { Button } from "@/components/ui/button"
import { setGuideDismissed } from "@/lib/guide-progress"
```

Inside `SettingsPage`, after the `activeTab` state add:
```tsx
  const [guideRestored, setGuideRestored] = useState(false)
```

Between the header `<div className="flex items-center justify-between">...</div>` and `<Tabs ...>` add:
```tsx
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-card p-4">
          <p className="flex-1 text-sm text-muted-foreground">
            The getting-started guide lists each step, what it needs and what it costs.
          </p>
          <Button variant="outline" className="min-h-11"
            onClick={() => { setGuideDismissed(user.id, false); setGuideRestored(true) }}>
            Show the getting-started guide
          </Button>
          {guideRestored && <p role="status" className="w-full text-sm">The guide is back on your dashboard.</p>}
        </div>
```

- [ ] **Step 5: Run the tests and confirm they pass**

Run: `npx vitest run src/app/dashboard/__tests__/guide-entry.test.tsx`
Expected: 2 passed.
Run: `npx vitest run src/app/dashboard`
Expected: no other dashboard test broken. Fix any test that asserted the removed "New here?" text or the old credits sentence by asserting the new text.

- [ ] **Step 6: Commit**

```bash
git add src/app/dashboard/page.tsx src/app/dashboard/settings/page.tsx src/app/dashboard/__tests__/guide-entry.test.tsx
git commit -m "feat(guide): show the checklist on the dashboard and restore it from Settings"
```

---

### Task 7: Upload limits and the upload step

**Files:**
- Modify: `src/components/resume/resume-upload-dropzone.tsx`
- Test: `src/components/resume/__tests__/resume-upload-dropzone.test.tsx` (extend)

- [ ] **Step 1: Add failing tests**

Read the existing test file first and reuse its render helper and its "successful upload" arrangement (it already mocks `useUploadResume` through `mutateAsync` and `useAuth` with user `owner-a`). Append:

```tsx
import { readGuideProgress } from '@/lib/guide-progress';

describe('guide', () => {
  beforeEach(() => localStorage.clear());

  it('states the file limits before a file is chosen', () => {
    renderDropzone();   // the file's existing render helper
    expect(screen.getByText('PDF or DOCX, up to 10 MB. PDFs up to 10 pages.')).toBeInTheDocument();
  });

  it('marks the upload step after a successful upload', async () => {
    mutateAsync.mockResolvedValueOnce({ resume_document_id: 'doc-1', contact: { name: 'Jane' } });
    renderDropzone();
    // choose a valid file and click Upload exactly as the file's existing success test does
    await waitFor(() => expect(readGuideProgress('owner-a').done).toEqual(['upload']));
  });

  it('does not mark the step when the upload fails', async () => {
    mutateAsync.mockRejectedValueOnce(new Error('nope'));
    renderDropzone();
    // choose a valid file and click Upload exactly as the file's existing failure test does
    await waitFor(() => expect(toast).toHaveBeenCalled());
    expect(readGuideProgress('owner-a').done).toEqual([]);
  });
});
```

Replace `renderDropzone()` and the two comment lines with the helper name and interaction lines that file already uses; do not invent a new arrangement.

- [ ] **Step 2: Run and confirm the three new tests fail**

Run: `npx vitest run src/components/resume/__tests__/resume-upload-dropzone.test.tsx`
Expected: the three new tests FAIL; existing tests pass.

- [ ] **Step 3: Change the component**

Add imports:
```tsx
import { LIMITS, UPLOAD_LIMITS_TEXT } from '@/lib/guide-content';
import { markGuideStep } from '@/lib/guide-progress';
```

Replace
```tsx
const MAX_BYTES = 10 * 1024 * 1024; // 10 MB
```
with
```tsx
const MAX_BYTES = LIMITS.uploadMaxMb * 1024 * 1024;
```

Replace the error string `'File too large (max 10 MB)'` with
```tsx
`File too large (max ${LIMITS.uploadMaxMb} MB)`
```

In `onSubmit`, directly before `onUploaded(res);` add:
```tsx
      markGuideStep(user.id, 'upload');
```

Replace
```tsx
          <p className="text-sm mb-3">Drag PDF or DOCX here, or</p>
```
with
```tsx
          <p className="text-sm mb-1">Drag PDF or DOCX here, or</p>
          <p className="text-xs opacity-70 mb-3">{UPLOAD_LIMITS_TEXT}</p>
```

- [ ] **Step 4: Run and confirm all pass**

Run: `npx vitest run src/components/resume/__tests__/resume-upload-dropzone.test.tsx`
Expected: all passed.

- [ ] **Step 5: Commit**

```bash
git add src/components/resume/resume-upload-dropzone.tsx src/components/resume/__tests__/resume-upload-dropzone.test.tsx
git commit -m "feat(guide): state upload limits up front and record the upload step"
```

---

### Task 8: Resume check screen

**Files:**
- Modify: `src/app/dashboard/resume/[id]/edit/page.tsx`
- Test: `src/app/dashboard/resume/[id]/edit/__tests__/page.test.tsx` (extend)

- [ ] **Step 1: Add failing tests**

Read the existing test file; reuse its render helper, its user id and its "evaluate succeeds" arrangement. Append:

```tsx
import { readGuideProgress } from '@/lib/guide-progress';

describe('guide', () => {
  beforeEach(() => localStorage.clear());

  it('explains the target role and counts its characters', async () => {
    await renderEditPage();   // the file's existing helper
    const role = screen.getByLabelText('Target role');
    expect(role).toHaveAttribute('maxLength', '200');
    expect(role).toHaveAttribute('aria-describedby', 'role-help role-count');
    expect(screen.getByText('The check judges your resume against this role.')).toBeInTheDocument();
    fireEvent.change(role, { target: { value: 'S' } });
    expect(screen.getByText('1 / 200 · 1 more needed')).toBeInTheDocument();
  });

  it('shows what the check looks at before the first check', async () => {
    await renderEditPage();
    expect(screen.getByText('Evidence strength')).toBeInTheDocument();
  });

  it('marks the check step when an evaluation is shown', async () => {
    await renderEditPage();
    // click Evaluate and wait for the result exactly as the file's existing success test does
    await waitFor(() => expect(readGuideProgress(USER_ID).done).toContain('check'));
  });
});
```

Replace `renderEditPage`, `USER_ID` and the comment line with what the file already uses.

- [ ] **Step 2: Run and confirm the new tests fail**

Run: `npx vitest run 'src/app/dashboard/resume/[id]/edit/__tests__/page.test.tsx'`
Expected: three new tests FAIL; existing tests pass.

- [ ] **Step 3: Change the page**

Add imports:
```tsx
import { CharCount, FieldHelp } from '@/components/guide/field-help';
import { CheckAreas } from '@/components/guide/check-areas';
import { LIMITS } from '@/lib/guide-content';
import { markGuideStep, readGuideProgress } from '@/lib/guide-progress';
```

In `runEvaluate`, replace the literal `2` in `targetRole.trim().length < 2` with `LIMITS.targetRoleMin`, and directly after
```tsx
      setGroundedEvaluationId(report ? res.evaluation_id : undefined);
```
add:
```tsx
      markGuideStep(userId, 'check');
```

Replace the target-role input block
```tsx
              <Input id="role" value={targetRole} disabled={working || !!activeBullet}
                onChange={(e) => {
                  setTargetRole(e.target.value);
                  setTarget(null);
                  setReview(null);
                  setEvaluation(null);
                  setGroundedEvaluationId(undefined);
                }} />
```
with
```tsx
              <Input id="role" value={targetRole} disabled={working || !!activeBullet}
                maxLength={LIMITS.targetRoleMax} aria-describedby="role-help role-count"
                onChange={(e) => {
                  setTargetRole(e.target.value);
                  setTarget(null);
                  setReview(null);
                  setEvaluation(null);
                  setGroundedEvaluationId(undefined);
                }} />
              <FieldHelp id="role-help">The check judges your resume against this role.</FieldHelp>
              <CharCount id="role-count" value={targetRole.trim().length} min={LIMITS.targetRoleMin} max={LIMITS.targetRoleMax} />
```

Directly before `<Tabs defaultValue="resume">` add:
```tsx
      <CheckAreas defaultOpen={checkAreasOpen} />
```

Near the other `useState` calls add (computed once per mount so the panel does not snap shut mid-session):
```tsx
  const [checkAreasOpen] = useState(() => !readGuideProgress(userId).done.includes('check'));
```
Confirm `userId` is defined before this line in the component; if it is derived later, move this line below it.

- [ ] **Step 4: Run and confirm all pass**

Run: `npx vitest run 'src/app/dashboard/resume/[id]/edit/__tests__/page.test.tsx'`
Expected: all passed. If an existing test queried text that now also appears inside `CheckAreas` (for example "Evidence strength" as a finding heading) and fails on multiple matches, scope that query to its section with `within(screen.getByRole('region', { name: 'Content findings' }))`.

- [ ] **Step 5: Commit**

```bash
git add 'src/app/dashboard/resume/[id]/edit'
git commit -m "feat(guide): explain the resume check and its target role field"
```

---

### Task 9: Tailor screen, apply and export

**Files:**
- Modify: `src/components/jd/jd-input-form.tsx`
- Modify: `src/app/dashboard/resume/tailor/page.tsx`
- Modify: `src/hooks/use-tailor-workflow.ts`
- Modify: `src/components/tailor/preview-panel.tsx`
- Test: `src/components/jd/__tests__/jd-input-form.test.tsx` (create or extend if present)
- Test: existing tests for `use-tailor-workflow` and `preview-panel` (extend; find them with `grep -rl "useTailorWorkflow\|PreviewPanel" src --include='*.test.tsx'`)

- [ ] **Step 1: Write the failing JD form test**

```tsx
// src/components/jd/__tests__/jd-input-form.test.tsx
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

vi.mock('@/components/resume/resume-upload-dropzone', () => ({ ResumeUploadDropzone: () => <div>dropzone</div> }));

import { JdInputForm } from '@/components/jd/jd-input-form';

describe('JdInputForm guide', () => {
  it('explains the field and its limits before typing', () => {
    render(<JdInputForm onSubmit={vi.fn()} pending={false} />);
    const jd = screen.getByLabelText('Job description');
    expect(jd).toHaveAttribute('maxLength', '20000');
    expect(jd).toHaveAttribute('aria-describedby', 'jd-help jd-count');
    expect(screen.getByText('Paste the full posting. Each requirement is matched to your resume. Minimum 50 characters.')).toBeInTheDocument();
    expect(screen.getByText('0 / 20,000')).toBeInTheDocument();
  });

  it('counts characters and reports the shortfall', () => {
    render(<JdInputForm onSubmit={vi.fn()} pending={false} />);
    fireEvent.change(screen.getByLabelText('Job description'), { target: { value: 'x'.repeat(38) } });
    expect(screen.getByText('38 / 20,000 · 12 more needed')).toBeInTheDocument();
  });
});
```

If the file already exists, add these two tests to it and keep its mocks.

- [ ] **Step 2: Run and confirm it fails**

Run: `npx vitest run src/components/jd/__tests__/jd-input-form.test.tsx`
Expected: FAIL on `maxLength`.

- [ ] **Step 3: Change the JD form**

In `src/components/jd/jd-input-form.tsx` add imports:
```tsx
import { CharCount, FieldHelp } from '@/components/guide/field-help';
import { CREDITS, LIMITS } from '@/lib/guide-content';
```

Replace `const tooShort = jdText.trim().length < 50;` with
```tsx
  const length = jdText.trim().length;
  const tooShort = length < LIMITS.jdMin;
```

Replace the `<Textarea ... />` and the `{tooShort && jdText.length > 0 && (...)}` block with
```tsx
        <Textarea
          id="jd"
          rows={10}
          maxLength={LIMITS.jdMax}
          aria-describedby="jd-help jd-count"
          placeholder="Paste the full job description here…"
          value={jdText}
          onChange={(e) => setJdText(e.target.value)}
        />
        <FieldHelp id="jd-help">{`Paste the full posting. Each requirement is matched to your resume. Minimum ${LIMITS.jdMin} characters.`}</FieldHelp>
        <CharCount id="jd-count" value={length} min={LIMITS.jdMin} max={LIMITS.jdMax} />
```

Replace `'Analyze (2 credits)'` with
```tsx
`Analyze (${CREDITS.tailor} credits)`
```

- [ ] **Step 4: Change the tailor page subtitle**

In `src/app/dashboard/resume/tailor/page.tsx` add `import { CREDITS } from '@/lib/guide-content';` and replace
```tsx
        <p className="text-sm opacity-70">Paste a JD; we&apos;ll suggest targeted edits.</p>
```
with
```tsx
        <p className="text-sm opacity-70">
          {`Paste a job description and we suggest edits you accept one by one. ${CREDITS.tailor} credits per analysis, about 30 seconds. Export costs ${CREDITS.export} credit.`}
        </p>
```

- [ ] **Step 5: Add failing tests for the tailor, apply and export steps**

In the existing `use-tailor-workflow` test file, reuse its success arrangement for `submit` and `applyChanges` and add, with `vi.mock('@/contexts/auth-context', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }))` if the file does not already mock it:

```tsx
import { readGuideProgress } from '@/lib/guide-progress';

it('marks the tailor step after analysis and the apply step after apply', async () => {
  localStorage.clear();
  // run submit to success as the file's existing test does
  await waitFor(() => expect(readGuideProgress('u1').done).toEqual(['tailor']));
  // select changes and run applyChanges to success as the file's existing test does
  await waitFor(() => expect(readGuideProgress('u1').done).toEqual(['tailor', 'apply']));
});

it('marks nothing when analysis fails', async () => {
  localStorage.clear();
  // run submit to a rejected mutation as the file's existing failure test does
  expect(readGuideProgress('u1').done).toEqual([]);
});
```

In the existing `PreviewPanel` test file, add (same auth mock, user `u1`):

```tsx
it('marks the export step after a successful download', async () => {
  localStorage.clear();
  // click Download PDF with a resolving export mutation as the file's existing success test does
  await waitFor(() => expect(readGuideProgress('u1').done).toEqual(['export']));
});
```

If no test file exists for the hook or the panel, create `src/hooks/__tests__/use-tailor-workflow.guide.test.tsx` / `src/components/tailor/__tests__/preview-panel.guide.test.tsx`, mocking `./use-jd-analyze`, `./use-tailor-apply` and `@/hooks/use-export-pdf` to return `{ mutateAsync, isPending: false }`, and `@/components/ui/use-toast`.

Run them and confirm they FAIL.

- [ ] **Step 6: Mark the steps**

`src/hooks/use-tailor-workflow.ts` - add imports:
```ts
import { useAuth } from '@/contexts/auth-context';
import { markGuideStep } from '@/lib/guide-progress';
```
Inside `useTailorWorkflow`, after `const { toast } = useToast();` add:
```ts
  const { user } = useAuth();
```
After `setAnalysis({ generation: current, resumeId: args.resumeDocumentId, result });` add:
```ts
      markGuideStep(user?.id ?? '', 'tailor');
```
After `setApplyResult(result);` add:
```ts
      markGuideStep(user?.id ?? '', 'apply');
```

`src/components/tailor/preview-panel.tsx` - add the same two imports, call `const { user } = useAuth();` beside the other hooks, and directly before `toast({ title: 'Downloaded', description: filename });` add:
```tsx
      markGuideStep(user?.id ?? '', 'export');
```

`markGuideStep` ignores an empty user id, so a missing user is safe.

- [ ] **Step 7: Run and confirm all pass**

Run: `npx vitest run src/components/jd src/components/tailor src/hooks src/app/dashboard/resume/tailor`
Expected: all passed. `use-tailor-workflow.ts` and `tailor/page.tsx` are in the coverage `include` list in `vitest.config.ts`; the new lines are covered by the tests above.

- [ ] **Step 8: Commit**

```bash
git add src/components/jd src/app/dashboard/resume/tailor/page.tsx src/hooks src/components/tailor
git commit -m "feat(guide): show job description limits and record tailor, apply and export"
```

---

### Task 10: End-to-end check and gates

**Files:**
- Create: `tests/e2e/first-time-guide.spec.ts`

- [ ] **Step 1: Write the spec**

Read `tests/e2e/jd-tailor.spec.ts` first and copy its `test.beforeEach` API mocking (profile, credits and any route the dashboard needs) so pages load without a backend.

```ts
// tests/e2e/first-time-guide.spec.ts
import { test, expect } from '@playwright/test';
import { seedResumeSession } from './resume-session';

test.describe('first-time guide', () => {
  test.beforeEach(async ({ context, page }) => {
    await seedResumeSession(context);
    // Same catch-all API mocking as jd-tailor.spec.ts beforeEach goes here.
    await page.route('**/api/v1/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  });

  test('checklist shows on first visit, hides for good, and returns from Settings', async ({ page }) => {
    await page.goto('/dashboard');
    await expect(page.getByRole('heading', { name: 'Getting started' })).toBeVisible();
    await expect(page.getByText('0 of 5 done')).toBeVisible();
    await expect(page.getByRole('list', { name: 'First-run steps' }).getByRole('listitem')).toHaveCount(5);

    await page.getByRole('button', { name: 'Hide guide' }).click();
    await expect(page.getByRole('heading', { name: 'Getting started' })).toBeHidden();
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Getting started' })).toBeHidden();

    await page.goto('/dashboard/settings');
    await page.getByRole('button', { name: 'Show the getting-started guide' }).click();
    await page.goto('/dashboard');
    await expect(page.getByRole('heading', { name: 'Getting started' })).toBeVisible();
  });

  test('job description counter reports the shortfall', async ({ page }) => {
    await page.goto('/dashboard/resume/tailor');
    await expect(page.getByText('0 / 20,000')).toBeVisible();
    await page.getByLabel('Job description').fill('x'.repeat(38));
    await expect(page.getByText('38 / 20,000 · 12 more needed')).toBeVisible();
  });
});
```

If the catch-all `{}` body breaks a page that expects a specific shape, replace it with the per-route mocks from `jd-tailor.spec.ts`.

- [ ] **Step 2: Run the spec**

Run (from `frontend/`):
```bash
PRISM_PRO_PUBLIC_PREVIEW_ONLY=false NEXT_PUBLIC_API_URL=http://localhost:8000 \
  NEXT_PUBLIC_SUPABASE_URL=https://test.supabase.co NEXT_PUBLIC_SUPABASE_ANON_KEY=test \
  npx playwright test tests/e2e/first-time-guide.spec.ts --project=chromium
```
Expected: 2 passed. If the environment differs, use the env block the other resume specs are run with (see `playwright.config.ts` and the Makefile `test-frontend-e2e` target).

- [ ] **Step 3: Run the full frontend gate**

Run (from the repository root): `make verify-frontend-ci`
Expected: contracts check reports no drift; lint, typecheck, build, unit tests and audit pass. Fix anything this branch broke; report anything pre-existing without changing it.

- [ ] **Step 4: Check both workspace modes by hand in the unit tests**

Run: `npx vitest run src/components/guide src/lib/__tests__ src/app/dashboard/__tests__`
Expected: all passed.

- [ ] **Step 5: Commit**

```bash
git add tests/e2e/first-time-guide.spec.ts
git commit -m "test(guide): cover the first-run checklist and field counter end to end"
```

---

## Self-review against the spec

| Spec item | Task |
| --- | --- |
| Content module, limits, contract check | 1 |
| Progress storage, failure tolerance, event | 2 |
| `FieldHelp`, `CharCount` | 3 |
| `CheckAreas`, not-judged list, 12,000 note | 4 |
| `GettingStarted`, other sections, workspace flag | 5 |
| Dashboard mount, credits wording, old hint removed, Settings restore | 6 |
| Upload limits line, `upload` step | 7 |
| Target role help, `CheckAreas` on check screen, `check` step | 8 |
| JD help and counter, subtitle, `tailor`/`apply`/`export` steps | 9 |
| E2E, gates | 10 |

Out of scope here, by design: the 6,000-character saved-target note (branch 2) and all other sections' field help (branches 2 and 3).

## Changes made after code review (2026-12-17)

The code differs from the tasks above in these places; the spec's "Review fixes" section is the record.

- Task 6: `<GettingStarted>` is mounted above the action cards, below the page title, not as the first child.
- Task 9: the job description `<Textarea>` has no `maxLength`; the button is disabled when the trimmed length is outside 50-20,000 and `onSubmit` receives `jdText.trim()`.
- Extra: `markGuideStep` calls in `src/components/tailored-resumes/library.tsx` (`export`) and `src/components/tailor/grounded-tailor.tsx` (`tailor`, `apply`).
- Extra: the checklist also listens for the `storage` event.
- Task 2 test: storage failure is simulated with `vi.stubGlobal('localStorage', ...)`; spying on `Storage.prototype` has no effect in happy-dom.
