import { buildLlmsTxt } from '@/lib/seo'
import { getConfiguredAppOrigin } from '@/lib/url'

export function GET() {
  return new Response(buildLlmsTxt(getConfiguredAppOrigin()), {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  })
}
