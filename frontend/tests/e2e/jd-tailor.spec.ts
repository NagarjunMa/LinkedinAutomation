// frontend/tests/e2e/jd-tailor.spec.ts
import { test, expect } from '@playwright/test';
import path from 'path';
import { seedResumeSession } from './resume-session';

const UPLOAD_RESPONSE = {
  resume_document_id: 'doc-2',
  contact: { name: 'Jane Doe', email: null, phone: null, links: [] },
  summary: null,
  experience: [
    {
      company: 'Acme', role: 'SWE', dates: null, location: null,
      bullets: [{ id: 'b1', text: 'Built services', raw_text: 'Built services' }],
    },
  ],
  education: [],
  skills: { hard: [], soft: [] },
  projects: [],
  certifications: [],
  raw_text: '',
};

const ANALYZE_RESPONSE = {
  jd_evaluation_id: 'jd-1',
  extracted_requirements: {
    must_have: [{ skill: 'Python', evidence_from_jd: 'required', type: 'technical' }],
    good_to_have: [],
    soft_skills: [],
    seniority: 'mid',
    primary_role_category: 'SWE',
    country_hint: 'US',
    red_flags: [],
  },
  diff_plan: {
    match_score: 75,
    must_have_coverage_found: ['Python'],
    must_have_coverage_missing: [],
    good_to_have_coverage_found: [],
    good_to_have_coverage_missing: [],
    bullets: [
      {
        bullet_id: 'b1',
        old: 'Built services',
        new: 'Built Python services serving [N users]',
        reason: 'JD emphasizes scale',
        placeholders: [{ token: '[N users]', what: 'scale' }],
      },
    ],
    skills_reorder: null,
    summary_rewrite: null,
    suggested_additions: [],
  },
};

const APPLY_RESPONSE = {
  version_id: 'ver-2',
  company_name: null,
  preview_html: '<html><body><p>Built Python services.</p></body></html>',
  suggested_template: 'us-swe',
  filename_hint: 'tailored-resume.pdf',
};

test('JD tailor flow', async ({ page, context }) => {
  await seedResumeSession(context);
  await page.route('**/api/v1/resumes/upload', (r) =>
    r.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify(UPLOAD_RESPONSE) }));
  await page.route('**/api/v1/jd/analyze', (r) =>
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(ANALYZE_RESPONSE) }));
  await page.route('**/api/v1/jd/jd-1/apply', (r) =>
    r.fulfill({ json: APPLY_RESPONSE }));
  await page.route('**/api/v1/credits/balance', (r) =>
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ balance: 10 }) }));

  await page.goto('/dashboard/resume/tailor');

  const file = path.resolve('tests/fixtures/sample-resume.pdf');
  await page.setInputFiles('input[type=file]', file);
  await page.getByRole('button', { name: 'Upload' }).click();

  const jdText = 'We are hiring a Python engineer. ' + 'Must have Python and REST experience. '.repeat(3);
  await page.locator('#jd').fill(jdText);
  await page.getByRole('button', { name: /Analyze \(2 credits\)/ }).click();

  await expect(page.getByTestId('change-bullet-b1')).toBeVisible();
  await page.getByLabel('Suggested bullet text').fill('Built Python services.');

  await page.getByTestId('tailor-apply').click();
  await expect(page.getByRole('button', { name: 'Download PDF' })).toBeVisible();
});

