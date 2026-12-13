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

Status: implemented on `feature/landing-navbar-footer-redesign` (2026-12-12), not yet committed.

Deviations from the plan, each found by a check:
- **Bar grid:** at 1024px and wider the bar uses
  `lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_minmax(0,1fr)]` and the ticker cell has `min-w-0`.
  With the plan's `1fr_2fr_1fr`, the ticker's intrinsic width pushed the menu button off
  screen; the five-viewport e2e test caught it.
- **Theme e2e test:** it converts colours through a canvas, because Tailwind 4 reports
  translucent theme colours as `oklab(...)`.
- **Reduced motion:** the menu now appears with no animation at all (`initial={false}`). The
  short fade it had before was cancelled on close, and happy-dom reported that as unhandled
  rejections, so Vitest intermittently exited 1.
- **Independent review fixes:**
  - the brand link inside the open menu now closes it (it did nothing on `/`);
  - Cmd/Ctrl/Shift/Alt and middle clicks on menu links are left to the browser, so a section
    can open in a new tab. Both have unit tests written red-first.
- The page has 7 section anchors, not the 8 the plan expected; all use the nav offset.

| Check | Result |
| --- | --- |
| `npx vitest run src/components/landing` (3 consecutive runs) | 17 passed each run, no unhandled errors |
| `tests/e2e/landing-page.spec.ts`, public preview mode, chromium | 18 passed: original 7 + 11 new (5 viewports, ticker rows, section link, reduced motion, 2 theme cases) |
| `make verify-frontend-ci` (final code) | Passed: contracts current, lint, typecheck, build, 353 unit tests with no unhandled errors, MVP smoke 35, 0 vulnerabilities |
| Visual check, 375/768/1024/1440 in light and dark | Matches the reference layout in PrismPro tokens. At 1024×768 the card headline ends at 510px and the CTA starts at 691px (no collision); the menu scrolls if a short window clips the card. |
| Independent review | Request changes, narrowly: findings 1 and 2 fixed, plus finding 3's modified-click guard |

Accepted residual risks (review findings 4–8):
- The ticker pauses on hover but has no keyboard pause. It is decorative, with a single
  screen-reader copy, and stops under reduced motion.
- With classic (non-overlay) scrollbars, the open menu's bar can shift a few px.
- Opening the menu focuses the brand link first; that is Radix's default, and the link now
  closes the menu.
- Section links from /privacy-policy and /docs rely on Next's normal cross-page hash
  navigation, which has no dedicated test.
- After an in-page section link, focus returns to the menu button rather than the section.

## Rollback

Revert the merge commit. No data, migration or configuration to undo.

## Follow-up: menu section previews (2026-12-12)

Owner request: hovering a menu item should preview that section in the menu side panel,
instead of always showing one message.

- Hovering or keyboard-focusing a primary menu link swaps the side panel to that section's
  number, label, heading and intro, with a 180ms cross-fade. Reduced motion swaps instantly.
- Leaving the list, or focusing a secondary link, restores the default "Build a career story
  you can prove." The "Join the preview" call to action stays in place. The panel's
  accessible name is now "Section preview". Touch devices without hover keep the default.
- Every landing section heading (01–07) now comes from
  `frontend/src/components/landing/landing-sections.ts`. `page.tsx` and the menu read it, so a
  preview cannot drift from the section it describes. The copy was moved unchanged.
- Also fixed: at about 1024px, the side panel covered the end of the secondary link row
  ("Terms of service" was cut off and partly unclickable). Those rows now stay in the left
  two-thirds of the column and wrap.

Verification:
- Unit tests written red-first: default message; hover previews and switches; leaving the
  list restores the default; keyboard focus previews. 20 landing tests passed in 3
  consecutive runs.
- E2E: hover preview at 1440, and the secondary links are reachable at 1024. 20 landing tests
  passed in public-preview mode.
- Screenshots: 1440 dark (Principles), 1440 light and 1024 light (FAQ). The longest heading
  ends above the CTA. At 1024×768 the CTA starts just above the fold and the menu scrolls.
