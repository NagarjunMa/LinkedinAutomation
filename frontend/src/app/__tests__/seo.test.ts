import type { Metadata } from 'next'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { FAQS } from '@/components/landing/landing-faq'
import { buildLandingJsonLd, serializeJsonLd } from '@/lib/seo'

vi.mock('next/headers', () => ({ headers: async () => new Headers() }))
vi.mock('@/components/landing/LandingPage', () => ({ LandingPage: () => null }))
vi.mock('../privacy-policy/privacy-policy-content', () => ({ PrivacyPolicyContent: () => null }))

const ORIGIN = 'https://www.prismpro.live'

function canonicalOf(meta: Metadata) {
  return meta.alternates?.canonical
}

describe('per-page metadata', () => {
  it('each public page declares its own canonical and og:url', async () => {
    const home = (await import('../page')).metadata
    const privacy = (await import('../privacy-policy/page')).metadata
    const terms = (await import('../terms/page')).metadata

    expect(canonicalOf(home)).toBe('/')
    expect(canonicalOf(privacy)).toBe('/privacy-policy')
    expect(canonicalOf(terms)).toBe('/terms')
    expect(privacy.openGraph?.url).toBe('/privacy-policy')
    expect(terms.openGraph?.url).toBe('/terms')
    expect(privacy.description).toMatch(/waitlist data/)
    expect(terms.description).not.toBe(home.description)
    expect(privacy.twitter?.title).toBe('Privacy Policy | PrismPro')
    expect(terms.twitter?.description).toBe(terms.description)
  })

  it('root layout sets no canonical, og:url or robots that child pages would inherit', async () => {
    vi.doMock('next/font/local', () => ({ default: () => ({ variable: '' }) }))
    vi.doMock('geist/font/sans', () => ({ GeistSans: { variable: '' } }))
    vi.doMock('geist/font/mono', () => ({ GeistMono: { variable: '' } }))
    const { metadata } = await import('../layout')
    expect(metadata.alternates?.canonical).toBeUndefined()
    expect(metadata.openGraph?.url).toBeUndefined()
    expect(metadata.robots).toBeUndefined()
  })
})

describe('landing JSON-LD', () => {
  const graph = buildLandingJsonLd(ORIGIN)['@graph']
  const byType = (t: string) => graph.find((n) => n['@type'] === t) as Record<string, unknown>

  it('round-trips as JSON and contains the expected entities', () => {
    const parsed = JSON.parse(serializeJsonLd(buildLandingJsonLd(ORIGIN)))
    expect(parsed['@graph'].map((n: { '@type': string }) => n['@type'])).toEqual([
      'Organization',
      'WebSite',
      'SoftwareApplication',
      'FAQPage',
    ])
    expect(byType('Organization')['@id']).toBe(`${ORIGIN}/#org`)
    expect(byType('WebSite').dateModified).toBe('2026-12-13')
  })

  it('FAQPage entries equal landing-faq.ts', () => {
    const entities = byType('FAQPage').mainEntity as {
      name: string
      acceptedAnswer: { text: string }
    }[]
    expect(entities.map((e) => [e.name, e.acceptedAnswer.text])).toEqual(FAQS.map(({ q, a }) => [q, a]))
  })

  it('never invents offers, ratings, reviews or social profiles', () => {
    const json = JSON.stringify(graph)
    expect(json).not.toMatch(/"offers"|aggregateRating|"review"|"price"/)
    expect(byType('Organization').sameAs).toEqual([])
  })

  it('escapes < so content cannot close the script tag', () => {
    expect(serializeJsonLd({ a: '</script>' })).not.toContain('<')
  })
})

describe('sitemap, robots, llms.txt', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_FRONTEND_URL', ORIGIN)
  })

  it('sitemap lastModified is stable across calls', async () => {
    const sitemap = (await import('../sitemap')).default
    const first = sitemap()
    await new Promise((r) => setTimeout(r, 5))
    expect(sitemap()).toEqual(first)
    expect(first.map((e) => e.url)).toEqual([ORIGIN, `${ORIGIN}/privacy-policy`, `${ORIGIN}/terms`])
    expect(first.map((e) => e.lastModified)).toEqual(['2026-12-13', '2026-09-06', '2026-09-06'])
  })

  it('robots points at the https sitemap and keeps private routes disallowed', async () => {
    const robots = (await import('../robots')).default()
    expect(robots.sitemap).toBe(`${ORIGIN}/sitemap.xml`)
    const rule = Array.isArray(robots.rules) ? robots.rules[0] : robots.rules
    expect(rule.disallow).toEqual(expect.arrayContaining(['/dashboard', '/login', '/docs', '/api/']))
  })

  it('llms.txt is text/plain and links the public pages', async () => {
    const res = (await import('../llms.txt/route')).GET()
    expect(res.headers.get('content-type')).toMatch(/^text\/plain/)
    const body = await res.text()
    for (const path of ['/', '/#faq', '/privacy-policy', '/terms']) {
      expect(body).toContain(`(${ORIGIN}${path})`)
    }
    expect(body).toMatch(/private preview/i)
    expect(body).toMatch(/Invent metrics/)
  })
})
