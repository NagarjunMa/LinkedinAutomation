import { expect, test, type Page } from '@playwright/test';
import { seedResumeSession } from './resume-session';

const enabled = process.env.NEXT_PUBLIC_PRISM_PRO_CAREER_WORKSPACE === 'true';

async function openNavigation(page: Page, isMobile: boolean) {
  if (isMobile) await page.getByRole('button', { name: 'Open navigation' }).click();
  return page.getByRole('navigation', { name: 'Workspace' });
}

async function expectNoHorizontalOverflow(page: Page) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(innerWidth);
}

test.beforeEach(async ({ page, context }) => {
  await seedResumeSession(context);
  await page.route('**/api/v1/**', route => {
    const path = new URL(route.request().url()).pathname;
    return route.fulfill({ json: path === '/api/v1/credits/balance' ? { balance: 90 } : [] });
  });
});

test('Career workspace keeps every tool reachable and closes the mobile drawer', async ({ page, isMobile }) => {
  test.skip(!enabled, 'Runs with the Career workspace enabled');
  test.setTimeout(90_000);
  await page.goto('/dashboard');
  await expect(page.getByRole('link', { name: 'Set your target on Profile' })).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await page.getByRole('link', { name: 'Open Career Coach' }).click();
  await expect(page).toHaveURL(/\/dashboard\/career$/);
  const navigation = await openNavigation(page, isMobile);
  await expect(navigation.getByRole('group', { name: 'Career Evidence' }).getByRole('link')).toHaveText([
    'Career Coach', 'Evidence Notebook', 'Target Views',
  ]);
  await navigation.getByRole('link', { name: 'Evidence Notebook', exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard\/evidence$/);
  await expect(page.getByRole('dialog', { name: 'Workspace navigation' })).toHaveCount(0);

  const links = [
    ['Target Views', '/dashboard/targets'],
    ['Career Coach', '/dashboard/career'],
    ['Resume', '/dashboard/resume'],
    ['Tailor', '/dashboard/resume/tailor'],
    ['LinkedIn Review', '/dashboard/linkedin-review'],
    ['Library', '/dashboard/library'],
    ['Profile', '/dashboard/profile'],
    ['Settings', '/dashboard/settings'],
    ['Credits', '/dashboard/credits'],
  ];
  for (const [name, path] of links) {
    const nav = await openNavigation(page, isMobile);
    await nav.getByRole('link', { name, exact: true }).click();
    await expect(page, `Navigate to ${path}`).toHaveURL(url => url.pathname === path, { timeout: 15_000 });
    await expect(page.getByRole('dialog', { name: 'Workspace navigation' })).toHaveCount(0);
    if (!isMobile) await expect(nav.getByRole('link', { name, exact: true })).toHaveAttribute('aria-current', 'page');
  }
  // Job search is not part of PrismPro. The read-only Applications history is not linked until
  // there is a way to record an application, but its page still opens by address.
  const nav = await openNavigation(page, isMobile);
  await expect(nav.getByRole('link', { name: 'Jobs', exact: true })).toHaveCount(0);
  await expect(nav.getByText('Job search', { exact: true })).toHaveCount(0);
  await expect(nav.getByRole('link', { name: 'Applications', exact: true })).toHaveCount(0);
  await page.goto('/dashboard/applications');
  await expect(page.getByRole('heading', { name: 'Applications', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /extract job url/i })).toHaveCount(0);
});

test('Dashboard shows counts from the selected target and Target Views shows the underlying gaps', async ({ page }) => {
  test.skip(!enabled, 'Runs with the Career workspace enabled');
  await page.route('**/api/v1/career/targets?**', route => route.fulfill({ json: [
    { target_id: 'platform', role_family: 'Platform Engineer', seniority: 'senior', owner_id: 'resume-test-user', status: 'active' },
    { target_id: 'data', role_family: 'Data Engineer', seniority: 'mid', owner_id: 'resume-test-user', status: 'active' },
  ] }));
  await page.route('**/api/v1/career/targets/*/coverage', route => {
    const target = new URL(route.request().url()).pathname.split('/').at(-2);
    const focus = target === 'platform'
      ? [{ label: 'Deployments', state: 'supported' }, { label: 'Observability', state: 'evidence_gap' }]
      : [{ label: 'SQL', state: 'knowledge_gap' }];
    return route.fulfill({ json: { target_id: target, focus } });
  });
  await page.goto('/dashboard');
  await expect(page.getByText('1 of 2 focus areas supported')).toBeVisible();
  await page.getByRole('combobox', { name: 'Career target', exact: true }).selectOption('data');
  await expect(page.getByText('0 of 1 focus area supported')).toBeVisible();
  await expect(page.getByText('1 of 2 focus areas supported')).toHaveCount(0);
  await page.getByRole('link', { name: 'View target coverage' }).click();
  await expect(page).toHaveURL(/\/dashboard\/targets\?target=data$/);
  await expect(page.getByRole('heading', { name: 'Target Views' })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Career target', exact: true })).toHaveValue('data');
  await expect(page.getByText('SQL', { exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Evidence coverage' }).getByText('Knowledge gap', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'How to read coverage' })).toBeVisible();
  await expect(page.getByText('Your evidence shows study or training only, not use at work.')).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

test('Coverage reports a failed read and can retry without displaying the wrong target', async ({ page }) => {
  test.skip(!enabled, 'Runs with the Career workspace enabled');
  await page.route('**/api/v1/career/targets?**', route => route.fulfill({ json: [
    { target_id: 'platform', role_family: 'Platform Engineer', seniority: 'senior', owner_id: 'resume-test-user', status: 'active' },
  ] }));
  let available = false;
  await page.route('**/api/v1/career/targets/platform/coverage', route => route.fulfill({ json: available
    ? { target_id: 'platform', focus: [] }
    : { target_id: 'wrong-target', focus: [{ label: 'Wrong target', state: 'supported' }] },
  }));
  await page.goto('/dashboard/targets');
  await expect(page.getByRole('alert').filter({ hasText: 'Evidence coverage could not be loaded.' })).toBeVisible();
  await expect(page.getByRole('progressbar')).toHaveCount(0);
  await expect(page.getByText('Wrong target', { exact: true })).toHaveCount(0);
  available = true;
  await page.getByRole('button', { name: 'Retry coverage' }).click();
  await expect(page.getByText('This target has no focus areas to compare yet.')).toBeVisible();
});

test('Retrying a later page preserves the selected target and its coverage', async ({ page }) => {
  test.skip(!enabled, 'Runs with the Career workspace enabled');
  const target = {
    target_id: 'platform', role_family: 'Platform Engineer', seniority: 'senior', owner_id: 'resume-test-user', status: 'active',
  };
  let laterPageAvailable = false;
  await page.route('**/api/v1/career/targets?**', route => {
    const offset = new URL(route.request().url()).searchParams.get('offset');
    if (offset === '0') return route.fulfill({ json: Array.from({ length: 50 }, (_, i) => ({
      ...target, target_id: `target-${i}`,
    })) });
    return laterPageAvailable ? route.fulfill({ json: [target] }) : route.fulfill({ status: 503, json: {} });
  });
  await page.route('**/api/v1/career/targets/target-0/coverage', route => route.fulfill({ json: {
    target_id: 'target-0', focus: [{ label: 'Deployments', state: 'supported' }],
  } }));
  await page.goto('/dashboard/targets');
  await expect(page.getByText('1 of 1 focus area supported')).toBeVisible();
  await page.getByRole('button', { name: 'Load more targets' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'More targets could not be loaded.' })).toBeVisible();
  const selector = page.getByRole('combobox', { name: 'Career target', exact: true });
  await expect(selector).toHaveValue('target-0');
  await expect(page.getByText('1 of 1 focus area supported')).toBeVisible();
  laterPageAvailable = true;
  await page.getByRole('button', { name: 'Retry loading more targets' }).click();
  await expect(selector.locator('option[value="platform"]')).toHaveCount(1);
  await expect(selector).toHaveValue('target-0');
});

test('Turning off the workspace restores the legacy dashboard without loading coverage', async ({ page, isMobile }) => {
  test.skip(enabled, 'Runs with the Career workspace disabled');
  const coverageRequests: string[] = [];
  page.on('request', request => {
    if (new URL(request.url()).pathname.startsWith('/api/v1/career/targets')) coverageRequests.push(request.url());
  });
  await page.goto('/dashboard');
  await expect(page.getByRole('heading', { name: /^Welcome back/ })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open Career Coach' })).toHaveCount(0);
  const navigation = await openNavigation(page, isMobile);
  await expect(navigation.getByRole('link', { name: 'Target Views' })).toHaveCount(0);
  for (const [name, href] of [
    ['Tailor', '/dashboard/resume/tailor'], ['Library', '/dashboard/library'],
    ['Credits', '/dashboard/credits'], ['Settings', '/dashboard/settings'],
  ]) {
    await expect(navigation.getByRole('link', { name, exact: true })).toHaveAttribute('href', href);
  }
  await expect(navigation.getByRole('link', { name: 'Applications', exact: true })).toHaveCount(0);
  await navigation.getByRole('link', { name: 'Resume', exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard\/resume$/);
  // Job search is not part of PrismPro: no navigation entry and no route.
  const jobsNavigation = await openNavigation(page, isMobile);
  await expect(jobsNavigation.getByRole('link', { name: 'Jobs', exact: true })).toHaveCount(0);
  await expect(jobsNavigation.getByText('Job search', { exact: true })).toHaveCount(0);
  if (isMobile) await page.keyboard.press('Escape');
  const jobsRoute = await page.goto('/dashboard/jobs');
  expect(jobsRoute?.status()).toBe(404);
  await page.goto('/dashboard/targets?target=data');
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole('heading', { name: /^Welcome back/ })).toBeVisible();
  expect(coverageRequests).toEqual([]);
});
