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
