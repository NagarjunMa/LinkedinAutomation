# Landing Navbar and Footer Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the public landing navbar with a ruled, full-screen-menu navbar modeled on hushamsam.com, and replace the public footer with a footer modeled on lanternhq.com, both responsive from 375px to 1920px+, keeping PrismPro's own brand, copy and public-preview restrictions.

**Architecture:** A shared `site-chrome` folder owns the link data, the bar, the ticker, the menu overlay and the footer. `Navigation` (same export, same path) composes the bar with a Radix Dialog menu so focus trapping, Escape, scroll lock and focus return come from an existing, tested primitive. `SiteFooter` replaces the three hand-written public footers (home, privacy policy, docs). A CSS custom property, `--site-nav-offset`, replaces the hard-coded `88px`, `pt-36` and `pt-32` offsets so content never sits under the fixed bar.

**Tech Stack:** Next.js 16 (App Router), React 19, Tailwind CSS 4, `@radix-ui/react-dialog`, `framer-motion`, `lucide-react`, Geist Sans/Mono and the local Humane font (all already installed). Tests: Vitest + Testing Library (happy-dom), Playwright.

---

## Context the engineer needs

### Branch, tracking and approvals

- Branch: `feature/landing-navbar-footer-redesign` (already created from up-to-date `main`). There is no PrismPro Linear issue yet, so the branch omits the `pri-<n>` segment per `CLAUDE.md`. If the owner creates an issue, rename the branch before the first push.
- `CLAUDE.md` requires **owner approval before every commit and push**. Every "Commit" step below is gated: stop, show the diff summary, and commit only after approval.
- Linear (`linear_prismpro`) was not connected in the planning session. Record the final verification evidence in the Linear issue once one exists.
- The stale local branch `fix/landing-navbar-readability` is already squash-merged into `main` (`git cherry` shows it as equivalent). Leave it alone; the owner can delete it.

### Reference evidence (recorded 2026-12-10)

The reverse-engineering skill's REA MCP server and CLI were not installed, so both live sites were recorded with the frontend's own Playwright (Chromium) at 375×812, 768×1024, 1024×768, 1440×900 and 1920×1080. That run produced screenshots of the closed, scrolled and open states, frames at 80/250/500ms of the menu opening, videos at 375 and 1440, and computed-style dumps. The evidence lives outside the repo (third-party imagery is not committed) in the planning session's scratchpad: `capture/nav/` and `capture/foot/`. Task 1 copies the measurements into a tracked doc.

**Navbar: hushamsam.com (Webflow)**

