import { test, expect } from '@playwright/test';

test.describe('Landing Page UI/UX Tests', () => {
  test('should load landing page successfully', async ({ page }) => {
    await page.goto('/', { waitUntil: 'networkidle' });

    // Check for page title
    await expect(page).toHaveTitle(/PrismPro/);

    // Check for main content visibility
    await expect(page.locator('body')).toBeVisible();
    await expect(page.getByRole('heading', { name: /make the work behind your resume visible/i })).toBeVisible();
    await expect(page.getByRole('form', { name: /join the prismpro preview from the hero/i })).toBeVisible();
    await expect(page.getByRole('link', { name: /sign in/i })).toHaveCount(0);
  });

  test('submits the secure waitlist without creating an account', async ({ page }) => {
    let submittedPayload: Record<string, unknown> | null = null;
    const analyticsPayloads: Record<string, unknown>[] = [];
    await page.route('**/api/v1/public-preview/events', async (route) => {
      analyticsPayloads.push(route.request().postDataJSON());
      await route.fulfill({ status: 204, body: '' });
    });
    await page.route('**/api/v1/waitlist', async (route) => {
      submittedPayload = route.request().postDataJSON();
      await route.fulfill({
        status: 202,
        contentType: 'application/json',
        body: JSON.stringify({
          message: "You're on the list. We'll be in touch when there is a useful next step.",
        }),
      });
    });
    await page.goto('/', { waitUntil: 'networkidle' });

    const form = page.getByRole('form', { name: /from the hero/i });
    await form.getByLabel(/^email/i).fill('candidate@example.com');
    await form.getByRole('checkbox').check();
    await form.getByRole('button', { name: /join the preview/i }).click();

    await expect(page.getByRole('status')).toContainText("You're on the list");
    expect(submittedPayload).toMatchObject({
      email: 'candidate@example.com',
      consent: true,
    });
    await expect.poll(() => analyticsPayloads.map((event) => event.event_name)).toEqual(
      expect.arrayContaining(['form_start', 'hero_cta', 'form_success']),
    );
    expect(JSON.stringify(analyticsPayloads)).not.toContain('candidate@example.com');
  });

  test('requires waitlist consent before sending a request', async ({ page }) => {
    let requestCount = 0;
    await page.route('**/api/v1/waitlist', async (route) => {
      requestCount += 1;
      await route.abort();
    });
    await page.goto('/', { waitUntil: 'networkidle' });

    const form = page.getByRole('form', { name: /from the hero/i });
    await form.getByLabel(/^email/i).fill('candidate@example.com');
    await form.getByRole('button', { name: /join the preview/i }).click();

    await expect(form.getByRole('alert')).toContainText(/please confirm/i);
    expect(requestCount).toBe(0);
  });

  test('should have responsive design on mobile', async ({ page }) => {
    // Set mobile viewport
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto('/', { waitUntil: 'networkidle' });

    // Check if page is still functional on mobile
    await expect(page.locator('body')).toBeVisible();
    await expect(page.getByRole('form', { name: /from the hero/i })).toBeVisible();
  });

  test('supports keyboard theme control and reduced-motion preferences', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('prism-theme', 'dark'));
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/', { waitUntil: 'networkidle' });

    await expect(page.locator('html')).toHaveClass(/dark/);
    const themeToggle = page.getByRole('button', { name: /toggle theme/i });
    await themeToggle.focus();
    await expect(themeToggle).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('html')).toHaveClass(/light/);

    const audienceMarquee = page
      .locator('[aria-label="People PrismPro is built for"]')
      .locator('[class*="animate-"]');
    await expect(audienceMarquee).toHaveCSS('animation-name', 'none');
  });

  test('honors the system dark-theme preference', async ({ page, browserName }) => {
    test.skip(
      browserName === 'firefox',
      'Playwright Firefox on macOS does not preserve colorScheme emulation across navigation.',
    );
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('/', { waitUntil: 'networkidle' });

    await expect(page.locator('html')).toHaveClass(/dark/);
  });

  test('follows the system light-theme preference when nothing is stored', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/', { waitUntil: 'networkidle' });

    await expect(page.locator('html')).toHaveClass(/light/);
    await expect(page.locator('html')).not.toHaveClass(/dark/);
  });

  test('should keep login and dashboard access closed during public preview', async ({ page }) => {
    await page.goto('/login', { waitUntil: 'networkidle' });
    await expect(page).toHaveURL('/');

    await page.goto('/dashboard', { waitUntil: 'networkidle' });
    await expect(page).toHaveURL('/');
    await expect(page.getByText(/public access closed/i)).toBeVisible();

    await page.goto('/dashboard/evidence');
    await expect(page).toHaveURL('/');
    await expect(page.getByRole('heading', { level: 1, name: 'Evidence Notebook', exact: true })).toHaveCount(0);
  });

  test('should have proper meta tags for SEO', async ({ page }) => {
    await page.goto('/', { waitUntil: 'networkidle' });

    // Check for viewport meta tag
    const viewport = await page.locator('meta[name="viewport"]').getAttribute('content');
    expect(viewport).toBeTruthy();
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
      'content',
      /opengraph-image/,
    );
    await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute(
      'content',
      'summary_large_image',
    );
    const structuredData = page.locator(
      'script#prismpro-structured-data[type="application/ld+json"]',
    );
    await expect(structuredData).toHaveCount(1);
    const { '@graph': graph } = JSON.parse((await structuredData.textContent()) ?? '{}');
    expect(graph).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ '@type': 'SoftwareApplication', name: 'PrismPro' }),
        expect.objectContaining({ '@type': 'FAQPage' }),
      ]),
    );
  });
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('hero and reveal sections are visible', async ({ page }) => {
    await page.goto('/');
    const h1 = page.getByRole('heading', { level: 1 });
    await expect(h1).toBeVisible();
    await expect(h1).toHaveCSS('opacity', '1');
    await expect(page.locator('#faq [data-reveal]').first()).toHaveCSS('opacity', '1');
  });
});

