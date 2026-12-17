import { test, expect } from '@playwright/test';
import { seedResumeSession } from './resume-session';

test.describe('first-time guide', () => {
  test.beforeEach(async ({ context, page }) => {
    await seedResumeSession(context);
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
    await expect(page.getByRole('heading', { name: 'Welcome back' }).or(page.getByRole('heading', { name: 'Career Evidence' }))).toBeVisible();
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
