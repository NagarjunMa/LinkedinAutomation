import type { Metadata } from 'next'

import { FAQS } from '@/components/landing/landing-faq'
import { LEGAL_UPDATED } from '@/lib/legal-dates'

export const SITE_NAME = 'PrismPro'
export const SITE_ALTERNATE_NAME = 'Prism Pro'
export const SUPPORT_EMAIL = 'support@prismpro.live'

/** Quotable definition, kept in sync with the hero paragraph. */
export const SITE_DEFINITION =
  'PrismPro is the career-evidence coach for technical candidates. It uncovers the work your resume and LinkedIn miss, lets you verify every fact, and prepares role-aligned career material without inventing experience.'

/**
 * Stable, maintained dates used by the sitemap and structured data.
 * Bump `home` in any PR that materially changes landing copy.
 */
export const PAGE_DATES = {
  home: '2026-12-13',
  privacy: LEGAL_UPDATED.iso,
  terms: LEGAL_UPDATED.iso,
} as const

export const ROBOTS: NonNullable<Metadata['robots']> = {
  index: true,
  follow: true,
  googleBot: {
    index: true,
    follow: true,
    'max-video-preview': -1,
    'max-image-preview': 'large',
    'max-snippet': -1,
  },
}

interface PageMetadataInput {
  path: string
  title: string
  description: string
  /** Use the full title without the "| PrismPro" template. */
  absoluteTitle?: boolean
  openGraphTitle?: string
}

/** Per-page metadata: own canonical, og:url and robots. Never inherits the homepage's. */
export function buildPageMetadata({
  path,
  title,
  description,
  absoluteTitle = false,
  openGraphTitle,
}: PageMetadataInput): Metadata {
  const socialTitle = openGraphTitle ?? (absoluteTitle ? title : `${title} | ${SITE_NAME}`)

  return {
    title: absoluteTitle ? { absolute: title } : title,
    description,
    alternates: { canonical: path },
    robots: ROBOTS,
    openGraph: {
      type: 'website',
      locale: 'en_US',
      url: path,
      title: socialTitle,
      description,
      siteName: SITE_NAME,
      images: [
        {
          url: '/opengraph-image',
          width: 1200,
          height: 630,
          alt: 'PrismPro — Make the work behind your resume visible',
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: socialTitle,
      description,
      images: ['/opengraph-image'],
    },
  }
}

/**
 * Homepage structured data. No offers, prices, ratings or reviews exist before
 * launch; `sameAs` stays empty until real profiles are provided.
 */
export function buildLandingJsonLd(origin: string) {
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': `${origin}/#org`,
        name: SITE_NAME,
        alternateName: SITE_ALTERNATE_NAME,
        url: origin,
        email: SUPPORT_EMAIL,
        logo: `${origin}/icon.png`,
        sameAs: [] as string[],
      },
      {
        '@type': 'WebSite',
        '@id': `${origin}/#website`,
        url: origin,
        name: SITE_NAME,
        publisher: { '@id': `${origin}/#org` },
        inLanguage: 'en',
        dateModified: PAGE_DATES.home,
      },
      {
        '@type': 'SoftwareApplication',
        name: SITE_NAME,
        applicationCategory: 'BusinessApplication',
        applicationSubCategory: 'Career development',
        operatingSystem: 'Web',
        description: SITE_DEFINITION,
        publisher: { '@id': `${origin}/#org` },
      },
      {
        '@type': 'FAQPage',
        mainEntity: FAQS.map(({ q, a }) => ({
          '@type': 'Question',
          name: q,
          acceptedAnswer: { '@type': 'Answer', text: a },
        })),
      },
    ],
  }
}

/** JSON for an inline <script>: escape "<" so content cannot close the tag. */
export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c')
}

export function buildLlmsTxt(origin: string): string {
  return `# ${SITE_NAME}

> ${SITE_DEFINITION}

Status: private preview in development. Public account creation and dashboard access are closed; the only action available is joining the early-access waitlist on the homepage.

## Pages

- [Home](${origin}/): what PrismPro is becoming and how to join the private preview
- [FAQ](${origin}/#faq): ${FAQS.length} answers about scope, audience, resumes, LinkedIn review and outcomes
- [Privacy Policy](${origin}/privacy-policy): how waitlist data is handled
- [Terms of Service](${origin}/terms): terms for the preview website and waitlist

## What PrismPro will not do

- Invent metrics, technologies, employers, ownership, or outcomes.
- Ask for LinkedIn credentials, scrape a live profile, or publish changes.
- Reduce your career to an unexplained resume or ATS success score.
- Promise profile views, interviews, offers, or employment outcomes.

## Contact

${SUPPORT_EMAIL}
`
}