test.describe('landing accessibility and layout', () => {
  test('primary actions show a visible focus outline', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/', { waitUntil: 'networkidle' });
    const form = page.getByRole('form', { name: /from the hero/i });
    for (const target of [form.getByLabel(/^email/i), form.getByRole('button', { name: /join the preview/i })]) {
      await target.focus();
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Tab');
      const outline = await target.evaluate((el) => {
        const cs = getComputedStyle(el);
        return { width: parseFloat(cs.outlineWidth), style: cs.outlineStyle };
      });
      expect(outline.style).not.toBe('none');
      expect(outline.width).toBeGreaterThanOrEqual(2);
    }
  });

  test('keeps a focused element clear of the fixed navbar at 375px', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/', { waitUntil: 'networkidle' });
    const barBottom = await page.getByRole('banner').locator(':scope > div').evaluate((el) => el.getBoundingClientRect().bottom);
    const summary = page.locator('#faq summary').nth(3);
    await summary.scrollIntoViewIfNeeded();
    await summary.focus();
    await page.waitForTimeout(300);
    const top = await summary.evaluate((el) => el.getBoundingClientRect().top);
    expect(top).toBeGreaterThanOrEqual(barBottom);
  });

  test('hero form is on screen before any scrolling on a phone', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/', { waitUntil: 'networkidle' });
    await expect(page.getByRole('form', { name: /from the hero/i }).getByLabel(/^email/i)).toBeInViewport();
  });

  for (const width of [320, 375, 768, 1024, 1440]) {
    test(`hero heading and email field fit at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/', { waitUntil: 'networkidle' });
      const h1 = page.getByRole('heading', { level: 1 });
      const overflow = await h1.evaluate((el) => el.scrollWidth - el.clientWidth);
      expect(overflow).toBeLessThanOrEqual(1);
      const box = await h1.boundingBox();
      expect(box!.x + box!.width).toBeLessThanOrEqual(width);
      const emailBox = await page.getByRole('form', { name: /from the hero/i }).getByLabel(/^email/i).boundingBox();
      expect(emailBox!.width).toBeGreaterThanOrEqual(width >= 1024 && width < 1280 ? 200 : 180);
    });
  }

  for (const width of [320, 1440]) {
    test(`bento cards contain their content at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/', { waitUntil: 'networkidle' });
      await page.locator('#experience figure').scrollIntoViewIfNeeded();
      await page.waitForTimeout(1200);
      const clipped = await page.locator('#experience figure h3').evaluateAll((titles) =>
        titles.filter((h) => {
          const card = h.closest('[class*="border-b"]') as HTMLElement;
          return card.scrollHeight > card.clientHeight + 1;
        }).length,
      );
      expect(clipped).toBe(0);
    });
  }

  test('screen readers get the audience list once, not twice', async ({ page }) => {
    await page.goto('/', { waitUntil: 'networkidle' });
    const hidden = await page
      .locator('[aria-label="People PrismPro is built for"] span[aria-hidden="true"]')
      .count();
    expect(hidden).toBe(4);
  });

  test('the not-do list does not use check marks', async ({ page }) => {
    await page.goto('/', { waitUntil: 'networkidle' });
    await expect(page.locator('#principles div:has(> span:text-is("PRISMPRO WON\'T")) li svg.lucide-check')).toHaveCount(0);
  });
});

const SITE_VIEWPORTS = [
  { name: 'phone', width: 375, height: 812 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'laptop', width: 1024, height: 768 },
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'wide', width: 1920, height: 1080 },
] as const;

