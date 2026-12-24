import { test, expect } from '@playwright/test';
import path from 'path';
import { createHash } from 'node:crypto';
import { seedResumeSession } from './resume-session';
import type { components } from '../../src/generated/api/types';

const API = 'http://localhost:8000';
const APP = `http://localhost:${process.env.E2E_PORT ?? '3000'}`;

const UPLOAD_RESPONSE = {
  resume_document_id: 'doc-2',
  original_filename: 'sample-resume.pdf',
  contact: { name: 'Jane Doe', email: 'jane@example.com', phone: null, links: [] },
  summary: 'Software engineer',
  experience: [
    {
      company: 'Acme',
      role: 'SWE',
      dates: '2022-2024',
      location: 'Remote',
      bullets: [{ id: 'b1', text: 'Built services', raw_text: 'Built services' }],
    },
  ],
  education: [],
  skills: { hard: ['Python'], soft: [] },
  projects: [],
  certifications: [],
  raw_text: 'Jane Doe\nBuilt services',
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
    company_name: 'Acme',
    job_title: 'Software Engineer',
  },
  diff_plan: {
    match_score: 75,
    must_have_coverage_found: ['Python'],
    must_have_coverage_missing: [],
    good_to_have_coverage_found: [],
    good_to_have_coverage_missing: [],
    content_budget: {
      source_page_estimate: 1,
      target_max_pages: 1,
      current_bullet_count: 1,
      recommended_bullet_budget: 8,
      page_fit_risk: 'low',
      guidance: 'Keep the strongest role-relevant evidence.',
    },
    bullet_fit: [{
      bullet_id: 'b1',
      relevance_score: 88,
      evidence_level: 'medium',
      recommendation: 'rewrite',
      matched_requirements: ['Python'],
      noise_flags: [],
      rationale: 'Relevant to the JD.',
    }],
    bullets: [
      {
        bullet_id: 'b1',
        old: 'Built services',
        new: 'Built Python services serving [N users]',
        reason: 'JD emphasizes Python services',
        placeholders: [{ token: '[N users]', what: 'scale' }],
        options: [
          {
            option_id: 'conservative',
            text: 'Built Python services for internal workflows.',
            reason: 'Close to original evidence.',
            placeholders: [],
          },
          {
            option_id: 'impact',
            text: 'Built Python services improving workflow reliability for [N users].',
            reason: 'Adds measurable placeholder.',
            placeholders: [{ token: '[N users]', what: 'user count' }],
          },
          {
            option_id: 'keyword',
            text: 'Developed Python backend services aligned to REST workflows.',
            reason: 'Aligns JD keywords.',
            placeholders: [],
          },
        ],
      },
    ],
    skills_reorder: null,
    summary_rewrite: null,
    suggested_additions: [],
  },
} satisfies components['schemas']['JDAnalysisResponse'];

const APPLY_RESPONSE = {
  version_id: 'ver-2',
  company_name: null,
  preview_html: '<html><body><h1>Jane Doe</h1><p>Built Python services.</p></body></html>',
  suggested_template: 'us-swe',
  filename_hint: 'jane-doe-acme-swe.pdf',
} satisfies components['schemas']['ApplyTailorResponse'];

test('compiled theme preserves shared control geometry, focus and dark colors', async ({ page }) => {
  await page.goto('/login');
  // Exercise the real application stylesheet, including utilities consumed by
  // shared inputs, popovers and responsive dashboard controls.
  await page.evaluate(() => {
    const host = document.createElement('div');
    host.id = 'style-contract';
    host.innerHTML = '<input aria-label="Style contract" class="bg-background text-foreground border border-input rounded-md shadow-sm focus:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ring-offset-background" /><div class="rounded-sm backdrop-blur-sm shrink-0"></div><div id="variable-contract" class="h-(--cell-size) max-h-(--radix-select-content-available-height) origin-(--radix-popover-content-transform-origin)" style="--cell-size:32px;--radix-select-content-available-height:160px;--radix-popover-content-transform-origin:10px 20px"></div>';
    document.body.append(host);
    const swatch = document.createElement('div');
    swatch.id = 'chart-contract';
    swatch.className = 'border border-(--color-border) bg-(--color-bg)';
    swatch.style.setProperty('--color-border', 'rgb(0, 0, 255)');
    swatch.style.setProperty('--color-bg', 'rgb(255, 0, 0)');
    host.append(swatch);
  });
  const control = page.getByRole('textbox', { name: 'Style contract' });
  const decoration = page.locator('#style-contract > div').first();
  await expect(control).toHaveCSS('border-radius', '2px');
  await expect(control).toHaveCSS('border-top-width', '1px');
  await expect(control).toHaveCSS('box-shadow', /0px 1px 2px/);
  await expect(decoration).toHaveCSS('border-radius', '0px');
  await expect(decoration).toHaveCSS('backdrop-filter', 'blur(4px)');
  await expect(decoration).toHaveCSS('flex-shrink', '0');
  await control.focus();
  await expect(control).toHaveCSS('box-shadow', /0px 0px 0px 4px/);
  // Tailwind 4 hides the normal outline and restores it in forced-colors mode;
  // preserve the accessibility behavior rather than its normal-mode encoding.
  await page.emulateMedia({ forcedColors: 'active' });
  await expect(control).toHaveCSS('outline-style', 'solid');
  await expect(control).toHaveCSS('outline-width', '2px');
  await page.emulateMedia({ forcedColors: 'none' });
  const variableControl = page.locator('#variable-contract');
  await expect(variableControl).toHaveCSS('height', '32px');
  await expect(variableControl).toHaveCSS('max-height', '160px');
  await expect(variableControl).toHaveCSS('transform-origin', '10px 20px');
  await expect(page.locator('#chart-contract')).toHaveCSS('background-color', 'rgb(255, 0, 0)');
  await expect(page.locator('#chart-contract')).toHaveCSS('border-top-color', 'rgb(0, 0, 255)');
  for (const [theme, background, foreground] of [
    ['light', 'rgb(235, 233, 229)', 'rgb(26, 26, 26)'],
    ['dark', 'rgb(20, 20, 20)', 'rgb(230, 228, 224)'],
  ]) {
    await page.locator('html').evaluate((element, dark) => element.classList.toggle('dark', dark), theme === 'dark');
    await expect(control).toHaveCSS('background-color', background);
    await expect(control).toHaveCSS('color', foreground);
  }
});

test('protected dashboard route redirects when unauthenticated', async ({ page }) => {
  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/$/);
});

test('landing and login deliver a nonce CSP without blocking hydration', async ({ page }) => {
  const blockedScripts: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error' && /Content Security Policy.*script|Refused to execute.*script/i.test(message.text())) {
      blockedScripts.push(message.text());
    }
  });

  const landing = await page.goto('/');
  const policy = landing?.headers()['content-security-policy'] ?? '';
  const nonce = policy.match(/script-src[^;]*'nonce-([^']+)'/)?.[1];
  expect(nonce).toBeTruthy();
  expect(policy).not.toMatch(/script-src[^;]*'unsafe-inline'/);
  expect(policy).toContain("frame-ancestors 'none'");
  expect(policy).toContain("object-src 'none'");
  expect(landing?.headers()['x-xss-protection']).toBeUndefined();
  expect(landing?.headers()['cross-origin-embedder-policy']).toBeUndefined();
  expect(await page.locator('#prismpro-structured-data').evaluate((script: HTMLScriptElement) => script.nonce)).toBe(nonce);
  await page.getByRole('button', { name: /toggle theme/i }).click();

  const login = await page.goto('/login');
  expect(login?.headers()['content-security-policy']).toMatch(/script-src[^;]*'nonce-[^']+'/);
  expect(blockedScripts).toEqual([]);
});

