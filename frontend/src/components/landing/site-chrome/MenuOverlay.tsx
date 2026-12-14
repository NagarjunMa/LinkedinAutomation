"use client"

import * as Dialog from '@radix-ui/react-dialog'
import { motion } from 'framer-motion'
import { ArrowRight } from 'lucide-react'
import Link from 'next/link'
import type React from 'react'
import { useState } from 'react'

import { useHydratedReducedMotion } from '@/hooks/use-hydrated-reduced-motion'

import { LANDING_SECTIONS, type LandingSectionId } from '../landing-sections'

import { SITE_CONTAINER } from './site-width'
import {
  CONTACT_EMAIL,
  EARLY_ACCESS_HREF,
  LEGAL_LINKS,
  PRIMARY_LINKS,
  RESOURCE_LINKS,
} from './site-links'

const EASE = [0.22, 1, 0.36, 1] as const
const RULE = 'border-dashed border-foreground/20'
const HEADLINE_WEIGHT = { fontWeight: 700, fontVariationSettings: '"wght" 700' } as const

export type NavigateHandler = (href: string, event: React.MouseEvent<HTMLAnchorElement>) => void

type MenuOverlayProps = {
  bar: React.ReactNode
  onNavigate: NavigateHandler
  onCloseAutoFocus: (event: Event) => void
}

export function MenuOverlay({ bar, onNavigate, onCloseAutoFocus }: MenuOverlayProps) {
  const reduceMotion = useHydratedReducedMotion()
  // Section shown in the side panel while its link is hovered or focused; null shows the default.
  const [preview, setPreview] = useState<LandingSectionId | null>(null)
  const section = preview ? LANDING_SECTIONS[preview] : null

  const enter = (rotate: number, delay: number) =>
    reduceMotion
      ? // Reduced motion: show the menu at once, with no animation to run or cancel.
        { initial: false as const }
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
        className="fixed inset-0 z-[110] overflow-y-auto overflow-x-hidden bg-background focus:outline-none"
      >
        <Dialog.Title className="sr-only">Site menu</Dialog.Title>

        <div className="sticky top-0 z-10 bg-background pt-4 sm:pt-6 lg:pt-12">
          <div className={SITE_CONTAINER}>{bar}</div>
        </div>

        <div className={`relative mt-2 pb-8 ${SITE_CONTAINER} lg:min-h-[calc(100vh-8rem)]`}>
          <motion.nav
            aria-label="Site"
            {...enter(-4, 0)}
            className={`flex flex-col border bg-background lg:min-h-[calc(100vh-10rem)] lg:w-3/4 ${RULE}`}
          >
            <ul onMouseLeave={() => setPreview(null)}>
              {PRIMARY_LINKS.map((link) => (
                <li key={link.href} className={`border-b ${RULE}`}>
                  <Link
                    href={link.href}
                    onClick={(event) => onNavigate(link.href, event)}
                    onMouseEnter={() => setPreview(link.section ?? null)}
                    onFocus={() => setPreview(link.section ?? null)}
                    className="flex min-h-[4.5rem] items-center px-4 text-[24px] font-bold uppercase tracking-[0.01em] text-foreground transition-[padding,text-decoration-color] underline decoration-transparent decoration-2 underline-offset-8 hover:pl-6 hover:decoration-foreground sm:hover:pl-8 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-foreground focus-visible:pl-6 focus-visible:decoration-foreground sm:px-6 sm:focus-visible:pl-8 lg:min-h-[6.5rem]"
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>

            {/* At lg the side panel overlays the right third of this column; keep the links clear of it. */}
            <div className="mt-auto lg:w-2/3">
              <ul className={`flex flex-wrap gap-x-6 gap-y-1 px-4 py-3 sm:px-6 lg:border-t ${RULE}`}>
                {[...RESOURCE_LINKS, ...LEGAL_LINKS].map((link) => (
                  <li key={link.href}>
                    <Link
                      href={link.href}
                      onClick={(event) => onNavigate(link.href, event)}
                      onFocus={() => setPreview(null)}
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
                  onFocus={() => setPreview(null)}
                  className="inline-flex min-h-11 items-center text-[12px] font-semibold uppercase text-foreground/75 transition-colors hover:text-foreground"
                >
                  {CONTACT_EMAIL}
                </a>
              </p>
            </div>
          </motion.nav>

          <motion.aside
            aria-label="Section preview"
            {...enter(4, 0.06)}
            className="mt-4 flex flex-col bg-muted text-foreground p-4 sm:p-6 lg:p-8 lg:absolute lg:bottom-8 lg:right-0 lg:top-[30%] lg:mt-0 lg:w-1/2"
          >
            <div key={preview ?? 'default'} className="site-menu-preview hidden border-t lg:block border-foreground/30 pt-6">
              {section ? (
                <>
                  <p className="mb-4 text-[11px] font-semibold uppercase tracking-[0.2em] text-foreground/70">
                    {section.number} / {section.label}
                  </p>
                  <p
                    className="font-humane uppercase leading-[0.9] text-foreground text-[48px] sm:text-[64px] lg:text-[clamp(56px,5vw,96px)]"
                    style={HEADLINE_WEIGHT}
                  >
                    {section.lead} {section.emphasis}
                  </p>
                  <p className="mt-5 max-w-md text-[15px] leading-relaxed text-foreground/75">{section.subtitle}</p>
                </>
              ) : (
                <p
                  className="font-humane uppercase leading-[0.9] text-foreground text-[64px] sm:text-[88px] lg:text-[clamp(72px,7vw,128px)]"
                  style={HEADLINE_WEIGHT}
                >
                  Make the work behind your resume visible.
                </p>
              )}
            </div>
            <Link
              href={EARLY_ACCESS_HREF}
              onClick={(event) => onNavigate(EARLY_ACCESS_HREF, event)}
              className="flex min-h-14 items-center justify-between border border-foreground/30 px-5 text-[12px] font-semibold uppercase text-foreground transition-colors hover:border-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground lg:mt-auto"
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