test.describe('site navigation and footer', () => {
  for (const viewport of SITE_VIEWPORTS) {
    test(`stay usable at ${viewport.name} ${viewport.width}x${viewport.height}`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.goto('/', { waitUntil: 'networkidle' });

      const banner = page.getByRole('banner');
      const menuButton = banner.getByRole('button', { name: 'Open menu' });
      await expect(menuButton).toBeInViewport({ ratio: 1 });
      await expect(banner.getByRole('link', { name: 'PrismPro home' })).toBeInViewport({ ratio: 1 });

      const pageOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(pageOverflow).toBeLessThanOrEqual(0);

      const barBox = await banner.locator(':scope > div').boundingBox();
      const heroHeading = await page
        .getByRole('heading', { name: /make the work behind your resume visible/i })
        .boundingBox();
      expect(barBox).not.toBeNull();
      expect(heroHeading).not.toBeNull();
      expect(heroHeading!.y).toBeGreaterThanOrEqual(barBox!.y + barBox!.height);

      await testInfo.attach(`nav-closed-${viewport.width}`, {
        body: await page.screenshot(),
        contentType: 'image/png',
      });

      await menuButton.click();
      const menu = page.getByRole('dialog', { name: 'Site menu' });
      await expect(menu).toBeVisible();
      await expect(menu.getByRole('link', { name: 'FAQ' })).toBeVisible();
      await expect(menu.getByRole('link', { name: /join the preview/i })).toBeAttached();
      await testInfo.attach(`nav-open-${viewport.width}`, {
        body: await page.screenshot(),
        contentType: 'image/png',
      });

      await page.keyboard.press('Escape');
      await expect(menu).toHaveCount(0);
      await expect(menuButton).toBeFocused();

      const footer = page.getByRole('contentinfo');
      await footer.scrollIntoViewIfNeeded();
      await expect(footer.getByRole('link', { name: /join the preview/i })).toBeVisible();
      await expect(footer.getByRole('img', { name: 'PrismPro' })).toBeVisible();
      const footerOverflow = await footer.evaluate((el) => el.scrollWidth - el.clientWidth);
      expect(footerOverflow).toBeLessThanOrEqual(0);
      await testInfo.attach(`footer-${viewport.width}`, {
        body: await footer.screenshot(),
        contentType: 'image/png',
      });
    });
  }

  test('shows the static ticker from tablet width up and hides it on phones', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/', { waitUntil: 'networkidle' });
    await expect(page.getByRole('banner').locator('.site-nav-ticker')).toBeHidden();

    await page.setViewportSize({ width: 1440, height: 900 });
    const ticker = page.getByRole('banner').locator('.site-nav-ticker');
    await expect(ticker).toBeVisible();
    await expect(ticker).toContainText('Interviews before it writes');
  });

  test('keeps the section order, a mid-page call to action and the will/won\'t lists', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/', { waitUntil: 'networkidle' });

    const ids = await page.locator('main > section[id]').evaluateAll((nodes) => nodes.map((node) => node.id));
    expect(ids).toEqual(['hero', 'product-vision', 'experience', 'how-it-works', 'principles', 'research', 'faq', 'early-access']);

    const principles = page.locator('#principles');
    await expect(principles.getByText('PRISMPRO WILL', { exact: true })).toBeAttached();
    await expect(principles.getByText("PRISMPRO WON'T", { exact: true })).toBeAttached();

    await page.locator('#how-it-works').getByRole('link', { name: /join the preview/i }).click();
    await expect(page.locator('#early-access')).toBeInViewport();
  });

  test('menu section link closes the menu and brings the section into view', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/', { waitUntil: 'networkidle' });

    await page.getByRole('banner').getByRole('button', { name: 'Open menu' }).click();
    await page.getByRole('dialog', { name: 'Site menu' }).getByRole('link', { name: 'FAQ' }).click();

    await expect(page.getByRole('dialog', { name: 'Site menu' })).toHaveCount(0);
    await expect(page).toHaveURL(/#faq$/);
    await expect(page.locator('#faq')).toBeInViewport();
  });

  test('has no moving ticker track at all', async ({ page }) => {
    await page.goto('/', { waitUntil: 'networkidle' });
    await expect(page.getByRole('banner').locator('.site-nav-ticker__track')).toHaveCount(0);
  });

  for (const theme of ['light', 'dark'] as const) {
    test(`uses PrismPro theme colours in ${theme} mode`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto('/', { waitUntil: 'networkidle' });
      const html = page.locator('html');
      if (!(await html.getAttribute('class'))?.includes(theme)) {
        await page.getByRole('banner').getByRole('button', { name: 'Toggle theme' }).click();
      }
      await expect(html).toHaveClass(new RegExp(theme));

      const colours = await page.evaluate(() => {
        const parse = (value: string) =>
          [...value.matchAll(/rgba?\(([^)]+)\)/g)].map((m) => m[1].split(',').slice(0, 3).map((n) => Number(n.trim())));
        // Tailwind 4 reports translucent theme colours in oklab; a canvas converts any CSS colour to RGB.
        const toRgb = (css: string) => {
          const canvas = document.createElement('canvas');
          canvas.width = canvas.height = 1;
          const context = canvas.getContext('2d')!;
          context.fillStyle = css;
          context.fillRect(0, 0, 1, 1);
          return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)];
        };
        // Resolve the theme token exactly as the app does, via a throwaway element.
        const probe = document.createElement('div');
        probe.style.backgroundColor = 'hsl(var(--background))';
        document.body.appendChild(probe);
        const pageBackground = parse(getComputedStyle(probe).backgroundColor)[0];
        probe.remove();

        const bar = document.querySelector('header > div > div') as HTMLElement;
        const footer = document.querySelector('footer') as HTMLElement;
        const stops = parse(getComputedStyle(footer).backgroundImage);
        return {
          pageBackground,
          barFill: toRgb(getComputedStyle(bar).backgroundColor),
          footerText: parse(getComputedStyle(footer).color)[0],
          footerTop: stops[0],
          footerBottom: stops[stops.length - 1],
        };
      });

      const luminance = ([r, g, b]: number[]) => {
        const channel = (c: number) => {
          const s = c / 255;
          return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        };
        return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
      };
      const contrast = (a: number[], b: number[]) => {
        const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
        return (hi + 0.05) / (lo + 0.05);
      };

      colours.barFill.forEach((channel: number, index: number) => {
        expect(Math.abs(channel - colours.pageBackground[index])).toBeLessThanOrEqual(2);
      });
      expect(contrast(colours.footerText, colours.footerTop)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(colours.footerText, colours.footerBottom)).toBeGreaterThanOrEqual(4.5);

      await page.getByRole('contentinfo').scrollIntoViewIfNeeded();
      await testInfo.attach(`theme-${theme}-footer`, { body: await page.screenshot(), contentType: 'image/png' });
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.getByRole('banner').getByRole('button', { name: 'Open menu' }).click();
      await testInfo.attach(`theme-${theme}-menu`, { body: await page.screenshot(), contentType: 'image/png' });
    });
  }
});