test('grounded Tailor saves a selected wording and downloads its PDF', async ({ page, context }) => {
  await seedResumeSession(context);
  const planId = 'a'.repeat(64);
  const text = 'Used Python to verify a synthetic release.';
  const source = { document_id: 'doc-2', target_id: 'target-1', resume_version_id: 'ver-1', review_id: 'review-1' };
  await page.route('**/api/v1/jd/grounded/preview', async route => {
    expect(route.request().postDataJSON()).toEqual({ ...source, suggest_wording: false });
    await route.fulfill({ json: {
      evaluation_id: 'jd-1', resume_version_id: 'ver-1', jd_source: { source_id: 'source-1', source_version: 1 },
      choices: [{
        plan_id: planId, evidence: [{ evidence_id: 'evidence-1', revision: 2 }],
        requirements: [{ requirement_id: 'must_have-1', revision: 'b'.repeat(64), source_start: 0, source_end: 6 }],
        options: { safe: text },
      }],
    } });
  });
  await page.route('**/api/v1/jd/grounded/apply', async route => {
    expect(route.request().postDataJSON()).toEqual({ ...source, evaluation_id: 'jd-1', selections: { [planId]: 'safe' } });
    await route.fulfill({ json: {
      ...APPLY_RESPONSE, preview_html: `<html><body><p>${text}</p></body></html>`, filename_hint: 'grounded.pdf',
    } });
  });
  await page.route('**/api/v1/tailored-resumes/ver-2/download', route =>
    route.fulfill({ contentType: 'application/pdf', path: 'tests/fixtures/sample-resume.pdf' }));
  await page.goto('/dashboard/resume/tailor?resumeDocument=doc-2&careerTarget=target-1&resumeVersion=ver-1&groundedReview=review-1');
  await page.getByRole('button', { name: 'Build draft from evidence' }).click();
  await expect(page.getByRole('link', { name: 'Evidence revision 2' })).toHaveAttribute(
    'href', '/dashboard/evidence?evidence=evidence-1&revision=2',
  );
  await page.getByLabel('Choose wording').selectOption('safe');
  await page.getByRole('button', { name: 'Apply chosen wording' }).click();
  await expect(page.frameLocator('iframe[title="Resume preview"]').getByText(text)).toBeVisible();
  const [download] = await Promise.all([
    page.waitForEvent('download'), page.getByRole('button', { name: 'Download PDF' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('grounded.pdf');
  expect(await download.failure()).toBeNull();
});

test('career preparation saves, reopens, and reviews a version', async ({ page, context }) => {
  await seedResumeSession(context);
  const endpoint = '**/api/v1/career/targets/target-1/preparation/jd-1';
  const version = { version: 1, created_at: '2026-11-28T12:00:00Z', reviewed_at: null };
  const preparation = {
    ...version, schema_version: 1, target_id: 'target-1', jd_evaluation_id: 'jd-1',
    jd_source: { source_id: 'source-1', source_version: 1 }, jd_text_sha256: 'a'.repeat(64), omitted_entries: 0,
    stories: [], brief: [], learning_plan: [{
      requirement: { requirement_id: 'must_have-1', revision: 'b'.repeat(64), source_start: 0, source_end: 9 },
      requirement_label: 'Terraform', evidence: null, kind: 'practice',
      suggestion: 'Practice Terraform in a small exercise.', status: 'suggested',
    }],
  };
  let saved = false;
  let reviewed = false;
  await page.route('**/api/v1/jd/grounded/preview', route => route.fulfill({ json: {
    evaluation_id: 'jd-1', resume_version_id: 'ver-1', jd_source: preparation.jd_source, choices: [],
  } }));
  await page.route(endpoint, async route => {
    if (route.request().method() === 'GET') {
      await route.fulfill({ json: saved ? [version] : [] });
      return;
    }
    expect(route.request().postDataJSON()).toEqual({
      previous_version: null, request_id: expect.stringMatching(/^[\da-f-]{36}$/i),
    });
    saved = true;
    await route.fulfill({ json: preparation });
  });
  const detail = () => ({ ...preparation, reviewed_at: reviewed ? '2026-11-28T12:01:00Z' : null });
  await page.route(endpoint + '/1', route => route.fulfill({ json: detail() }));
  await page.route(endpoint + '/1/review', route => {
    reviewed = true;
    return route.fulfill({ json: detail() });
  });

  await page.goto('/dashboard/resume/tailor?resumeDocument=doc-2&careerTarget=target-1&resumeVersion=ver-1&groundedReview=review-1');
  await page.getByRole('button', { name: 'Build draft from evidence' }).click();
  await page.getByText('Prepare for this target', { exact: true }).click();
  await page.getByRole('button', { name: 'Generate preparation' }).click();
  await expect(page.getByText('Practice Terraform in a small exercise.')).toBeVisible();
  await page.getByRole('button', { name: 'Mark version reviewed' }).click();
  await expect(page.getByText('Version reviewed', { exact: true })).toBeVisible();
  await page.getByText('Prepare for this target', { exact: true }).click();
  await page.getByText('Prepare for this target', { exact: true }).click();
  await expect(page.getByText('Practice Terraform in a small exercise.')).toBeVisible();
});