test('authenticated dashboard loads with non-production bypass', async ({ page, context }) => {
  const pageErrors: Error[] = [];
  page.on('pageerror', (error) => pageErrors.push(error));
  await context.addCookies([{ name: 'test-bypass-auth', value: '1', url: APP }]);
  await page.route(`${API}/api/v1/credits/balance`, (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ balance: 90 }) }));
  await page.route(`${API}/api/v1/jobs/stats**`, (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
      total_jobs: 0,
      total_applied: 0,
      success_rate: 0,
      period_jobs: 0,
      period_applied: 0,
      time_range: 'last_30_days',
      daily_stats: [],
    }) }));
  await page.route(`${API}/api/v1/jobs/recent-applications**`, (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([]) }));

  await page.goto('/dashboard');
  await expect(page.locator('body')).toBeVisible();
  await expect(page.getByText(/neither predicts a hiring outcome/)).toBeVisible();
  await expect(page.getByText(/get.*ATS score/i)).toHaveCount(0);
  expect(pageErrors.map((error) => error.message)).not.toEqual(
    expect.arrayContaining([expect.stringContaining('Hydration failed')]),
  );
});

test('shared layout reserves sidebar space only on desktop, including collapse and resize', async ({ page, context }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await context.addCookies([{ name: 'test-bypass-auth', value: '1', url: APP }]);
  await page.route(`${API}/api/v1/credits/balance`, route => route.fulfill({ json: { balance: 90 } }));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/dashboard/resume');
  const main = page.getByRole('main');
  await expect(main).toHaveCSS('margin-left', '0px');
  for (const width of [768, 1023, 1024, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(main).toHaveCSS('margin-left', width >= 1024 ? '280px' : '0px');
  }
  // The existing sidebar toggle is icon-only; scope it to the desktop navigation.
  await page.locator('nav:visible button').first().click();
  await expect(main).toHaveCSS('margin-left', '80px');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(main).toHaveCSS('margin-left', '0px');
  await expect(main).toHaveCSS('transition-property', 'none');
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(main).toHaveCSS('margin-left', '80px');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect(main).toHaveCSS('transition-duration', '0.6s');
  // Exercise keyboard expansion; the dev server's toolbar overlays this footer.
  await page.locator('nav:visible button').last().focus();
  await page.keyboard.press('Enter');
  await expect(main).toHaveCSS('margin-left', '280px');
});

test('shared dashboard header keeps its controls in view on mobile', async ({ page, context }) => {
  await seedResumeSession(context);
  await page.route(`${API}/api/v1/credits/balance`, route => route.fulfill({ json: { balance: 123456789 } }));
  await page.route(`${API}/api/v1/career/**`, route => route.fulfill({ json: [] }));
  const header = page.getByRole('main').locator('> header');
  const account = header.getByRole('button', { name: 'Account menu' });

  await page.setViewportSize({ width: 390, height: 844 });
  for (const route of ['/dashboard/career', '/dashboard/profile']) {
    await page.goto(route);
    await expect(header.getByTestId('credits-badge')).toHaveText('123456789');
    await expect(account).toBeInViewport({ ratio: 1 });
    await expect(header.getByRole('button', { name: 'Open navigation' })).toBeInViewport({ ratio: 1 });
    await expect(header.getByRole('button', { name: 'Search jobs and companies' })).toHaveCount(0);
    await expect(header.getByRole('button', { name: 'Toggle theme' })).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  }
  await page.setViewportSize({ width: 320, height: 844 });
  await expect(account).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  for (const name of ['Open navigation', 'Toggle theme', 'Account menu']) {
    const button = header.getByRole('button', { name, exact: true });
    await expect(button).toBeInViewport({ ratio: 1 });
    expect(await button.boundingBox()).toMatchObject({ width: 44, height: 44 });
  }
  await account.press('Enter');
  await expect(page.getByRole('menuitem', { name: /^sign out$/i })).toBeInViewport({ ratio: 1 });

  await page.keyboard.press('Escape');
  await expect(account).toBeFocused();
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(header.getByPlaceholder(/Search jobs, companies/)).toHaveCount(0);
  // The browser's own find shortcut is no longer hijacked by a job-search modal.
  const findShortcut = await page.evaluate(() => {
    const event = new KeyboardEvent('keydown', { key: 'f', metaKey: true, ctrlKey: true, bubbles: true, cancelable: true });
    return document.dispatchEvent(event);
  });
  expect(findShortcut).toBe(true);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(account).toBeInViewport({ ratio: 1 });
});

for (const viewport of [
  { width: 639, height: 900 },
  { width: 640, height: 900 },
  { width: 744, height: 1133 },
  { width: 767, height: 1024 },
  { width: 768, height: 1024 },
  { width: 820, height: 1180 },
  { width: 1023, height: 768 },
  { width: 1024, height: 768 },
  { width: 1133, height: 744 },
]) {
  test(`account menu fits at ${viewport.width} × ${viewport.height}`, async ({ page, context }) => {
    await seedResumeSession(context);
    await page.route(`${API}/api/v1/credits/balance`, route => route.fulfill({ json: { balance: 123456789 } }));
    await page.setViewportSize(viewport);
    await page.goto('/dashboard/resume');
    const account = page.getByRole('button', { name: 'Account menu' });
    await expect(page.getByTestId('credits-badge')).toHaveText('123456789');
    await expect(account).toBeInViewport({ ratio: 1 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    const settings = page.getByRole('main').locator('> header').getByRole('link', { name: 'Settings' });
    await expect(settings).toBeInViewport({ ratio: 1 });
    expect(await settings.boundingBox()).toMatchObject({ width: 44, height: 44 });
    await settings.press('Enter');
    await expect(page).toHaveURL(/\/dashboard\/settings$/);

    await account.press('Enter');
    for (const name of ['Profile', 'Settings', 'Sign Out']) {
      await expect(page.getByRole('menuitem', { name: new RegExp(`^${name}$`, 'i') })).toBeInViewport({ ratio: 1 });
    }
    await page.keyboard.press('Escape');
    await expect(account).toBeFocused();
    await account.click();
    await page.getByRole('menuitem', { name: /^profile$/i }).click();
    await expect(page).toHaveURL(/\/dashboard\/profile$/);
  });
}

test('tablet navigation closes on Escape and after choosing Profile', async ({ page, context }) => {
  await seedResumeSession(context);
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.goto('/dashboard/resume');
  const trigger = page.getByRole('button', { name: 'Open navigation' });
  const drawer = page.getByRole('dialog', { name: 'Workspace navigation' });

  await trigger.press('Enter');
  await expect(drawer.getByRole('button', { name: 'Close navigation' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  await expect(trigger).toBeFocused();

  await trigger.click();
  await drawer.getByRole('link', { name: 'Profile', exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard\/profile$/);
  await expect(drawer).toBeHidden();
  await expect(trigger).toBeFocused();

  await trigger.click();
  await page.setViewportSize({ width: 1133, height: 744 });
  await expect(drawer).toBeHidden();
  await expect(page.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name: 'Prism Pro', exact: true })).toBeFocused();
  await expect(page.getByRole('button', { name: 'Account menu' })).toBeInViewport({ ratio: 1 });
});

for (const width of [768, 1024]) {
  test(`sidebar sign out clears the session at ${width}px`, async ({ page, context }) => {
    await seedResumeSession(context);
    await page.route('https://test.supabase.co/auth/v1/logout**', route => route.fulfill({ status: 204 }));
    await page.setViewportSize({ width, height: 1024 });
    await page.goto('/dashboard/resume');
    await expect(page.getByRole('button', { name: 'Account menu' })).toBeAttached();
    if (width === 768) {
      await page.getByRole('button', { name: 'Open navigation' }).click();
    }
    await context.clearCookies({ name: 'test-bypass-auth' });
    await page.getByRole('navigation').getByRole('button', { name: 'Sign Out' }).click();
    await expect(page).toHaveURL(`${APP}/`);
    expect((await context.cookies(APP)).some(cookie => cookie.name.startsWith('sb-') && cookie.name.includes('-auth-token'))).toBe(false);
    await page.goto('/dashboard/profile');
    await expect(page).toHaveURL(`${APP}/`);
  });
}

test('tailor MVP flow uploads, edits pointer, applies, and exposes download contract', async ({ page, context }) => {
  await seedResumeSession(context);

  await page.route(`${API}/api/v1/credits/balance`, (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ balance: 90 }) }));
  await page.route(`${API}/api/v1/resumes/upload`, (route) =>
    route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify(UPLOAD_RESPONSE) }));
  await page.route(`${API}/api/v1/jd/analyze`, (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(ANALYZE_RESPONSE) }));

  let applyPayload: unknown = null;
  await page.route(`${API}/api/v1/jd/jd-1/apply`, async (route) => {
    applyPayload = await route.request().postDataJSON();
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(APPLY_RESPONSE) });
  });
  await page.route(`${API}/api/v1/tailored-resumes/ver-2/download`, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/pdf',
      headers: { 'content-disposition': 'attachment; filename="jane-doe-acme-swe.pdf"' },
      body: Buffer.from('%PDF-1.4 smoke'),
    }));

  await page.goto('/dashboard/resume/tailor');

  const file = path.resolve('tests/fixtures/sample-resume.pdf');
  await page.getByRole('button', { name: 'Choose file' }).click();
  await page.locator('input[type=file]').setInputFiles(file);
  await page.getByRole('button', { name: 'Upload' }).click();

  await page.locator('#jd').fill('We are hiring a Python software engineer. '.repeat(3));
  await page.getByRole('button', { name: /Analyze \(2 credits\)/ }).click();

  await expect(page.getByTestId('change-bullet-b1')).toBeVisible();
  await expect(page.getByTestId('match-score')).toHaveCount(0);
  await expect(page.getByText(/Only add a skill.*actual experience/)).toBeVisible();
  await page.getByLabel('Suggested bullet text').fill('Edited Python services pointer for Acme.');

  await page.getByTestId('tailor-apply').click();
  await expect(page.getByRole('button', { name: 'Download PDF' })).toBeVisible();
  const resumePreview = page.getByTitle('Resume preview');
  await expect(resumePreview).toBeVisible();
  await expect(page.frameLocator('iframe[title="Resume preview"]').locator('h1')).toHaveText('Jane Doe');
  expect(applyPayload).toEqual({
    accepted_changes: [{
      type: 'bullet_update',
      bullet_id: 'b1',
      new_text: 'Edited Python services pointer for Acme.',
    }],
  });
});

