import { PrivacyPolicyContent } from './privacy-policy-content'
import { buildPageMetadata } from '@/lib/seo'

export const metadata = buildPageMetadata({
  path: '/privacy-policy',
  title: 'Privacy Policy',
  description:
    'How PrismPro handles waitlist data during the private preview: what we collect, why, retention, and how to request access or deletion.',
})

export default function PrivacyPolicyPage() {
  return <PrivacyPolicyContent />
}
