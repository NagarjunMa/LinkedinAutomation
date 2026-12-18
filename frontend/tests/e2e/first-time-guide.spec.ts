import { test, expect } from '@playwright/test';
import { seedResumeSession } from './resume-session';

test.describe('first-time guide', () => {
  test.beforeEach(async ({ context, page }) => {
    await seedResumeSession(context);
    await page.route('**/api/v1/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
    // The Library expects a list.
    await page.route('**/api/v1/tailored-resumes', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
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

  test('Credits and Library explain themselves', async ({ page }) => {
    await page.goto('/dashboard/credits');
    await expect(page.getByRole('button', { name: 'What uses credits' })).toBeVisible();
    await expect(page.getByText('2 credits per analysis. Repeating the same resume and job description is not charged again.')).toBeVisible();
    await expect(page.getByText('If a paid step fails, the credits for it are returned.')).toBeVisible();

    await page.goto('/dashboard/library');
    await expect(page.getByRole('button', { name: 'How the Library works' })).toBeVisible();
    await expect(page.getByText(/Each download costs 1 credit/)).toBeVisible();
  });
});
