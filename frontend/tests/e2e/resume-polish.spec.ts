// frontend/tests/e2e/resume-polish.spec.ts
import { test, expect } from '@playwright/test';
import path from 'path';
import { seedResumeSession } from './resume-session';

const UPLOAD_RESPONSE = {
  resume_document_id: 'doc-1',
  contact: { name: 'Jane Doe', email: 'jane@example.com', phone: null, links: [] },
  summary: 'Engineer.',
  experience: [
    {
      company: 'Acme',
      role: 'SWE',
      dates: '2022—now',
      location: null,
      bullets: [
        { id: 'b1', text: 'Built backend services', raw_text: 'Built backend services' },
      ],
    },
  ],
  education: [],
  skills: { hard: ['Python'], soft: [] },
  projects: [],
  certifications: [],
  raw_text: 'Jane Doe\nAcme — SWE\n- Built backend services',
};

const EVAL_RESPONSE = {
  evaluation_id: 'eval-1',
  overall_score: 62,
  readiness_label: 'needs_work',
  score_breakdown: { content_quality: 60, role_fit: 65, evidence_strength: 60, recruiter_readability: 70 },
  score_explanation: [],
  top_actions_before_applying: [],
  parser_confidence: 'high',
  bullet_flags: [
    {
      bullet_id: 'b1',
      severity: 'critical',
      reason: 'No quantification',
      category: 'quantification',
    },
  ],
  format_issues: [],
  summary_critique: 'Weak summary',
  ats_parseability: 88,
  ats_raw_text: 'Jane Doe\nSWE at Acme',
};

const REWRITE_RESPONSE = {
  rewritten: 'Built backend services serving [N users]',
  placeholders: [{ token: '[N users]', what: 'number of users' }],
  applied_changes: ['Added scope placeholder'],
};

const VERSION_RESPONSE = { version_id: 'ver-1' };

test('resume polish happy path', async ({ page, context }) => {
  await seedResumeSession(context);
  await page.route('**/api/v1/resumes/upload', (route) =>
    route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify(UPLOAD_RESPONSE) }));
  await page.route('**/api/v1/resumes/doc-1/evaluate', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(EVAL_RESPONSE) }));
  await page.route('**/api/v1/resumes/doc-1/rewrite/b1', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(REWRITE_RESPONSE) }));
  await page.route('**/api/v1/resumes/doc-1/versions', (route) =>
    route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify(VERSION_RESPONSE) }));
  await page.route('**/api/v1/credits/balance', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ balance: 10 }) }));

  await page.goto('/dashboard/resume');

  const file = path.resolve('tests/fixtures/sample-resume.pdf');
  await page.setInputFiles('input[type=file]', file);
  await page.getByRole('button', { name: 'Upload' }).click();

  await expect(page).toHaveURL(/\/dashboard\/resume\/doc-1\/edit$/);

  await page.getByRole('button', { name: /Check resume \(1 credit\)/ }).click();
  await expect(page.getByTestId('bullet-b1')).toHaveAttribute('data-severity', 'critical');

  await page.getByTestId('bullet-b1').click();
  await expect(page.getByText('Built backend services serving [N users]')).toBeVisible();
  await page.getByTestId('placeholder-[N users]').fill('1000');
  await page.getByRole('button', { name: 'Accept' }).click();

  await page.getByRole('button', { name: /Save edits \(1\)/ }).click();
  await expect(page.getByRole('button', { name: /Save edits/ })).toBeHidden();
});

test('the check uses the Profile target and says what it was judged against', async ({ page, context }) => {
  await seedResumeSession(context);
  const sent: Record<string, unknown>[] = [];
  await page.route('**/api/v1/user-profiles/**', (route) => route.fulfill({ json: {
    desired_roles: ['Backend Engineer'], target_market: 'IN', target_job_description: 'Run payment APIs at scale.',
  } }));
  await page.route('**/api/v1/resumes/upload', (route) =>
    route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify(UPLOAD_RESPONSE) }));
  await page.route('**/api/v1/resumes/doc-1/evaluate', (route) => {
    sent.push(route.request().postDataJSON());
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(EVAL_RESPONSE) });
  });
  await page.route('**/api/v1/credits/balance', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ balance: 10 }) }));

  await page.goto('/dashboard/resume');
  await page.setInputFiles('input[type=file]', path.resolve('tests/fixtures/sample-resume.pdf'));
  await page.getByRole('button', { name: 'Upload' }).click();
  await expect(page).toHaveURL(/\/dashboard\/resume\/doc-1\/edit$/);

  await expect(page.getByLabel('Target role')).toHaveValue('Backend Engineer');
  await expect(page.getByLabel('Target market')).toHaveValue('IN');
  const useJd = page.getByRole('checkbox', { name: 'Use the job description from your profile (26 characters)' });
  await expect(useJd).toBeChecked();
  await expect(page.getByRole('link', { name: 'Change in Profile' })).toHaveAttribute('href', '/dashboard/profile');
  // The posting itself is never shown on this screen, only its length.
  await expect(page.getByText('Run payment APIs at scale.')).toHaveCount(0);

  await page.getByRole('button', { name: 'Check resume (1 credit)' }).click();
  await expect(page.getByText(
    'Checked against: Backend Engineer (from your profile) · India (from your profile) · job description from your profile',
  )).toBeVisible();
  expect(sent[0]).toMatchObject({ target_role: 'Backend Engineer', country: 'IN', job_description: 'Run payment APIs at scale.' });

  await useJd.uncheck();
  await page.getByRole('button', { name: 'Check again (1 credit)' }).click();
  await expect(page.getByText('Checked against: Backend Engineer (from your profile) · India (from your profile)', { exact: true })).toBeVisible();
  expect(sent[1]).not.toHaveProperty('job_description');
});
