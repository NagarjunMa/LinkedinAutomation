# Landing UI and accessibility audit fixes

Branch `fix/landing-ui-accessibility`. Covers the UI and accessibility findings of the
2026-12-13 landing review. SEO/AEO and copy findings are handled in separate branches.

## What changed

| Area | Change |
| --- | --- |
| Theme | Blocking `<head>` script (`lib/theme-init-script.ts`) sets `light`/`dark` and a `js` class before first paint. Stored choice wins, otherwise the OS scheme. Dark `--destructive` raised to 4.5:1+. |
| Progressive enhancement | Hero renders visible on the server (`initial={false}`). Below-fold reveals carry `data-reveal`; `html:not(.js)` forces them visible without JS. |
| Focus | 2px solid outline on landing CTAs and form fields; `scroll-padding-top` keeps focused elements below the fixed bar (landing only). |
| Layout | One width token (`SITE_CONTAINER`) for header, menu and sections. Hero H1 column first in DOM; phone order is H1, subtitle, form, paragraph. Email field no longer crushed at 1024. Bento rows grow with content. |
| Motion | Nav ticker is static and hidden on phones. Marquee duplicate is `aria-hidden` and pauses on hover. Reduced motion no longer smooth-scrolls. |
| Forms | Client email validation (no empty request), per-field errors with `aria-invalid`/`aria-describedby`, focus moves to the first invalid field. Field borders raised to at least 45% foreground. |
| Docs link | Hidden while public preview redirects `/docs`. The flag is inlined as `NEXT_PUBLIC_PRISM_PRO_PUBLIC_PREVIEW_ONLY` so server and browser agree. |
| Components | "Will not" list uses `Minus`, research cards use the ruled grid, footer CTA is square, success state has one border, labels are at least 12px, menu has a solid background and a phone-first CTA. |
| Type | Section titles capped at 60px with `text-wrap: balance`; display type scales with viewport below `lg`. |

## Decisions

- Theme follows the OS preference by default (recommended in the handoff).
- The editorial serif stays system Georgia; no webfont is loaded.
- The Humane variable TTF was not converted to woff2: no converter was available and static
  weights would lose the variable axis. Follow-up.
- Client-side email failures send no analytics event. The backend enum has no `email` category
  and this change does not touch the backend contract.
- The shared `Button`/`Input` focus ring is unchanged (app-wide blast radius).
- Server/client component split of `page.tsx` was not attempted (optional, larger refactor).

## Verification

Passed: `vitest` landing + contexts; `make verify-frontend-ci` through the pre-push hook;
`landing-page.spec.ts` (35 tests, public-preview mode); `mvp-smoke.spec.ts` (35 tests).
Not run: full six-viewport light/dark screenshot comparison against the review images
(375, 1024, 1440 light checked by eye).