| Aspect | Observed |
| --- | --- |
| Position | Fixed bar, never hides on scroll; translucent background with backdrop blur over content. |
| Width | 80% of viewport at ≥992px (1150px at 1440, 1534px at 1920), ≈84% at 768, full width minus 24px gutters at 375. |
| Top inset | 49px at ≥768, 17px at 375. |
| Columns ≥992px | Brand 25% · ticker 50% · menu 25% (288/575/288 at 1440). 1px rules between cells. |
| Columns 768px | Three roughly equal cells (≈216px each). |
| ≤479px | Two rows of 56px: [brand / menu] then a full-width ticker row. |
| Cell height | 56px. |
| Brand | Logo mark 24×30, name 12px/600 uppercase, role line 10px/400 at 64% opacity. Font: Geist. |
| Ticker | 12px/600 uppercase, repeated message, infinite horizontal marquee. |
| Menu cell | "MENU" 12px/600 on the left, hamburger icon on the right; the icon becomes ✕ when open. |
| Open state | Bar stays. Below it: a ruled list (dashed 1px rows) of five links at 24px/700 uppercase taking 75% of the width at ≥992px, a row of small legal links and a row of social links at 12px/600, and a grey card (≈#d1d1d1 on #f4f4f4) with a rule, a huge condensed headline and a bordered "START A PROJECT →" button. The card overlaps the right half from ≈30% of the height to the bottom. At ≤768 the card stacks below the list at full width. |
| Open motion | List panel and card fly up from below the fold, rotated about −4° and +4°, slightly staggered, settled by ≈250ms. |
| Accessibility gap | Escape did **not** close the menu. We fix this (Radix Dialog). |

**Footer: lanternhq.com**

| Aspect | Observed |
| --- | --- |
| Background | Vertical gradient `#00669d → #0075a9 (85%) → #00b0ff`, white text. Always dark, independent of theme. |
| Container | Max width 1400px, 20px side gutters, top padding 50px (mobile) / 76px (desktop). Height ≈870–1000px. |
| Top row | Two-line headline (36px mobile → 57.6px desktop, weight 500, line-height 1.05, tracking −0.04em) on the left; a cream "Book a demo" button (52px tall, 15px text) on the right (below the headline on phones). |
| Rule | 1px light rule across the container. |
| Link grid | ≥1024: five columns `150px 125px 1fr 100px 200px` (Product, Company, Legal, Follow, Contact). 768: three columns, wrapping to a second row. 375: two columns. |
| Eyebrows | Monospace (Roobert Mono), 11px/500 uppercase. |
| Links | 13px mobile (39px-tall rows) / 14px desktop (24px rows), letter-spacing −0.02em, underline on hover. |
| Wordmark | Logo plus wordmark as one image spanning the full container width (1400×317 at desktop). |
| Copyright | Centered, 10px mobile / 12px desktop. |
| Motion | None in the footer. (The floating "Free proof of concept" pill is site-wide, not part of the footer.) |

### Design decisions (what we copy and what we adapt)

1. **Structure, proportions, breakpoints and behaviour are copied.** Brand, logo, copy and licensed fonts are not:
   - Suisse Intl and Roobert Mono are commercial fonts. We use Geist Sans and Geist Mono (already loaded) and Humane for the display moments.
   - Lantern's logo and copy become the PrismPro wordmark and PrismPro copy.
   - Husham Sam's portfolio links become PrismPro section links.
2. **Every colour comes from PrismPro's existing theme tokens; no reference-site colour is used** (owner decision, 2026-12-11). The references only supply layout and behaviour. The app palette, defined in `frontend/src/app/globals.css` (`:root` and `.dark`):

   | Token | Light | Dark | Used for |
   | --- | --- | --- | --- |
   | `--background` | #ece9e3 warm paper | #141414 | Bar fill (85% + blur), menu overlay, menu list panel |
   | `--foreground` | #1a1a1a ink | #e8e5de off-white | Bar text, rules (at 15–30%), light-mode footer surface |
   | `--muted` | #dad6cd | #1a1a1a | Menu early-access card (stands in for the reference's grey card) |
   | `--card` | #f1efeb | #1c1c1c | Dark-mode footer surface |
   | `--accent` | #3a3528 deep warm brown | warm brown | Footer gradient's lower stop (stands in for Lantern's lighter blue stop) |
   | `--primary` / `--primary-foreground` | ink / paper | off-white / ink | Footer CTA button in dark mode |
   | `--radius` | 0.25rem | 0.25rem | Footer CTA corners |

   - **Light mode:** the footer is an ink block (`--foreground`) fading to the brown accent, with paper text (`--background`). It continues the existing 14px `#1a1a1a` band and early-access section.
   - **Dark mode:** the footer uses the card surface fading to the accent, separated by the theme `--border` line. An ink block would disappear on a #141414 page, and inverting to a light block would look out of place.
   - **Text contrast:** footer text stays at least 9:1 against every gradient stop in both themes, and the e2e suite asserts this (WCAG AA needs 4.5:1).
3. **The public-preview restriction stays.** No sign-in or dashboard link appears in the bar, the menu or the footer, and existing tests keep asserting this.
4. **Theme toggle stays in the bar** (accessible name "Toggle theme"); `tests/e2e/landing-page.spec.ts` depends on it.
5. **No exit animation for the menu.** Radix unmounts the dialog on close; adding `forceMount` + `AnimatePresence` is extra complexity with no user value here (YAGNI).
6. **Same-page hash links close the menu first, then scroll.** Radix's scroll lock would otherwise swallow the scroll.

### Risk and scope

- Risk tier: **Moderate**. This is user-visible public UI on every public page, with focus-management and layout-offset changes. There is no backend, auth, billing, migration or data change.
- Out of scope: the dashboard navigation and sidebar, the dashboard and profile footers, the terms page (it has no site navigation today), new routes, analytics changes, social accounts (PrismPro has no confirmed social URLs).
- Rollback: revert the merge commit. There is no data or migration involved.

### File structure

| File | Action | Responsibility |
| --- | --- | --- |
| `docs/landing-navbar-footer.md` | Create | Reference measurements, decisions, acceptance criteria, verification record, rollback. |
| `frontend/src/components/landing/site-chrome/site-links.ts` | Create | Single source of link data and copy shared by menu and footer. |
| `frontend/src/components/landing/site-chrome/NavTicker.tsx` | Create | Accessible marquee ticker. |
| `frontend/src/components/landing/site-chrome/NavBar.tsx` | Create | The ruled three-cell bar, the brand glyph and the forwardRef menu button. |
| `frontend/src/components/landing/site-chrome/MenuOverlay.tsx` | Create | Dialog content: ruled link list, secondary rows, early-access card, entrance motion. |
| `frontend/src/components/landing/site-chrome/SiteFooter.tsx` | Create | Lantern-structured footer. |
| `frontend/src/components/landing/Navigation.tsx` | Rewrite | Composes bar + dialog, owns open state, hash-link handling, theme control. |
| `frontend/src/app/globals.css` | Modify (append) | `--site-nav-offset`, footer tokens, ticker keyframes, reduced-motion rule. |
| `frontend/src/app/page.tsx` | Modify | Use `SiteFooter`, nav offset variable, remove the old band and footer. |
| `frontend/src/app/privacy-policy/page.tsx` | Modify | Use `SiteFooter` and the nav offset. |
| `frontend/src/app/docs/page.tsx` | Modify | Use `SiteFooter` and the nav offset. |
| `frontend/src/components/landing/__tests__/navigation.test.tsx` | Create | Unit behaviour of bar and menu. |
| `frontend/src/components/landing/__tests__/site-footer.test.tsx` | Create | Unit behaviour of footer. |
| `frontend/tests/e2e/landing-page.spec.ts` | Modify (append) | Five-viewport responsive, focus, overflow and reduced-motion checks with screenshot attachments (already run in CI). |

---

### Task 1: Record the reference and acceptance criteria

**Files:**
- Create: `docs/landing-navbar-footer.md`

This is a documentation-only step (structural-validation exception: no behaviour, so no red test).

- [ ] **Step 1: Write the doc**

```markdown
# Landing navbar and footer redesign

Status: in progress on `feature/landing-navbar-footer-redesign`.
Risk tier: Moderate (public UI, focus management, layout offsets). No backend,
auth, billing, schema or data change.

## References

Recorded 2026-12-10 with Playwright/Chromium at 375×812, 768×1024, 1024×768,
1440×900 and 1920×1080. Screenshots and videos were kept outside the repository.

### Navbar — hushamsam.com (listed on navbar.gallery as "Husham Sam")

- Fixed bar; never hides on scroll; translucent with backdrop blur.
- Width 80% of the viewport at ≥992px, ≈84% at 768px, full width minus gutters on phones.
- Top inset 49px (≥768px) and 17px (phones).
- Cells are 56px tall, separated by 1px rules: brand 25% · ticker 50% · menu 25%
  at ≥992px; three equal cells at 768px; two rows on phones (brand + menu, then ticker).
- Brand: mark, 12px/600 uppercase name, 10px role line. Ticker: 12px/600 uppercase marquee.
- Menu cell: "MENU" label left, icon right; icon becomes ✕ when open.
- Open: ruled list of five 24px/700 uppercase links (75% width at ≥992px), small legal and
  social rows, and a grey card with a condensed headline and bordered CTA overlapping the
  right half; the card stacks under the list at ≤768px.
- Motion: list and card rise from below while rotated about ∓4°, settled by ≈250ms.
- Gap fixed here: the reference does not close on Escape.

### Footer — lanternhq.com (listed on footer.design as "Lantern")

- Always-dark vertical gradient (#00669d → #0075a9 85% → #00b0ff), white text.
- 1400px container, 20px gutters, 50px/76px top padding.
- Headline (36px → 57.6px, weight 500, line-height 1.05, tracking −0.04em) with a cream
  52px CTA button on the right (below on phones), then a 1px rule.
- Link grid: 5 columns at ≥1024px (150/125/1fr/100/200), 3 at 768px, 2 on phones.
  Monospace 11px uppercase eyebrows; 13px/14px links, underline on hover.
- Full-width logo + wordmark image, then a centered 10px/12px copyright line.

## Decisions

- Copy structure, proportions, breakpoints and behaviour; do not copy brand, logos, copy or
  licensed fonts. Geist Sans/Mono and Humane replace Suisse Intl and Roobert Mono.
- Colours follow PrismPro's theme, not the references (owner decision, 2026-12-11).
  The navbar and menu use `--background`, `--foreground` and `--muted`. The footer uses
  `--foreground` → `--accent` with `--background` text in light mode, and `--card` → `--accent`
  with `--foreground` text plus a `--border` top rule in dark mode. No new colour values exist;
  the `--site-footer-*` variables only point at theme tokens.
- Public preview stays closed: no sign-in or dashboard links anywhere in the site chrome.
- Menu uses Radix Dialog for focus trap, Escape, scroll lock and focus return.
- Same-page hash links close the menu, then scroll after the scroll lock is released.

## Acceptance criteria

1. At 375, 768, 1024, 1440 and 1920 wide: no horizontal page or footer overflow; the brand
   link and menu button are fully in the viewport; the hero heading starts below the bar.
2. Phones show the ticker on its own row below brand + menu; wider screens show one row.
3. The menu opens as a dialog named "Site menu", lists How it works, What you'll get,
   Principles, Research and FAQ, plus Docs, Early access, Privacy policy, Terms of service,
   the support email and a "Join the preview" call to action.
4. Escape closes the menu and focus returns to "Open menu". Choosing a section link closes
   the menu, updates the URL hash and brings that section into view.
5. The ticker is announced once (screen-reader text) and its duplicated track is hidden;
   it stops animating under `prefers-reduced-motion: reduce`.
6. The footer is the page's `contentinfo` landmark with Product, Resources, Legal and
   Contact groups, a "Join the preview" link to `/#early-access`, a labelled "Prism Pro"
   wordmark image and the current-year copyright.
8. In both light and dark themes, the bar's fill matches the page background colour, and
   footer text has at least 4.5:1 contrast against the footer's top and bottom gradient stops.
   The footer and navbar contain no colour value outside the theme tokens.
7. No sign-in link appears on public pages.

## Verification record

Fill in after implementation: commands, results, skipped checks, residual risks.

## Rollback

Revert the merge commit. No data, migration or configuration to undo.
```

- [ ] **Step 2: Commit (after owner approval)**

```bash
git add docs/landing-navbar-footer.md docs/superpowers/plans/2026-12-10-landing-navbar-footer-redesign.md
git commit -m "docs: record navbar and footer references and acceptance"
```

---

### Task 2: Shared link data

**Files:**
- Create: `frontend/src/components/landing/site-chrome/site-links.ts`

The data is exercised through Task 4's and Task 6's tests; a standalone test of constants would only restate them.

- [ ] **Step 1: Create the module**

```ts
export type SiteLink = {
  readonly label: string;
  readonly href: string;
};

export type SiteLinkGroup = {
  readonly heading: string;
  readonly links: readonly SiteLink[];
};

export const EARLY_ACCESS_HREF = '/#early-access';
export const CONTACT_EMAIL = 'support@prismpro.live';
export const TICKER_MESSAGE = 'Private preview · Product in development';

export const PRIMARY_LINKS: readonly SiteLink[] = [
  { label: 'How it works', href: '/#how-it-works' },
  { label: "What you'll get", href: '/#experience' },
  { label: 'Principles', href: '/#principles' },
  { label: 'Research', href: '/#research' },
  { label: 'FAQ', href: '/#faq' },
];

export const RESOURCE_LINKS: readonly SiteLink[] = [
  { label: 'Docs', href: '/docs' },
  { label: 'Early access', href: EARLY_ACCESS_HREF },
];

export const LEGAL_LINKS: readonly SiteLink[] = [
  { label: 'Privacy policy', href: '/privacy-policy' },
  { label: 'Terms of service', href: '/terms' },
];

export const FOOTER_GROUPS: readonly SiteLinkGroup[] = [
  { heading: 'Product', links: PRIMARY_LINKS },
  { heading: 'Resources', links: RESOURCE_LINKS },
  { heading: 'Legal', links: LEGAL_LINKS },
];
```

- [ ] **Step 2: Typecheck**

Run: `cd frontend && npx tsc --noEmit -p tsconfig.json`
Expected: exits 0.

---

### Task 3: Global tokens, offset and ticker motion

**Files:**
- Modify: `frontend/src/app/globals.css` (append at end of file)

CSS-only (structural-validation exception). Behaviour is verified by Task 7's reduced-motion and offset e2e checks.

- [ ] **Step 1: Append the tokens and keyframes**

```css
/* ── Site chrome (landing navbar + footer) ─────────────────────────────── */
:root {
  /* Space reserved under the fixed site navbar: top inset + bar height + breathing room. */
  --site-nav-offset: 9rem; /* phones: 16px inset + two 56px rows */
  /* Footer: aliases of the theme tokens only. Light = ink block fading to the warm-brown accent. */
  --site-footer-top: hsl(var(--foreground));
  --site-footer-bottom: hsl(var(--accent));
  --site-footer-gradient: linear-gradient(
    180deg,
    var(--site-footer-top) 0%,
    var(--site-footer-top) 70%,
    var(--site-footer-bottom) 100%
  );
  --site-footer-ink: hsl(var(--background));
  --site-footer-rule: hsl(var(--background) / 0.2);
  --site-footer-edge: transparent;
  --site-footer-button-bg: hsl(var(--background));
  --site-footer-button-ink: hsl(var(--foreground));
}

/* Dark: an ink block would vanish on the #141414 page, so use the card surface fading to the
   accent, separated by the theme border. Placed after :root so it wins at equal specificity. */
.dark {
  --site-footer-top: hsl(var(--card));
  --site-footer-ink: hsl(var(--foreground));
  --site-footer-rule: hsl(var(--foreground) / 0.15);
  --site-footer-edge: hsl(var(--border));
  --site-footer-button-bg: hsl(var(--primary));
  --site-footer-button-ink: hsl(var(--primary-foreground));
}

@media (min-width: 640px) {
  :root {
    --site-nav-offset: 6.5rem; /* 24px inset + one 56px row */
  }
}

@media (min-width: 1024px) {
  :root {
    --site-nav-offset: 8rem; /* 48px inset + one 56px row */
  }
}

@keyframes site-nav-ticker {
  from {
    transform: translateX(0);
  }
  to {
    transform: translateX(-50%);
  }
}

.site-nav-ticker__track {
  animation: site-nav-ticker 28s linear infinite;
}

.site-nav-ticker:hover .site-nav-ticker__track {
  animation-play-state: paused;
}

@media (prefers-reduced-motion: reduce) {
  .site-nav-ticker__track {
    animation: none;
  }
}
```

- [ ] **Step 2: Confirm the build still compiles CSS**

Run: `cd frontend && npm run build`
Expected: "Compiled successfully" (or the existing success line), exit 0.

---

### Task 4: Navigation bar, ticker and menu (TDD)

**Files:**
- Create: `frontend/src/components/landing/__tests__/navigation.test.tsx`
- Create: `frontend/src/components/landing/site-chrome/NavTicker.tsx`
- Create: `frontend/src/components/landing/site-chrome/NavBar.tsx`
- Create: `frontend/src/components/landing/site-chrome/MenuOverlay.tsx`
- Rewrite: `frontend/src/components/landing/Navigation.tsx`

- [ ] **Step 1: Write the failing tests**

```tsx
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AnchorHTMLAttributes, ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { Navigation } from '@/components/landing/Navigation'

const toggleThemeMock = vi.hoisted(() => vi.fn())

vi.mock('@/contexts/theme-context', () => ({
  useTheme: () => ({ isDark: false, toggleTheme: toggleThemeMock }),
}))

vi.mock('@/hooks/use-hydrated-reduced-motion', () => ({
  useHydratedReducedMotion: () => true,
}))

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...rest
  }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}))