for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
  test(`resume findings and document checks preserve evaluate/rewrite/save at ${viewport.width}px`, async ({ page, context }) => {
    await page.setViewportSize(viewport);
    await seedResumeSession(context);
    await page.route(`${API}/api/v1/credits/balance`, route => route.fulfill({ json: { balance: 90 } }));
    await page.route(`${API}/api/v1/resumes/upload`, route => route.fulfill({ status: 201, json: UPLOAD_RESPONSE }));
    const evaluated: Array<{ version_id?: string }> = [];
    await page.route(`${API}/api/v1/resumes/doc-2/evaluate`, route => {
      evaluated.push(route.request().postDataJSON());
      return route.fulfill({ json: {
      evaluation_id: 'eval-1', overall_score: 62, readiness_label: 'needs_work',
      score_breakdown: { content_quality: 60, role_fit: 65, evidence_strength: 60, recruiter_readability: 70 },
      score_explanation: [{ category: 'evidence_strength', score: 60, reason: 'Clarify your personal contribution.',
        evidence: [], before_applying_action: 'Describe the component you built.' }],
      top_actions_before_applying: ['Review ownership claims.'], parser_confidence: 'high',
      bullet_flags: [
        { bullet_id: 'b1', severity: 'warning', reason: 'Clarify ownership', category: 'clarity' },
        { bullet_id: 'b1', severity: 'warning', reason: 'Describe scope', category: 'structure' },
      ],
      format_issues: [], summary_critique: 'Check suggestions against your actual work.',
      ats_parseability: 88, ats_raw_text: '<script>synthetic-source</script>',
    } satisfies components['schemas']['ResumeEvaluationResponse'] }); });
    const rewritten: Array<{ version_id?: string; findings: unknown[] }> = [];
    await page.route(`${API}/api/v1/resumes/doc-2/rewrite/b1`, route => {
      rewritten.push(route.request().postDataJSON());
      return route.fulfill({ json: {
        rewritten: 'Built backend services for [N users].',
        placeholders: [{ token: '[N users]', what: 'user count' }], applied_changes: ['Clarified contribution'],
      } });
    });
    const saved: Array<{ parent_version_id?: string; source?: string; change_set: unknown[] }> = [];
    await page.route(`${API}/api/v1/resumes/doc-2/versions`, async route => {
      saved.push(route.request().postDataJSON());
      await route.fulfill({ status: 201, json: { version_id: `version-${saved.length}` } });
    });
    await page.goto('/dashboard/resume');
    await page.locator('input[type=file]').setInputFiles(path.resolve('tests/fixtures/sample-resume.pdf'));
    await page.getByRole('button', { name: 'Upload', exact: true }).click();
    await expect(page).toHaveURL(/\/doc-2\/edit$/);
    await expect(page.getByRole('tab', { name: 'Document checks' })).toBeDisabled();
    await page.getByRole('button', { name: 'Check resume (1 credit)' }).click();
    await expect(page.getByText('Clarify your personal contribution.')).toBeVisible();
    await expect(page.getByText('Review ownership claims.')).toBeVisible();
    await expect(page.getByText(/Overall:|Potential Score/)).toHaveCount(0);
    await expect(page.getByTestId('ats-raw-text')).toHaveCount(0);
    await test.info().attach(`content-findings-${viewport.width}`, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
    // Exercise keyboard tab activation, not only pointer navigation.
    await page.getByRole('tab', { name: 'Document checks' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByText(/not measure candidate quality or hiring probability/)).toBeVisible();
    await expect(page.getByTestId('ats-raw-text')).toHaveText('<script>synthetic-source</script>');
    await expect(page.getByRole('progressbar', { name: 'PrismPro document parseability' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await test.info().attach(`document-checks-${viewport.width}`, { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
    await page.getByRole('tab', { name: 'Resume', exact: true }).click();
    await page.getByTestId('bullet-b1').getByRole('button').focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'Why this bullet was flagged' })).toBeVisible();
    await expect(page.getByRole('dialog').getByText('Clarify ownership', { exact: true })).toBeVisible();
    await expect(page.getByRole('dialog').getByText('Describe scope', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Accept', exact: true })).toBeDisabled();
    await page.getByRole('textbox', { name: 'user count' }).fill('3 users');
    await page.getByRole('button', { name: 'Accept', exact: true }).click();
    await page.getByRole('button', { name: 'Save edits (1)' }).click();
    await expect(page.getByRole('button', { name: /Save edits/ })).toBeHidden();
    expect(saved[0]).toEqual({ source: 'editor', change_set: [{ type: 'bullet_update', bullet_id: 'b1', new_text: 'Built backend services for 3 users.' }] });
    expect(rewritten[0].findings).toHaveLength(2);
    await page.getByTestId('bullet-b1').getByRole('button').click();
    await expect(page.getByRole('dialog').getByText('Built backend services for 3 users.', { exact: true })).toBeVisible();
    await page.getByRole('textbox', { name: 'user count' }).fill('4 users');
    await page.getByRole('button', { name: 'Accept', exact: true }).click();
    await page.getByRole('button', { name: 'Check again (1 credit)' }).click();
    await expect(page.getByText('Clarify your personal contribution.')).toBeVisible();
    await expect.poll(() => evaluated.length).toBe(2);
    expect(saved[1].parent_version_id).toBe('version-1');
    expect(rewritten[1].version_id).toBe('version-1');
    expect(evaluated[1].version_id).toBe('version-2');
    await page.reload();
    await expect(page.getByTestId('bullet-b1')).toContainText('Built backend services for 4 users.');
  });
}

test('grounded résumé findings use the selected target and refresh revoked citations', async ({ page, context }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await seedResumeSession(context);
  await page.route(`${API}/api/v1/credits/balance`, route => route.fulfill({ json: { balance: 90 } }));
  await page.route(`${API}/api/v1/resumes/upload`, route => route.fulfill({ status: 201, json: UPLOAD_RESPONSE }));
  await page.route(`${API}/api/v1/career/targets?**`, route => route.fulfill({ json: [{
    owner_id: 'resume-test-user', target_id: 'platform', status: 'active',
    role_family: 'Platform Engineer', seniority: 'Senior',
  }] }));
  const review = {
    schema_version: 1, mode: 'evidence_grounded', target_id: 'platform', target_role: 'Platform Engineer', resume_version_id: null,
    policy: { schema_version: 1, profile_id: 'universal', policy_version: 'resume-review-v1',
      universal_rules_version: 'resume-review-v1', market_overlay: 'universal', page_limit: 2 },
    findings: [{
      schema_version: 1, finding_id: 'evidence-1', category: 'evidence', severity: 'info', blocking: false,
      policy_profile_id: 'universal', rule_version: 'resume-review-v1', reason_code: 'confirmed_application',
      explanation: 'Confirmed evidence supports this target focus.', next_action: 'Review the cited revision.',
      source: null, source_locator: null, evidence_revisions: [{ evidence_id: 'synthetic-proof', revision: 2 }],
    }],
  } satisfies components['schemas']['GroundedResumeReview'];
  await page.route(`${API}/api/v1/resumes/doc-2/evaluate`, route => {
    expect(route.request().postDataJSON()).toEqual({ grounded_review: true, target_id: 'platform' });
    return route.fulfill({ json: {
      evaluation_id: 'eval-1', overall_score: 62, readiness_label: 'needs_work',
      score_breakdown: { content_quality: 60, role_fit: 65, evidence_strength: 60, recruiter_readability: 70 },
      score_explanation: [], top_actions_before_applying: [], parser_confidence: 'high',
      bullet_flags: [], format_issues: [], summary_critique: null, ats_parseability: 88, ats_raw_text: '',
      grounded_review: review,
    } satisfies components['schemas']['ResumeEvaluationResponse'] });
  });
  await page.route(`${API}/api/v1/resumes/doc-2?**`, route => {
    expect(new URL(route.request().url()).searchParams.get('grounded_evaluation_id')).toBe('eval-1');
    return route.fulfill({ json: {
      resume: { id: 'doc-2', resume_document_id: 'doc-2', filename: 'test.pdf', original_filename: 'test.pdf',
        file_size: 0, file_type: 'pdf', uploaded_at: null, evaluation_status: 'completed',
        is_primary: true, evaluation_result: null },
      evaluation: null,
      grounded_evaluation_id: 'eval-1',
      grounded_review: { ...review, findings: [], needs_refresh: true, mode: 'document_only' },
    } satisfies components['schemas']['ResumeDetailResponse'] });
  });
  await page.goto('/dashboard/resume');
  await page.locator('input[type=file]').setInputFiles(path.resolve('tests/fixtures/sample-resume.pdf'));
  await page.getByRole('button', { name: 'Upload', exact: true }).click();
  await expect(page).toHaveURL(/\/doc-2\/edit$/);
  await page.getByLabel('Target role', { exact: true }).fill('');
  await page.getByText('Use a saved career target').click();
  await page.getByRole('combobox', { name: 'Career target' }).selectOption('platform');
  await page.getByRole('button', { name: 'Check resume (1 credit)' }).click();
  const citation = page.getByRole('link', { name: 'View evidence revision 2' });
  await expect(citation).toHaveAttribute('href', '/dashboard/evidence?evidence=synthetic-proof&revision=2');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Refresh last check' }).click();
  await expect(page.getByText(/Some cited evidence is no longer eligible/)).toBeVisible();
  await expect(citation).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('docs describe the current product without score promises on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/docs');
  await expect(page.getByRole('heading', { level: 1, name: /PrismPro documentation/ })).toBeVisible();
  await expect(page.getByText(/does not promise ATS scores/)).toBeVisible();
  await expect(page.getByText(/Sign in with Google/)).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await test.info().attach('diagnostic-docs-mobile', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
});

test('failed re-analysis clears old suggestions and preview until a manual retry succeeds', async ({ page, context }) => {
  await seedResumeSession(context);
  await page.route(`${API}/api/v1/credits/balance`, route =>
    route.fulfill({ json: { balance: 90 } }));
  await page.route(`${API}/api/v1/resumes/upload`, route =>
    route.fulfill({ status: 201, json: UPLOAD_RESPONSE }));
  let analyses = 0;
  let releaseFailure!: () => void;
  const failureGate = new Promise<void>(resolve => { releaseFailure = resolve; });
  await page.route(`${API}/api/v1/jd/analyze`, async route => {
    analyses += 1;
    if (analyses === 2) {
      await failureGate;
      await route.fulfill({ status: 503, headers: { 'X-Request-ID': '7018a0a3-9431-4bc4-b4ce-719a579588a1' }, json: {
        code: 'service_unavailable', message: 'private-provider-sentinel', detail: 'private-provider-sentinel',
        request_id: '7018a0a3-9431-4bc4-b4ce-719a579588a1', retryable: false,
      } satisfies components['schemas']['APIErrorEnvelope'] });
    } else {
      await route.fulfill({ json: { ...ANALYZE_RESPONSE, jd_evaluation_id: `jd-${analyses}` } });
    }
  });
  const appliedEvaluations: string[] = [];
  await page.route(`${API}/api/v1/jd/*/apply`, async route => {
    appliedEvaluations.push(new URL(route.request().url()).pathname);
    await route.fulfill({ json: APPLY_RESPONSE });
  });

  await page.goto('/dashboard/resume/tailor');
  await page.getByRole('button', { name: 'Choose file' }).click();
  await page.locator('input[type=file]').setInputFiles(path.resolve('tests/fixtures/sample-resume.pdf'));
  await page.getByRole('button', { name: 'Upload' }).click();
  await page.locator('#jd').fill('We are hiring a Python software engineer. '.repeat(3));
  await page.getByRole('button', { name: /Analyze \(2 credits\)/ }).click();
  await expect(page.getByTestId('change-bullet-b1')).toBeVisible();
  await page.getByTestId('tailor-apply').click();
  await expect(page.getByRole('button', { name: 'Download PDF' })).toBeVisible();

  const newJd = 'A new role needs Python backend development experience. '.repeat(3);
  await page.locator('#jd').fill(newJd);
  await page.getByRole('button', { name: /Analyze \(2 credits\)/ }).click();
  try {
    await expect(page.getByRole('button', { name: 'Analyzing…' })).toBeDisabled();
    await expect(page.getByTestId('change-bullet-b1')).toHaveCount(0);
    await expect(page.getByTestId('tailor-apply')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Download PDF' })).toHaveCount(0);
  } finally {
    releaseFailure();
  }
  // The failure is reported once, as a toast. Hovering keeps it open while it is inspected.
  const failureToast = page.getByRole('region', { name: /Notifications/ }).locator('li').filter({ hasText: 'Analyze failed' });
  await expect(failureToast).toBeVisible();
  await failureToast.hover();
  await expect(page.getByText('Analyze failed', { exact: true })).toHaveCount(1);
  // APIError copy and diagnostic metadata are asserted at the shared-client boundary.
  await expect(page.getByText('private-provider-sentinel', { exact: false })).toHaveCount(0);
  await expect(page.locator('#jd')).toHaveValue(newJd);
  await expect(page.getByTestId('change-bullet-b1')).toHaveCount(0);
  await expect(page.getByTestId('tailor-apply')).toHaveCount(0);
  expect(analyses).toBe(2);

  // The failure message must remain readable in both supported themes.
  const transitions = await page.addStyleTag({ content: '* { transition: none !important; }' });
  for (const theme of ['light', 'dark']) {
    await page.locator('html').evaluate((element, dark) => element.classList.toggle('dark', dark), theme === 'dark');
    const contrast = await failureToast.evaluate(element => {
      const luminance = (color: string) => {
        const channels = color.match(/[\d.]+/g)!.slice(0, 3).map(value => {
          const channel = Number(value) / 255;
          return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
        });
        return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
      };
      let surface: Element | null = element;
      while (surface && getComputedStyle(surface).backgroundColor === 'rgba(0, 0, 0, 0)') {
        surface = surface.parentElement;
      }
      if (!surface) throw new Error('No opaque recovery-message surface found');
      const foreground = luminance(getComputedStyle(element).color);
      const background = luminance(getComputedStyle(surface).backgroundColor);
      return (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05);
    });
    expect(contrast, `${theme} recovery text contrast`).toBeGreaterThanOrEqual(4.5);
    await test.info().attach(`recovery-${theme}`, { body: await page.screenshot(), contentType: 'image/png' });
  }
  await transitions.evaluate(element => element.parentNode?.removeChild(element));

  await page.getByRole('button', { name: /Analyze \(2 credits\)/ }).click();
  await expect(page.getByTestId('change-bullet-b1')).toBeVisible();
  await page.getByTestId('tailor-apply').click();
  await expect(page.getByRole('button', { name: 'Download PDF' })).toBeVisible();
  expect(analyses).toBe(3);
  expect(appliedEvaluations).toEqual(['/api/v1/jd/jd-1/apply', '/api/v1/jd/jd-3/apply']);
});

test('profile preferences save on the first edit and survive reload when resumes are unavailable', async ({ context, page }) => {
  await seedResumeSession(context);
  const profilePath = '/api/v1/user-profiles/resume-test-user';
  let roles: string[] = [];
  await context.route(API + '/api/v1/**', async (route) => {
    const request = route.request();
    switch (new URL(request.url()).pathname) {
      case '/api/v1/resumes/list':
        return route.fulfill({ status: 503, json: { detail: 'Temporarily unavailable' } });
      case '/api/v1/credits/balance':
        return route.fulfill({ json: { balance: 90 } });
      case '/api/v1/jobs/stats':
        return route.fulfill({ json: {} });
      case '/api/v1/jobs/recent-applications':
        return route.fulfill({ json: [] });
      case profilePath:
        if (request.method() === 'GET') return route.fulfill({ json: { exists: roles.length > 0, desired_roles: roles } });
        return route.fulfill({ status: 404, json: { detail: 'Profile not found' } });
      case profilePath + '/preferences':
        expect(request.method()).toBe('PUT');
        expect(request.headers().authorization).toBe('Bearer synthetic-resume-test-token');
        expect(request.postDataJSON()).toEqual({ desired_roles: ['QA Engineer'] });
        roles = request.postDataJSON().desired_roles;
        return route.fulfill({ json: { desired_roles: roles } });
      default:
        return route.fulfill({ status: 404, json: { detail: 'Unmocked path' } });
    }
  });

  await page.goto('/dashboard/profile');
  await page.getByRole('button', { name: 'Edit job preferences' }).click();
  await page.getByRole('textbox', { name: 'Roles (comma separated)' }).fill('QA Engineer');
  await page.getByRole('button', { name: 'Commit Changes' }).click();
  await expect(page.getByText('Preferences updated successfully')).toBeVisible();
  await page.reload();
  await expect(page.getByText('QA Engineer', { exact: true })).toBeVisible();
});

test('profile preferences leave unrelated legacy values untouched', async ({ context, page }) => {
  await seedResumeSession(context);
  const profilePath = '/api/v1/user-profiles/resume-test-user';
  const preferredLocations = ['Remote', ''];
  let submitted: unknown;
  await context.route(`${API}/api/v1/**`, async route => {
    const request = route.request();
    switch (new URL(request.url()).pathname) {
      case profilePath:
        return route.fulfill({ json: { exists: true, preferred_locations: preferredLocations } });
      case profilePath + '/preferences':
        submitted = request.postDataJSON();
        return route.fulfill({ json: { desired_roles: ['QA Engineer'], preferred_locations: preferredLocations } });
      case '/api/v1/resumes/list':
        return route.fulfill({ json: { resumes: [], total_count: 0, totalCount: 0 } });
      case '/api/v1/jobs/recent-applications':
      case '/api/v1/tailored-resumes':
        return route.fulfill({ json: [] });
      default:
        return route.fulfill({ json: {} });
    }
  });

  await page.goto('/dashboard/profile');
  await page.getByRole('button', { name: 'Edit job preferences' }).click();
  await page.getByRole('textbox', { name: 'Roles (comma separated)' }).fill('QA Engineer');
  await page.getByRole('button', { name: 'Commit Changes' }).click();
  await expect(page.getByText('Preferences updated successfully')).toBeVisible();
  expect(submitted).toEqual({ desired_roles: ['QA Engineer'] });
});

function profileResume(id: string, filename: string, primary: boolean): components['schemas']['ResumeListItem'] {
  return {
    id, resume_document_id: id, filename, original_filename: filename, file_size: 100, file_type: 'pdf',
    uploaded_at: '2026-01-05T12:00:00Z', evaluation_status: 'pending', is_primary: primary, evaluation_result: null,
  };
}

test('profile lists evaluated résumés without a combined score', async ({ context, page }) => {
  await seedResumeSession(context);
  const detailRequests: string[] = [];
  const active = profileResume('prior-review', 'Reviewed.pdf', true);
  active.evaluation_status = 'completed';
  active.evaluation_result = {
    id: 'evaluation-1', resume_id: active.id, resume_document_id: active.id,
    overall_score: 87, readiness_label: 'minor_edits', parser_confidence: 'high',
    score_breakdown: { content_quality: 87, role_fit: 87, evidence_strength: 87, recruiter_readability: 87 },
    score_explanation: [], top_actions_before_applying: [], bullet_flags: [], format_issues: [],
    ats_score: 80, ats_compliance_score: 80, content_quality_score: 87, experience_points_score: 87,
    job_relevance_score: 87, quality_checks_score: 87, strengths: [], improvements: [],
    ats_compatibility: 'good', detailed_feedback: null,
    keyword_analysis: { relevant: [], missing: [], score: 87 }, created_at: null,
  };
  const archived = profileResume('older-review', 'Previous.pdf', false);
  await context.route(`${API}/api/v1/**`, route => {
    switch (new URL(route.request().url()).pathname) {
      case '/api/v1/resumes/list':
        return route.fulfill({ json: { resumes: [active, archived], total_count: 2, totalCount: 2 } });
      case '/api/v1/resumes/prior-review':
      case '/api/v1/resumes/older-review':
        detailRequests.push(route.request().url());
        return route.fulfill({ json: { evaluation: active.evaluation_result } });
      case '/api/v1/tailored-resumes':
      case '/api/v1/jobs/recent-applications':
        return route.fulfill({ json: [] });
      default:
        return route.fulfill({ json: {} });
    }
  });
  await page.goto('/dashboard/profile');
  const row = page.getByRole('row').filter({ hasText: 'Reviewed.pdf' });
  await expect(row).toBeVisible();
  await expect.soft(row.getByRole('cell', { name: 'Active', exact: true })).toBeVisible();
  const previous = page.getByRole('row').filter({ hasText: 'Previous.pdf' });
  await expect(previous.getByRole('cell', { name: 'Archived' })).toBeVisible();
  expect(detailRequests).toEqual([]);
  await expect(page.getByRole('columnheader', { name: /score/i })).toHaveCount(0);
  await expect(row).not.toContainText('87.0');
});

test('profile keeps the preference draft and latest résumé list after an upload', async ({ context, page }) => {
  await seedResumeSession(context);
  let uploaded = false;
  let staleReads = 0;
  let finishStaleRead!: () => void;
  const staleRead = new Promise<void>(resolve => { finishStaleRead = resolve; });
  const profilePath = '/api/v1/user-profiles/resume-test-user';
  await context.route(`${API}/api/v1/**`, async route => {
    switch (new URL(route.request().url()).pathname) {
      case profilePath:
        return route.fulfill({ json: { exists: true, desired_roles: ['Original role'] } });
      case '/api/v1/resumes/upload':
        uploaded = true;
        return route.fulfill({ json: { resume_document_id: 'qa-upload', original_filename: 'qa-upload.pdf' } });
      case '/api/v1/resumes/list':
        if (!uploaded) {
          staleReads++;
          await staleRead;
          return route.fulfill({ json: { resumes: [], total_count: 0, totalCount: 0 }, headers: { 'x-qa-snapshot': 'before-upload' } });
        }
        return route.fulfill({ json: { resumes: [profileResume('qa-upload', 'qa-upload.pdf', true)], total_count: 1, totalCount: 1 } });
      case '/api/v1/jobs/recent-applications':
      case '/api/v1/tailored-resumes':
        return route.fulfill({ json: [] });
      default:
        return route.fulfill({ json: {} });
    }
  });

  await page.goto('/dashboard/profile');
  await expect.poll(() => staleReads).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Edit job preferences' }).click();
  const roles = page.getByRole('textbox', { name: 'Roles (comma separated)' });
  await roles.fill('Draft role');
  await page.locator('#resume-upload').setInputFiles(path.resolve('tests/fixtures/sample-resume.pdf'));
  await expect(page.getByText('qa-upload.pdf', { exact: true })).toBeVisible();
  await expect.soft(roles).toHaveValue('Draft role');
  const olderResponse = page.waitForResponse(response => response.headers()['x-qa-snapshot'] === 'before-upload');
  finishStaleRead();
  await olderResponse;
  await expect(page.getByText('qa-upload.pdf', { exact: true })).toBeVisible();
});

for (const initialAnalytics of ['disabled', 'missing', null] as const) {
  const hasSettings = initialAnalytics !== 'missing';
  test(`privacy analytics survives reload with ${initialAnalytics === null ? 'legacy' : hasSettings ? 'existing' : 'missing'} settings`, async ({ context, page }) => {
    await seedResumeSession(context);
    const settingsPath = '/api/v1/user-profiles/resume-test-user/settings';
    let settings: { data_retention_days: number; analytics_enabled: string | null } | undefined = hasSettings
      ? { data_retention_days: 180, analytics_enabled: initialAnalytics }
      : undefined;
    const nextAnalytics = initialAnalytics === 'disabled' ? 'enabled' : 'disabled';
    let failOnce = initialAnalytics === 'disabled';
    await context.route(API + '/api/v1/**', async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (path === '/api/v1/credits/balance') return route.fulfill({ json: { balance: 90 } });
      if (path === '/api/v1/jobs/stats' || path === settingsPath.replace('/settings', '')) return route.fulfill({ json: {} });
      if (path === '/api/v1/jobs/recent-applications') return route.fulfill({ json: [] });
      if (path !== settingsPath && path !== settingsPath + '/privacy') {
        return route.fulfill({ status: 404, json: { detail: 'Unmocked path' } });
      }
      if (request.method() === 'GET' || (request.method() === 'PUT' && !settings)) {
        return settings
          ? route.fulfill({ json: { user_id: 'resume-test-user', ...settings } })
          : route.fulfill({ status: 404, json: { detail: 'Settings not found' } });
      }
      expect(request.method()).toBe(hasSettings ? 'PUT' : 'POST');
      expect(request.headers().authorization).toBe('Bearer synthetic-resume-test-token');
      expect(request.postDataJSON()).toEqual({ analytics_enabled: nextAnalytics });
      if (failOnce) {
        failOnce = false;
        return route.fulfill({ status: 503, json: { detail: 'Temporarily unavailable' } });
      }
      settings = { data_retention_days: hasSettings ? 180 : 365, analytics_enabled: nextAnalytics };
      return route.fulfill({ json: { user_id: 'resume-test-user', ...settings } });
    });

    await page.goto('/dashboard/settings');
    const toggle = page.getByRole('switch', { name: 'Analytics' });
    const save = page.getByRole('button', { name: 'Save Privacy Settings' });
    await expect(toggle).toBeEnabled();
    if (hasSettings) await expect(toggle).not.toBeChecked();
    else await expect(toggle).toBeChecked();
    if (initialAnalytics === null) {
      await expect(page.getByText('There is no recognized analytics preference.', { exact: false })).toBeVisible();
    } else {
      await toggle.click();
    }
    await save.click();
    if (initialAnalytics === 'disabled') {
      await expect(page.getByText('Could not save privacy settings. Try again.')).toBeVisible();
      await expect(toggle).toBeChecked();
      await save.click();
    }
    await expect(page.getByText('Privacy settings saved.')).toBeVisible();
    await page.reload();
    await expect(page.getByText(hasSettings ? '180 days' : '365 days')).toBeVisible();
    if (nextAnalytics === 'enabled') await expect(toggle).toBeChecked();
    else await expect(toggle).not.toBeChecked();
  });
}

test('claim defensibility keeps evidence and unknowns visible on desktop and mobile', async ({ page, context }) => {
  await seedResumeSession(context);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.route(`${API}/api/v1/credits/balance`, route => route.fulfill({ json: { balance: 90 } }));
  await page.route(`${API}/api/v1/resumes/upload`, route => route.fulfill({ status: 201, json: UPLOAD_RESPONSE }));
  await page.route(`${API}/api/v1/jd/analyze`, route => route.fulfill({ json: ANALYZE_RESPONSE }));
  await page.route(`${API}/api/v1/career/targets?**`, route => route.fulfill({ json: [{
    owner_id: 'resume-test-user', target_id: 'platform', status: 'active', role_family: 'Platform Engineer', seniority: 'Senior',
  }] }));
  const description = '🔎 Secondary text\n'.repeat(40) + 'Python\n' + 'More job details\n'.repeat(40);
  const start = Array.from(description.slice(0, description.indexOf('Python'))).length;
  const requirement = { requirement_id: 'must_have-1', revision: 'a'.repeat(64), source_start: start, source_end: start + 6 };
  const proof = { evidence_id: 'synthetic-evidence', revision: 2 };
  let revoked = false;
  await page.route(`${API}/api/v1/career/targets/platform/defensibility/jd-1`, route => {
    expect(route.request().headers().authorization).toBe('Bearer synthetic-resume-test-token');
    return route.fulfill({ json: {
      schema_version: 1, owner_id: 'resume-test-user', target_id: 'platform', jd_evaluation_id: 'jd-1',
      jd_text_sha256: createHash('sha256').update(description).digest('hex'), resume_comparable: false,
      guidance: revoked ? 'review_required_gaps' : 'prepare_with_evidence',
      requirements: [{ requirement, priority: 'must_have', kind: 'technical', state: revoked ? 'unresolved' : 'supported',
        claim: revoked ? null : {
          evidence: proof, text: 'Built a synthetic deployment checker', ownership: 'team',
          support: 'candidate_statement', scope: null, qualifiers: [],
          measurement: { estimated: true, method: 'Synthetic timing', scope: 'One service' },
        },
        unknowns: revoked ? ['evidence'] : [],
        questions: ['What did you personally deliver?'],
      }],
    } });
  });
  await page.goto('/dashboard/resume/tailor');
  // A file set before the page is interactive is dropped, so retry until the picker has it.
  await expect(async () => {
    await page.locator('input[type=file]').setInputFiles(path.resolve('tests/fixtures/sample-resume.pdf'));
    await expect(page.getByRole('button', { name: 'Upload' })).toBeVisible({ timeout: 2_000 });
  }).toPass();
  await page.getByRole('button', { name: 'Upload' }).click();
  const jd = page.locator('#jd');
  await jd.fill(description);
  await page.getByRole('button', { name: /Analyze \(2 credits\)/ }).click();

  const panel = page.locator('details').filter({ has: page.getByText('Review claim defensibility', { exact: true }) });
  await panel.locator('summary').first().press('Enter');
  await panel.getByRole('combobox', { name: 'Career target' }).selectOption('platform');
  await expect(panel.getByText('Built a synthetic deployment checker')).toBeVisible();
  await expect(panel.getByText('Estimated · Synthetic timing · One service')).toBeVisible();
  await expect(panel.getByText('Résumé comparison unavailable for this analysis.')).toBeVisible();
  await panel.getByRole('button', { name: 'Show requirement text' }).click();
  await expect(panel.getByText('Python', { exact: true })).toBeVisible();
  await jd.fill(description + ' Updated after analysis.');
  await expect(panel.getByText('Python', { exact: true })).toHaveCount(0);
  await panel.getByRole('button', { name: 'Show requirement text' }).click();
  await expect(panel.getByText('Use the original analyzed job description to preview this requirement.')).toBeVisible();
  await expect(panel.getByText('Python', { exact: true })).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  const evidenceLink = panel.getByRole('link', { name: /Evidence revision 2/ });
  await expect(evidenceLink).toHaveAttribute('href', '/dashboard/evidence?evidence=synthetic-evidence&revision=2');
  await expect(evidenceLink).toHaveAttribute('target', '_blank');
  await context.route(`${API}/api/v1/career/evidence**`, route => route.fulfill({ json: [] }));
  const [evidenceTab] = await Promise.all([page.waitForEvent('popup'), evidenceLink.click()]);
  await expect(evidenceTab).toHaveURL(/\/dashboard\/evidence\?evidence=synthetic-evidence&revision=2$/);
  await expect(panel.getByText('Built a synthetic deployment checker')).toBeVisible();
  await evidenceTab.close();
  await panel.getByText('Questions to prepare for', { exact: true }).press('Enter');
  await expect(panel.getByText('What did you personally deliver?')).toBeVisible();
  expect(await panel.evaluate(node => node.scrollWidth - node.clientWidth)).toBe(0);
  revoked = true;
  await panel.getByRole('button', { name: 'Refresh evidence' }).click();
  await expect(panel.getByText('Eligible evidence unavailable')).toBeVisible();
  await expect(panel.getByRole('link', { name: /Evidence revision 2/ })).toHaveCount(0);
});

test('Career Coach pilot Settings requires consent and separates deletion from revocation', async ({ context, page }) => {
  await seedResumeSession(context);
  await page.setViewportSize({ width: 390, height: 844 });
  const consentedAt = '2026-12-02T05:00:00Z';
  let state: components['schemas']['PilotState'] = {
    notice: 'Share one optional feedback category for this pilot.',
    notice_version: 'career-feedback-v1',
    consented_at: null,
    reason: null,
    revision: null,
  };
  const changes: string[] = [];
  await page.route(API + '/api/v1/**', route => route.fulfill({
    json: new URL(route.request().url()).pathname === '/api/v1/jobs/recent-applications' ? [] : {},
  }));
  await page.route(API + '/api/v1/career/pilot', route => {
    const request = route.request();
    expect(request.headers().authorization).toBe('Bearer synthetic-resume-test-token');
    if (request.method() === 'GET') return route.fulfill({ json: state });
    expect(request.method()).toBe('PATCH');
    const { action, ...payload } = request.postDataJSON();
    expect(payload.revision).toBe(state.revision);
    changes.push(action);
    switch (action) {
      case 'opt_in':
        expect(payload).toEqual({ revision: null, accepted: true, notice_version: 'career-feedback-v1' });
        state = { ...state, consented_at: consentedAt };
        break;
      case 'save_feedback':
        expect(payload).toEqual({ revision: state.revision, reason: 'too_vague' });
        state = { ...state, reason: 'too_vague' };
        break;
      case 'delete_feedback':
        expect(payload).toEqual({ revision: state.revision });
        state = { ...state, reason: null };
        break;
      case 'revoke':
        expect(payload).toEqual({ revision: state.revision });
        state = { ...state, consented_at: null, reason: null };
        break;
      default:
        throw new Error('Unexpected pilot action');
    }
    state.revision = crypto.randomUUID();
    return route.fulfill({ json: state });
  });

  await page.goto('/dashboard/settings');
  const pilot = page.getByRole('region', { name: 'Career Coach pilot' });
  const optIn = pilot.getByRole('button', { name: 'Opt in' });
  const agreement = pilot.getByRole('checkbox', { name: 'I agree to participate in the Career Coach pilot' });
  const category = pilot.getByRole('combobox', { name: 'Feedback category' });
  await expect(pilot.getByText(state.notice)).toBeVisible();
  await expect(optIn).toBeDisabled();
  await expect(category).toHaveCount(0);
  await agreement.focus();
  await agreement.press('Space');
  await optIn.click();
  await expect(pilot.getByRole('status')).toHaveText('Pilot consent saved.');
  await category.selectOption('too_vague');
  await pilot.getByRole('button', { name: 'Save feedback' }).click();
  await expect(pilot.getByRole('status')).toHaveText('Pilot feedback saved.');
  await page.reload();
  await expect(category).toHaveValue('too_vague');
  expect(await pilot.evaluate(element => element.getBoundingClientRect().right)).toBeLessThanOrEqual(390);

  const remove = pilot.getByRole('button', { name: 'Delete feedback' });
  await remove.click();
  const deletion = page.getByRole('alertdialog', { name: 'Delete feedback?' });
  await expect(deletion.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await deletion.getByRole('button', { name: 'Cancel' }).click();
  expect(changes).toHaveLength(2);
  await remove.click();
  await deletion.getByRole('button', { name: 'Delete feedback' }).click();
  await expect(pilot.getByRole('status')).toHaveText('Feedback deleted. You are still opted in.');
  await page.reload();
  await expect(category).toHaveValue('');
  await category.selectOption('too_vague');
  await pilot.getByRole('button', { name: 'Save feedback' }).click();
  await expect(pilot.getByRole('status')).toHaveText('Pilot feedback saved.');

  await pilot.getByRole('button', { name: 'Revoke consent' }).click();
  await page.getByRole('alertdialog', { name: 'Revoke consent?' }).getByRole('button', { name: 'Revoke consent' }).click();
  await expect(pilot.getByRole('status')).toHaveText('Consent revoked and feedback cleared.');
  await page.reload();
  await expect(optIn).toBeDisabled();
  await expect(agreement).not.toBeChecked();
  await expect(category).toHaveCount(0);
  expect(changes).toEqual(['opt_in', 'save_feedback', 'delete_feedback', 'save_feedback', 'revoke']);
});

test('Career Coach pilot Settings reloads current state after a conflict without resubmitting', async ({ context, page }) => {
  await seedResumeSession(context);
  const version = 'career-feedback-v1';
  let revision: string | null = null;
  let failedRead = false;
  let patchCount = 0;
  await page.route(API + '/api/v1/**', route => route.fulfill({
    json: new URL(route.request().url()).pathname === '/api/v1/jobs/recent-applications' ? [] : {},
  }));
  await page.route(API + '/api/v1/career/pilot', route => {
    if (route.request().method() === 'PATCH') {
      patchCount++;
      revision = crypto.randomUUID();
      return route.fulfill({ status: 409, json: { detail: 'Unsafe diagnostic sentinel' } });
    }
    if (failedRead) return route.fulfill({ status: 503, json: {} });
    return route.fulfill({ json: { notice_version: version, notice: 'Pilot notice ' + version,
      consented_at: null, reason: null, revision } });
  });

  await page.goto('/dashboard/settings');
  const pilot = page.getByRole('region', { name: 'Career Coach pilot' });
  const agreement = pilot.getByRole('checkbox', { name: 'I agree to participate in the Career Coach pilot' });
  await agreement.check();
  failedRead = true;
  await pilot.getByRole('button', { name: 'Opt in' }).click();
  await expect(pilot.getByRole('alert')).toHaveText('Pilot settings changed. Reload them before trying again.');
  await expect(pilot.getByText('Unsafe diagnostic sentinel')).toHaveCount(0);
  const reload = pilot.getByRole('button', { name: 'Reload pilot settings' });
  await reload.click();
  await expect(pilot.getByRole('alert')).toHaveText('Could not load pilot settings.');
  failedRead = false;
  await reload.click();
  await expect(pilot.getByRole('button', { name: 'Clear previous pilot data' })).toBeEnabled();
  await expect(agreement).not.toBeChecked();
  await expect(pilot.getByRole('button', { name: 'Opt in' })).toBeDisabled();
  expect(patchCount).toBe(1);
});

test('Career Coach pilot Settings can clear prior consent without accepting a new notice', async ({ context, page }) => {
  await seedResumeSession(context);
  const revision = crypto.randomUUID();
  let noticeVersion = 'career-feedback-v1';
  let priorData = true;
  const attempts: unknown[] = [];
  await page.route(API + '/api/v1/**', route => route.fulfill({
    json: new URL(route.request().url()).pathname === '/api/v1/jobs/recent-applications' ? [] : {},
  }));
  await page.route(API + '/api/v1/career/pilot', route => {
    const request = route.request();
    if (request.method() === 'PATCH') {
      const change = request.postDataJSON();
      attempts.push(change);
      if (change.action === 'opt_in') {
        noticeVersion = 'career-feedback-v2';
        return route.fulfill({ status: 422, json: {} });
      }
      expect(change).toEqual({ action: 'revoke', revision });
      priorData = false;
    }
    return route.fulfill({ json: { notice_version: noticeVersion, notice: 'Pilot notice ' + noticeVersion,
      consented_at: null, reason: null, revision: priorData ? revision : crypto.randomUUID() } });
  });

  await page.goto('/dashboard/settings');
  const pilot = page.getByRole('region', { name: 'Career Coach pilot' });
  const agreement = pilot.getByRole('checkbox', { name: 'I agree to participate in the Career Coach pilot' });
  await agreement.check();
  await pilot.getByRole('button', { name: 'Opt in' }).click();
  await expect(pilot.getByRole('alert')).toHaveText('Could not confirm the pilot change. Reload settings before trying again.');
  await pilot.getByRole('button', { name: 'Reload pilot settings' }).click();
  await expect(pilot.getByText('Pilot notice career-feedback-v2')).toBeVisible();
  await expect(agreement).not.toBeChecked();
  const clearLabel = 'Clear previous pilot data';
  const clear = pilot.getByRole('button', { name: clearLabel });
  await expect(clear).toBeEnabled();
  await clear.click();
  await page.getByRole('alertdialog', { name: clearLabel + '?' }).getByRole('button', { name: clearLabel }).click();
  await expect(pilot.getByRole('status')).toHaveText('Previous pilot consent and feedback cleared.');
  await expect(agreement).not.toBeChecked();
  expect(priorData).toBe(false);
  expect(attempts).toEqual([
    { action: 'opt_in', accepted: true, notice_version: 'career-feedback-v1', revision },
    { action: 'revoke', revision },
  ]);
});
