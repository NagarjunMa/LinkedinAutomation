import { normalizeAppOrigin } from '../../scripts/assert-site-origin.mjs'

const LOCAL_APP_ORIGIN = 'http://localhost:3000'

export { normalizeAppOrigin }

export function getConfiguredAppOrigin(fallback?: string | null): string {
  return (
    normalizeAppOrigin(process.env.NEXT_PUBLIC_FRONTEND_URL) ??
    normalizeAppOrigin(process.env.NEXT_PUBLIC_SITE_URL) ??
    normalizeAppOrigin(fallback) ??
    LOCAL_APP_ORIGIN
  )
}

export function getBrowserAppOrigin(): string {
  const browserOrigin = typeof window !== 'undefined' ? window.location.origin : undefined

  if (process.env.NODE_ENV !== 'production') {
    return normalizeAppOrigin(browserOrigin) ?? getConfiguredAppOrigin(LOCAL_APP_ORIGIN)
  }

  return getConfiguredAppOrigin(browserOrigin)
}