test('menu side panel previews the hovered section and returns to the default message', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.getByRole('banner').getByRole('button', { name: 'Open menu' }).click();
  const menu = page.getByRole('dialog', { name: 'Site menu' });
  const panel = menu.getByRole('complementary', { name: 'Section preview' });

  await expect(panel).toContainText('Make the work behind your resume visible.');
  await menu.getByRole('link', { name: "Will and won't" }).hover();
  await expect(panel).toContainText("WILL AND WON'T");
  await expect(panel).toContainText('Useful AI needs a clear line it will not cross.');
  await menu.getByRole('link', { name: 'Research' }).hover();
  await expect(panel).toContainText('Built from real problems, not invented proof.');
  await panel.hover();
  await expect(panel).toContainText('Make the work behind your resume visible.');
  await expect(panel.getByRole('link', { name: /join the preview/i })).toBeVisible();
});

test('menu has no Docs link while /docs is closed in public preview', async ({ page }) => {
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.getByRole('banner').getByRole('button', { name: 'Open menu' }).click();
  await expect(page.getByRole('dialog', { name: 'Site menu' }).locator('a[href="/docs"]')).toHaveCount(0);
  await expect(page.getByRole('contentinfo').locator('a[href="/docs"]')).toHaveCount(0);
});

test('menu side panel never covers the secondary links', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.getByRole('banner').getByRole('button', { name: 'Open menu' }).click();
  const menu = page.getByRole('dialog', { name: 'Site menu' });
  for (const name of ['Early access', 'Privacy policy', 'Terms of service']) {
    const link = menu.getByRole('link', { name, exact: true });
    await link.scrollIntoViewIfNeeded();
    const reachable = await link.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const hit = document.elementFromPoint(box.right - 2, box.top + box.height / 2);
      return hit !== null && element.contains(hit);
    });
    expect(reachable, `${name} is not covered`).toBe(true);
  }
});

test.describe('SEO surface', () => {
  test('serves parseable JSON-LD on the homepage only', async ({ page, request }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    const raw = await page.locator('script#prismpro-structured-data').textContent();
    const graph = JSON.parse(raw ?? '{}')['@graph'] as { '@type': string }[];
    expect(graph.map((n) => n['@type'])).toEqual(['Organization', 'WebSite', 'SoftwareApplication', 'FAQPage']);

    await page.goto('/privacy-policy', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('script[type="application/ld+json"]')).toHaveCount(0);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/privacy-policy$/);

    const llms = await request.get('/llms.txt');
    expect(llms.status()).toBe(200);
    expect(llms.headers()['content-type']).toMatch(/^text\/plain/);
  });
});