const PRIMARY = [
  ['How it works', '/#how-it-works'],
  ["What you'll get", '/#experience'],
  ['Principles', '/#principles'],
  ['Research', '/#research'],
  ['FAQ', '/#faq'],
] as const

describe('Navigation', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('renders the bar with brand, ticker and a closed menu trigger', () => {
    render(<Navigation />)

    const banner = screen.getByRole('banner')
    expect(within(banner).getByRole('link', { name: 'Prism Pro home' })).toHaveAttribute('href', '/')
    expect(
      within(banner).getByText('Private preview · Product in development', { selector: '.sr-only' }),
    ).toBeInTheDocument()
    expect(within(banner).getByRole('button', { name: 'Open menu' })).toHaveAttribute(
      'aria-expanded',
      'false',
    )
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('hides the duplicated ticker track from assistive technology', () => {
    const { container } = render(<Navigation />)

    expect(container.querySelector('.site-nav-ticker__track')).toHaveAttribute('aria-hidden', 'true')
  })

  it('opens a labelled full-screen menu with every site link', async () => {
    const user = userEvent.setup()
    render(<Navigation />)

    await user.click(screen.getByRole('button', { name: 'Open menu' }))
    const menu = await screen.findByRole('dialog', { name: 'Site menu' })

    for (const [name, href] of PRIMARY) {
      expect(within(menu).getByRole('link', { name })).toHaveAttribute('href', href)
    }
    expect(within(menu).getByRole('link', { name: 'Docs' })).toHaveAttribute('href', '/docs')
    expect(within(menu).getByRole('link', { name: 'Privacy policy' })).toHaveAttribute('href', '/privacy-policy')
    expect(within(menu).getByRole('link', { name: 'Terms of service' })).toHaveAttribute('href', '/terms')
    expect(within(menu).getByRole('link', { name: 'support@prismpro.live' })).toHaveAttribute(
      'href',
      'mailto:support@prismpro.live',
    )
    expect(within(menu).getByRole('link', { name: /join the preview/i })).toHaveAttribute('href', '/#early-access')
    expect(within(menu).getByRole('button', { name: 'Close menu' })).toBeInTheDocument()
  })

  it('closes on Escape and returns focus to the trigger', async () => {
    const user = userEvent.setup()
    render(<Navigation />)

    await user.click(screen.getByRole('button', { name: 'Open menu' }))
    await screen.findByRole('dialog', { name: 'Site menu' })
    await user.keyboard('{Escape}')

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await waitFor(() => expect(screen.getByRole('button', { name: 'Open menu' })).toHaveFocus())
  })

  it('closes after a menu link is chosen', async () => {
    const user = userEvent.setup()
    render(<Navigation />)

    await user.click(screen.getByRole('button', { name: 'Open menu' }))
    const menu = await screen.findByRole('dialog', { name: 'Site menu' })
    await user.click(within(menu).getByRole('link', { name: 'FAQ' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('keeps account access closed during public preview', async () => {
    const user = userEvent.setup()
    render(<Navigation />)

    await user.click(screen.getByRole('button', { name: 'Open menu' }))
    await screen.findByRole('dialog', { name: 'Site menu' })

    expect(screen.queryByRole('link', { name: /sign in|log in|dashboard/i })).not.toBeInTheDocument()
  })

  it('toggles the theme from the bar', async () => {
    const user = userEvent.setup()
    render(<Navigation />)

    await user.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Toggle theme' }))

    expect(toggleThemeMock).toHaveBeenCalledTimes(1)
  })
})
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd frontend && npx vitest run src/components/landing/__tests__/navigation.test.tsx`
Expected: FAIL. "Prism Pro home", "Open menu" and the ticker are not found in the current navbar. (The theme test may pass already; that is fine.)

- [ ] **Step 3: Create `NavTicker.tsx`**

```tsx
import { TICKER_MESSAGE } from './site-links'

const REPEAT = 4

type NavTickerProps = {
  message?: string
}

export function NavTicker({ message = TICKER_MESSAGE }: NavTickerProps) {
  const group = (copy: 'a' | 'b') =>
    Array.from({ length: REPEAT }, (_, index) => (
      <span key={`${copy}-${index}`} className="px-6 sm:px-8">
        {message}
      </span>
    ))

  return (
    <div className="site-nav-ticker relative flex h-full items-center overflow-hidden [mask-image:linear-gradient(90deg,transparent,#000_8%,#000_92%,transparent)]">
      <p className="sr-only">{message}</p>
      <div
        className="site-nav-ticker__track flex shrink-0 whitespace-nowrap text-[12px] font-semibold uppercase tracking-[0.02em] text-foreground/90"
        aria-hidden="true"
      >
        {group('a')}
        {group('b')}
      </div>
    </div>
  )
}
```

- [ ] **Step 4: Create `NavBar.tsx`**

```tsx
import React from 'react'
import Link from 'next/link'

import { NavTicker } from './NavTicker'

function PrismGlyph() {
  return (
    <span
      className="relative flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-foreground/50"
      aria-hidden="true"
    >
      <span className="absolute h-3.5 w-px bg-foreground/60" />
    </span>
  )
}

type MenuButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  icon: React.ReactNode
}

export const MenuButton = React.forwardRef<HTMLButtonElement, MenuButtonProps>(function MenuButton(
  { icon, className, ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      type="button"
      className={`flex h-14 min-w-0 flex-1 items-center justify-between gap-3 pl-4 pr-4 text-[12px] font-semibold uppercase text-foreground transition-colors hover:bg-foreground/[0.04] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foreground sm:pl-6 ${className ?? ''}`}
      {...props}
    >
      <span aria-hidden="true">Menu</span>
      {icon}
    </button>
  )
})

type NavBarProps = {
  menuControl: React.ReactNode
  themeControl: React.ReactNode
}

export function NavBar({ menuControl, themeControl }: NavBarProps) {
  return (
    <div className="grid grid-cols-2 border border-foreground/15 bg-background/85 backdrop-blur-md sm:grid-cols-3 lg:grid-cols-[1fr_2fr_1fr]">
      <Link
        href="/"
        aria-label="Prism Pro home"
        className="flex h-14 min-w-0 items-center gap-3 px-4 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foreground sm:px-6"
      >
        <PrismGlyph />
        <span className="flex min-w-0 flex-col leading-none" aria-hidden="true">
          <span className="truncate text-[12px] font-semibold uppercase text-foreground">Prism Pro</span>
          <span className="mt-1 truncate text-[10px] text-foreground/60">Career Evidence Coach</span>
        </span>
      </Link>

      <div className="order-last col-span-2 h-14 border-t border-foreground/15 sm:order-none sm:col-span-1 sm:border-l sm:border-t-0">
        <NavTicker />
      </div>

      <div className="flex h-14 min-w-0 items-center border-l border-foreground/15">
        {themeControl}
        <span className="h-full w-px bg-foreground/15" aria-hidden="true" />
        {menuControl}
      </div>
    </div>
  )
}
```

- [ ] **Step 5: Create `MenuOverlay.tsx`**

```tsx
"use client"

import * as Dialog from '@radix-ui/react-dialog'
import { motion } from 'framer-motion'
import { ArrowRight } from 'lucide-react'
import Link from 'next/link'
import type React from 'react'

import { useHydratedReducedMotion } from '@/hooks/use-hydrated-reduced-motion'

import {
  CONTACT_EMAIL,
  EARLY_ACCESS_HREF,
  LEGAL_LINKS,
  PRIMARY_LINKS,
  RESOURCE_LINKS,
} from './site-links'

const EASE = [0.22, 1, 0.36, 1] as const
const RULE = 'border-dashed border-foreground/20'
const SITE_WIDTH = 'mx-auto sm:w-[84%] lg:w-[80%] lg:max-w-[1600px]'

export type NavigateHandler = (href: string, event: React.MouseEvent<HTMLAnchorElement>) => void

type MenuOverlayProps = {
  bar: React.ReactNode
  onNavigate: NavigateHandler
  onCloseAutoFocus: (event: Event) => void
}

export function MenuOverlay({ bar, onNavigate, onCloseAutoFocus }: MenuOverlayProps) {
  const reduceMotion = useHydratedReducedMotion()

  const enter = (rotate: number, delay: number) =>
    reduceMotion
      ? {
          initial: { opacity: 0 },
          animate: { opacity: 1 },
          transition: { duration: 0.15 },
        }
      : {
          initial: { opacity: 0, y: '35vh', rotate },
          animate: { opacity: 1, y: 0, rotate: 0 },
          transition: { duration: 0.45, ease: EASE, delay },
        }

  return (
    <Dialog.Portal>
      <Dialog.Content
        aria-describedby={undefined}
        onCloseAutoFocus={onCloseAutoFocus}
        className="fixed inset-0 z-[110] overflow-y-auto overflow-x-hidden bg-background/95 backdrop-blur-sm focus:outline-none"
      >
        <Dialog.Title className="sr-only">Site menu</Dialog.Title>

        <div className="sticky top-0 z-10 px-4 pt-4 sm:px-0 sm:pt-6 lg:pt-12">
          <div className={SITE_WIDTH}>{bar}</div>
        </div>

        <div className={`relative mt-2 pb-8 ${SITE_WIDTH} lg:min-h-[calc(100vh-8rem)]`}>
          <motion.nav
            aria-label="Site"
            {...enter(-4, 0)}
            className={`flex flex-col border-y bg-background sm:border-x lg:min-h-[calc(100vh-10rem)] lg:w-3/4 ${RULE}`}
          >
            <ul>
              {PRIMARY_LINKS.map((link) => (
                <li key={link.href} className={`border-b ${RULE}`}>
                  <Link
                    href={link.href}
                    onClick={(event) => onNavigate(link.href, event)}
                    className="flex min-h-[4.5rem] items-center px-4 text-[24px] font-bold uppercase tracking-[0.01em] text-foreground transition-colors hover:text-foreground/60 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-foreground sm:px-6 lg:min-h-[6.5rem]"
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>

            <div className="mt-auto">
              <ul className={`flex flex-wrap gap-x-6 gap-y-1 px-4 py-3 sm:px-6 lg:border-t ${RULE}`}>
                {[...RESOURCE_LINKS, ...LEGAL_LINKS].map((link) => (
                  <li key={link.href}>
                    <Link
                      href={link.href}
                      onClick={(event) => onNavigate(link.href, event)}
                      className="inline-flex min-h-11 items-center text-[12px] font-semibold uppercase text-foreground/80 transition-colors hover:text-foreground"
                    >
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
              <p className={`border-t px-4 py-3 sm:px-6 ${RULE}`}>
                <a
                  href={`mailto:${CONTACT_EMAIL}`}
                  className="inline-flex min-h-11 items-center text-[12px] font-semibold uppercase text-foreground/60 transition-colors hover:text-foreground"
                >
                  {CONTACT_EMAIL}
                </a>
              </p>
            </div>
          </motion.nav>

          <motion.aside
            aria-label="Early access"
            {...enter(4, 0.06)}
            className="mt-4 flex flex-col bg-muted text-foreground p-6 sm:p-8 lg:absolute lg:bottom-8 lg:right-0 lg:top-[30%] lg:mt-0 lg:w-1/2"
          >
            <div className="border-t border-foreground/30 pt-6">
              <p
                className="font-humane uppercase leading-[0.9] text-foreground text-[64px] sm:text-[88px] lg:text-[clamp(72px,7vw,128px)]"
                style={{ fontWeight: 700, fontVariationSettings: '"wght" 700' }}
              >
                Build a career story you can prove.
              </p>
            </div>
            <Link
              href={EARLY_ACCESS_HREF}
              onClick={(event) => onNavigate(EARLY_ACCESS_HREF, event)}
              className="mt-8 flex min-h-14 items-center justify-between border border-foreground/30 px-5 text-[12px] font-semibold uppercase text-foreground transition-colors hover:border-foreground lg:mt-auto"
            >
              Join the preview
              <ArrowRight size={16} aria-hidden="true" />
            </Link>
          </motion.aside>
        </div>
      </Dialog.Content>
    </Dialog.Portal>
  )
}
```

- [ ] **Step 6: Rewrite `Navigation.tsx`**

Replace the whole file with:

```tsx
"use client"

import * as Dialog from '@radix-ui/react-dialog'
import { Menu, Moon, Sun, X } from 'lucide-react'
import React, { useRef, useState } from 'react'

import { useTheme } from '@/contexts/theme-context'
import { useHydratedReducedMotion } from '@/hooks/use-hydrated-reduced-motion'

import { MenuButton, NavBar } from './site-chrome/NavBar'
import { MenuOverlay, type NavigateHandler } from './site-chrome/MenuOverlay'

const SITE_WIDTH = 'mx-auto sm:w-[84%] lg:w-[80%] lg:max-w-[1600px]'

function samePageHash(href: string): string | null {
  const hashIndex = href.indexOf('#')
  if (hashIndex < 0) return null
  const path = href.slice(0, hashIndex) || '/'
  return path === window.location.pathname ? href.slice(hashIndex + 1) : null
}

export const Navigation: React.FC = () => {
  const [open, setOpen] = useState(false)
  const pendingHash = useRef<string | null>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const { isDark, toggleTheme } = useTheme()
  const reduceMotion = useHydratedReducedMotion()

  const handleNavigate: NavigateHandler = (href, event) => {
    const hash = samePageHash(href)
    if (hash) {
      // Radix keeps the page scroll-locked until the dialog unmounts, so defer the scroll.
      event.preventDefault()
      pendingHash.current = hash
    }
    setOpen(false)
  }

  const handleCloseAutoFocus = (event: Event) => {
    const hash = pendingHash.current
    if (!hash) return
    pendingHash.current = null
    event.preventDefault()
    window.requestAnimationFrame(() => {
      window.history.pushState(null, '', `#${hash}`)
      document.getElementById(hash)?.scrollIntoView?.({
        behavior: reduceMotion ? 'auto' : 'smooth',
        block: 'start',
      })
      triggerRef.current?.focus({ preventScroll: true })
    })
  }

  const themeControl = (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label="Toggle theme"
      className="flex h-14 w-12 shrink-0 items-center justify-center text-foreground/60 transition-colors hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foreground"
    >
      {isDark ? <Sun size={16} aria-hidden="true" /> : <Moon size={16} aria-hidden="true" />}
    </button>
  )

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <header className="fixed inset-x-0 top-4 z-[100] px-4 sm:top-6 sm:px-0 lg:top-12">
        <div className={SITE_WIDTH}>
          <NavBar
            themeControl={themeControl}
            menuControl={
              <Dialog.Trigger asChild>
                <MenuButton
                  ref={triggerRef}
                  aria-label="Open menu"
                  icon={<Menu size={18} aria-hidden="true" />}
                />
              </Dialog.Trigger>
            }
          />
        </div>
      </header>

      <MenuOverlay
        onNavigate={handleNavigate}
        onCloseAutoFocus={handleCloseAutoFocus}
        bar={
          <NavBar
            themeControl={themeControl}
            menuControl={
              <Dialog.Close asChild>
                <MenuButton aria-label="Close menu" icon={<X size={18} aria-hidden="true" />} />
              </Dialog.Close>
            }
          />
        }
      />
    </Dialog.Root>
  )
}
```

- [ ] **Step 7: Run the tests to verify they pass**

Run: `cd frontend && npx vitest run src/components/landing/__tests__/navigation.test.tsx`
Expected: 7 passed.

If "returns focus to the trigger" fails under happy-dom only, check whether Radix restored focus to the `Dialog.Trigger` element (it should, because `MenuButton` forwards its ref). Do not weaken the assertion; fix the ref forwarding.

- [ ] **Step 8: Lint and typecheck the new files**

Run: `cd frontend && npx eslint src/components/landing --max-warnings=0 && npx tsc --noEmit -p tsconfig.json`
Expected: no output, exit 0.

- [ ] **Step 9: Commit (after owner approval)**

```bash
git add frontend/src/components/landing/site-chrome/site-links.ts \
  frontend/src/components/landing/site-chrome/NavTicker.tsx \
  frontend/src/components/landing/site-chrome/NavBar.tsx \
  frontend/src/components/landing/site-chrome/MenuOverlay.tsx \
  frontend/src/components/landing/Navigation.tsx \
  frontend/src/components/landing/__tests__/navigation.test.tsx \
  frontend/src/app/globals.css
git commit -m "feat(landing): ruled navbar with full-screen menu and ticker"
```

---

### Task 5: Reserve space under the fixed bar

**Files:**
- Modify: `frontend/src/app/page.tsx` (line 339 hero section, line 341 hero grid, every `scroll-mt-24`)
- Modify: `frontend/src/app/privacy-policy/page.tsx:17`
- Modify: `frontend/src/app/docs/page.tsx:309`

The new bar is taller than the old 88px band on phones and starts lower on desktop. Without this task the hero and anchored section headings slide under it. Task 7's "hero heading starts below the bar" e2e check is the failing test for this task; run it after Task 7 if executing strictly in order, or write that check first.

- [ ] **Step 1: Hero offset in `page.tsx`**

Change line 339:

```tsx
        <section id="hero" className="relative min-h-screen pt-[var(--site-nav-offset)]">
```

Change the `min-h-[calc(100vh-88px)]` class on line 341 to:

```tsx
min-h-[calc(100vh-var(--site-nav-offset))]
```

- [ ] **Step 2: Section anchor offsets in `page.tsx`**

Run: `cd frontend && sed -i '' 's/scroll-mt-24/scroll-mt-[var(--site-nav-offset)]/g' src/app/page.tsx && grep -c 'scroll-mt-\[var(--site-nav-offset)\]' src/app/page.tsx`
Expected: `8`

- [ ] **Step 3: Privacy and docs offsets**

In `src/app/privacy-policy/page.tsx` line 17, replace `pt-36` with `pt-[calc(var(--site-nav-offset)+1rem)]`.
In `src/app/docs/page.tsx` line 309, replace `pt-32` with `pt-[calc(var(--site-nav-offset)+1rem)]`.

- [ ] **Step 4: Verify the old offsets are gone**

Run: `cd frontend && grep -nE 'pt-\[88px\]|100vh-88px|scroll-mt-24' src/app/page.tsx; grep -n 'pt-36' src/app/privacy-policy/page.tsx; grep -n 'pt-32 pb-20' src/app/docs/page.tsx`
Expected: no output.

---

### Task 6: Footer (TDD)

**Files:**
- Create: `frontend/src/components/landing/__tests__/site-footer.test.tsx`
- Create: `frontend/src/components/landing/site-chrome/SiteFooter.tsx`
- Modify: `frontend/src/app/page.tsx:692-741`
- Modify: `frontend/src/app/privacy-policy/page.tsx:122-126`
- Modify: `frontend/src/app/docs/page.tsx:388-397`

- [ ] **Step 1: Write the failing tests**

```tsx
import { render, screen, within } from '@testing-library/react'
import type { AnchorHTMLAttributes, ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { SiteFooter } from '@/components/landing/site-chrome/SiteFooter'

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...rest
  }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}))

describe('SiteFooter', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('is the contentinfo landmark with a headline and early-access call to action', () => {
    render(<SiteFooter />)

    const footer = screen.getByRole('contentinfo')
    expect(within(footer).getByRole('heading', { level: 2, name: 'Prove the work behind your resume.' })).toBeInTheDocument()
    expect(within(footer).getByRole('link', { name: /join the preview/i })).toHaveAttribute('href', '/#early-access')
  })

  it('groups links under Product, Resources, Legal and Contact', () => {
    render(<SiteFooter />)

    const nav = screen.getByRole('navigation', { name: 'Footer' })
    expect(within(nav).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([
      'Product',
      'Resources',
      'Legal',
      'Contact',
    ])
    expect(within(nav).getByRole('link', { name: 'How it works' })).toHaveAttribute('href', '/#how-it-works')
    expect(within(nav).getByRole('link', { name: 'FAQ' })).toHaveAttribute('href', '/#faq')
    expect(within(nav).getByRole('link', { name: 'Docs' })).toHaveAttribute('href', '/docs')
    expect(within(nav).getByRole('link', { name: 'Privacy policy' })).toHaveAttribute('href', '/privacy-policy')
    expect(within(nav).getByRole('link', { name: 'Terms of service' })).toHaveAttribute('href', '/terms')
    expect(within(nav).getByRole('link', { name: 'support@prismpro.live' })).toHaveAttribute(
      'href',
      'mailto:support@prismpro.live',
    )
  })

  it('renders the PrismPro wordmark as one labelled image', () => {
    render(<SiteFooter />)

    expect(screen.getByRole('img', { name: 'Prism Pro' })).toBeInTheDocument()
  })

  it('shows the current year in the copyright line', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2027-03-01T12:00:00Z'))

    render(<SiteFooter />)

    expect(screen.getByText('© 2027 Prism Pro. All rights reserved.')).toBeInTheDocument()
  })

  it('does not expose account sign-in during public preview', () => {
    render(<SiteFooter />)

    expect(screen.queryByRole('link', { name: /sign in|log in|dashboard/i })).not.toBeInTheDocument()
  })
})
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd frontend && npx vitest run src/components/landing/__tests__/site-footer.test.tsx`
Expected: FAIL with a module-resolution error for `@/components/landing/site-chrome/SiteFooter`.

- [ ] **Step 3: Create `SiteFooter.tsx`**

```tsx
import { ArrowRight } from 'lucide-react'
import Link from 'next/link'

import { CONTACT_EMAIL, EARLY_ACCESS_HREF, FOOTER_GROUPS } from './site-links'

const EYEBROW_FONT = { fontFamily: 'var(--font-geist-mono), ui-monospace, monospace' } as const
const LINK =
  'inline-flex min-h-[39px] items-center text-[13px] tracking-[-0.02em] underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--site-footer-ink)] lg:min-h-6 lg:text-[14px]'

export function SiteFooter() {
  const year = new Date().getFullYear()

  return (
    <footer className="border-t border-[color:var(--site-footer-edge)] bg-[image:var(--site-footer-gradient)] text-[color:var(--site-footer-ink)]">
      <div className="mx-auto max-w-[1400px] px-5 pt-[50px] lg:pt-[76px]">
        <div className="flex flex-col gap-8 md:flex-row md:items-start md:justify-between">
          <h2 className="max-w-[16ch] text-[36px] font-medium leading-[1.05] tracking-[-0.04em] lg:text-[57.6px]">
            Prove the work behind your resume.
          </h2>
          <Link
            href={EARLY_ACCESS_HREF}
            className="inline-flex h-[52px] w-fit shrink-0 items-center gap-2 rounded-[var(--radius)] bg-[color:var(--site-footer-button-bg)] px-5 text-[15px] text-[color:var(--site-footer-button-ink)] transition-opacity hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[color:var(--site-footer-ink)]"
          >
            Join the preview
            <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>

        <hr className="mt-16 border-0 border-t border-[color:var(--site-footer-rule)]" />

        <nav
          aria-label="Footer"
          className="grid grid-cols-2 gap-x-6 gap-y-10 pt-10 md:grid-cols-3 lg:grid-cols-[150px_150px_1fr_220px] lg:gap-x-[30px] lg:pt-16"
        >
          {FOOTER_GROUPS.map((group) => (
            <div key={group.heading}>
              <h3 className="text-[11px] font-medium uppercase leading-none tracking-[0.04em]" style={EYEBROW_FONT}>
                {group.heading}
              </h3>
              <ul className="mt-[14px] grid lg:mt-5 lg:gap-[11px]">
                {group.links.map((link) => (
                  <li key={link.href}>
                    <Link href={link.href} className={LINK}>
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}

          <div className="col-span-2 md:col-span-1">
            <h3 className="text-[11px] font-medium uppercase leading-none tracking-[0.04em]" style={EYEBROW_FONT}>
              Contact
            </h3>
            <ul className="mt-[14px] grid lg:mt-5 lg:gap-[11px]">
              <li>
                <a href={`mailto:${CONTACT_EMAIL}`} className={LINK}>
                  {CONTACT_EMAIL}
                </a>
              </li>
              <li className="text-[13px] tracking-[-0.02em] opacity-80 lg:text-[14px]">Product in development</li>
            </ul>
          </div>
        </nav>

        <div className="pt-16 lg:pt-[72px]">
          <svg role="img" aria-label="Prism Pro" viewBox="0 0 1400 300" className="block h-auto w-full">
            <text
              x="0"
              y="285"
              textLength="1400"
              lengthAdjust="spacingAndGlyphs"
              fill="currentColor"
              style={{
                fontFamily: 'var(--font-humane), sans-serif',
                fontWeight: 700,
                fontSize: '360px',
                letterSpacing: '0.01em',
              }}
            >
              PRISM PRO.
            </text>
          </svg>
        </div>

        <p className="py-8 text-center text-[10px] tracking-[-0.02em] lg:text-[12px]">
          © {year} Prism Pro. All rights reserved.
        </p>
      </div>
    </footer>
  )
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd frontend && npx vitest run src/components/landing/__tests__/site-footer.test.tsx`
Expected: 5 passed.

- [ ] **Step 5: Replace the home footer**

In `frontend/src/app/page.tsx`:
- Delete the old band line `<div className="h-[14px] w-full bg-[#1a1a1a]" />` and the whole `<footer …>…</footer>` block (lines 692–741 before edits). Put `<SiteFooter />` in their place.
- Add the import below the `Navigation` import:

```tsx
import { SiteFooter } from '@/components/landing/site-chrome/SiteFooter';
```

- [ ] **Step 6: Replace the privacy and docs footers**

In `frontend/src/app/privacy-policy/page.tsx`, replace the `<footer …>…</footer>` block (lines 122–126) with `<SiteFooter />` and add the same import.
In `frontend/src/app/docs/page.tsx`, replace the `<footer …>…</footer>` block (lines 388–397) with `<SiteFooter />` and add the same import.

- [ ] **Step 7: Remove anything the old footers left unused**

Run: `cd frontend && npm run lint`
Expected: exit 0. If ESLint reports an unused symbol (for example `scrollTo`, `labelStyle` or `borderFaint` in `page.tsx`), delete only that symbol's definition or import and rerun. Do not add eslint-disable comments.

- [ ] **Step 8: Run the whole frontend unit suite**

Run: `cd frontend && npm test`
Expected: all tests pass, including the existing `waitlist-form.test.tsx`.

- [ ] **Step 9: Commit (after owner approval)**

```bash
git add frontend/src/components/landing/site-chrome/SiteFooter.tsx \
  frontend/src/components/landing/__tests__/site-footer.test.tsx \
  frontend/src/app/page.tsx frontend/src/app/privacy-policy/page.tsx frontend/src/app/docs/page.tsx
git commit -m "feat(landing): shared footer and fixed-nav offsets on public pages"
```

---

### Task 7: Five-viewport responsive and behaviour checks (e2e)

**Files:**
- Modify: `frontend/tests/e2e/landing-page.spec.ts` (append at end of file; CI already runs this spec with `--project=chromium`)

- [ ] **Step 1: Append the tests**

```ts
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
      await expect(banner.getByRole('link', { name: 'Prism Pro home' })).toBeInViewport({ ratio: 1 });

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
      await expect(footer.getByRole('img', { name: 'Prism Pro' })).toBeVisible();
      const footerOverflow = await footer.evaluate((el) => el.scrollWidth - el.clientWidth);
      expect(footerOverflow).toBeLessThanOrEqual(0);
      await testInfo.attach(`footer-${viewport.width}`, {
        body: await footer.screenshot(),
        contentType: 'image/png',
      });
    });
  }

  test('stacks the ticker under brand and menu on phones only', async ({ page }) => {
    const tickerAndMenu = async () => {
      const banner = page.getByRole('banner');
      const ticker = await banner.locator('.site-nav-ticker').boundingBox();
      const menu = await banner.getByRole('button', { name: 'Open menu' }).boundingBox();
      return { ticker: ticker!, menu: menu! };
    };

    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/', { waitUntil: 'networkidle' });
    const phone = await tickerAndMenu();
    expect(phone.ticker.y).toBeGreaterThanOrEqual(phone.menu.y + phone.menu.height - 1);

    await page.setViewportSize({ width: 1440, height: 900 });
    const desktop = await tickerAndMenu();
    expect(Math.abs(desktop.ticker.y - desktop.menu.y)).toBeLessThanOrEqual(1);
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

  test('stops the ticker for reduced-motion visitors', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/', { waitUntil: 'networkidle' });

    const animation = await page
      .getByRole('banner')
      .locator('.site-nav-ticker__track')
      .evaluate((el) => getComputedStyle(el).animationName);
    expect(animation).toBe('none');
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
          barFill: parse(getComputedStyle(bar).backgroundColor)[0],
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

      expect(colours.barFill).toEqual(colours.pageBackground);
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
```

- [ ] **Step 2: Run the landing e2e suite**

Run: `cd frontend && npx playwright test tests/e2e/landing-page.spec.ts --project=chromium`
Expected: all 17 tests pass: the 7 existing ones plus 10 new ones (5 viewport cases, the ticker layout, section-link, reduced-motion checks, and 2 theme cases).

If the "hero heading starts below the bar" check fails at one viewport, adjust that breakpoint's `--site-nav-offset` in `globals.css` (Task 3). Do not loosen the assertion.

- [ ] **Step 3: Review the attached screenshots against the reference**

Run: `cd frontend && npx playwright show-report`
Check each viewport's `nav-closed`, `nav-open` and `footer` attachments against the reference table:
- cell proportions at 1440/1920 (25/50/25);
- equal thirds at 768;
- two rows on phones;
- the card overlaps the list at ≥1024 and stacks below it at 768/375;
- footer columns 2/3/4 by width;
- the `theme-light-*` and `theme-dark-*` attachments look native to the landing page (paper/ink in light, near-black/off-white in dark, brown accent only at the footer's lower edge);
- the wordmark fills the width without clipping.

If the Humane wordmark clips at the top or bottom, tune only the SVG `y` and `fontSize` in `SiteFooter.tsx`.

- [ ] **Step 4: Commit (after owner approval)**

```bash
git add frontend/tests/e2e/landing-page.spec.ts
git commit -m "test(landing): responsive navbar and footer checks across five viewports"
```

---

### Task 8: Full gates, review and record

**Files:**
- Modify: `docs/landing-navbar-footer.md` ("Verification record" section)

- [ ] **Step 1: Run the repository-native frontend gate**

Run: `make verify-frontend-ci`
Expected: contracts, lint, typecheck, build, unit tests (with the existing coverage threshold) and audit all pass. Do not lower thresholds or skip steps.

- [ ] **Step 2: Run the other e2e specs that render the public chrome**

Run: `cd frontend && npm run test:e2e`
Expected: `mvp-smoke.spec.ts` passes. Its "Toggle theme" checks target the dashboard header, which this work does not change.

- [ ] **Step 3: Inspect the whole branch diff**

Also confirm no raw colour literal entered the site chrome:

Run: `cd frontend && grep -nE '#[0-9a-fA-F]{3,8}\b|rgb\(|white|black' src/components/landing/site-chrome/*.tsx src/components/landing/Navigation.tsx`
Expected: only the `#000` inside the ticker's `mask-image` (a transparency mask, not a colour on screen).

Run: `git diff main...HEAD --stat && git diff main...HEAD && git status --short`
Check:
- no unrelated files;
- no third-party screenshots or fonts committed;
- no sign-in or dashboard links in the site chrome;
- `backend/.venv-dev/` is not staged.

- [ ] **Step 4: Request an independent review**

Use superpowers:requesting-code-review. Focus areas: Radix dialog focus return and the hash-link scroll path, reduced-motion parity, landmark structure (one `banner`, one `contentinfo`, labelled `nav`s), and layout overflow at 375px.

- [ ] **Step 5: Fill in the verification record**

Replace the "Verification record" placeholder line in `docs/landing-navbar-footer.md` with:
- the exact commands from Steps 1–2 and their pass/fail counts;
- any skipped check and why;
- the residual risk: visual parity with the reference is judged from screenshots, not pixel diffs;
- confirmation that the light- and dark-theme screenshots match the rest of the landing page (owner visual sign-off).

- [ ] **Step 6: Commit (after owner approval)**

```bash
git add docs/landing-navbar-footer.md
git commit -m "docs: record navbar and footer verification"
```

Pushing and opening a PR need separate owner approval. Merge and deploy are not part of this plan.

---

## Self-review

- **Spec coverage:**
  - Navbar look and behaviour → Tasks 3, 4 and 5.
  - Responsive at every size → Tasks 4, 5 and 7 (five viewports plus the phone/desktop row check).
  - Recording of the reference → the reference tables and Task 1 doc; Task 7 attaches PrismPro screenshots at every viewport.
  - Footer → Task 6.
  - PrismPro colour scheme in both themes → Task 3 tokens, Tasks 4/6 classes, Task 7 theme and contrast checks.
  - New branch → already created.
- **Placeholder scan:** none, except the doc's "Verification record" line, which Task 8 Step 5 explicitly replaces with results.
- **Name consistency:**
  - `NavigateHandler`, `MenuOverlay` props, `MenuButton` and `NavBar` props match between Tasks 4 and 6.
  - `.site-nav-ticker` and `.site-nav-ticker__track` match between the CSS, `NavTicker` and both test files.
  - `FOOTER_GROUPS` and `TICKER_MESSAGE` match `site-links.ts`.
