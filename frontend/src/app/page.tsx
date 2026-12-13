import { headers } from 'next/headers'

import { LandingPage } from '@/components/landing/LandingPage'
import { getConfiguredAppOrigin } from '@/lib/url'
import { buildLandingJsonLd, buildPageMetadata, serializeJsonLd } from '@/lib/seo'

export const metadata = buildPageMetadata({
  path: '/',
  title: 'PrismPro — Career Evidence Coach for Technical Candidates',
  absoluteTitle: true,
  description:
    'Uncover the work your resume and LinkedIn miss. PrismPro turns confirmed career evidence into truthful, role-aligned application and interview material.',
  openGraphTitle: 'Make the Work Behind Your Resume Visible | PrismPro',
})

export default async function Page() {
  const nonce = (await headers()).get('x-nonce') ?? undefined

  return (
    <>
      <script
        id="prismpro-structured-data"
        nonce={nonce}
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd(buildLandingJsonLd(getConfiguredAppOrigin())),
        }}
      />
      <LandingPage />
    </>
  )
}
