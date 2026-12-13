/**
 * Single source of truth for parsing the public site origin. `src/lib/url.ts`
 * re-exports `normalizeAppOrigin`, so the build guard and the runtime agree.
 */

/**
 * @param {string | null | undefined} value
 * @returns {string | null}
 */
export function normalizeAppOrigin(value) {
  const raw = value?.trim()
  if (!raw) return null

  // Any other explicit scheme (ftp://, javascript:// ...) is invalid, not a hostname.
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) && !/^https?:\/\//i.test(raw)) return null

  const withProtocol = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`

  try {
    const url = new URL(withProtocol)

    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return null
    }

    const path = url.pathname === '/' ? '' : url.pathname.replace(/\/+$/, '')
    return `${url.origin}${path}`
  } catch {
    return null
  }
}

/**
 * Production builds must know the public https origin. Without it canonical,
 * og:url, JSON-LD, robots `Sitemap:` and sitemap `<loc>` silently fall back to
 * http://localhost:3000.
 *
 * @param {Record<string, string | undefined>} env
 * @returns {string} the validated origin
 */
export function assertProductionSiteOrigin(env = process.env) {
  const origin = normalizeAppOrigin(env.NEXT_PUBLIC_FRONTEND_URL) ?? normalizeAppOrigin(env.NEXT_PUBLIC_SITE_URL)
  const url = origin ? new URL(origin) : null
  const local = url && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (!url || url.protocol !== 'https:' || local) {
    throw new Error(
      'Production build requires NEXT_PUBLIC_FRONTEND_URL (or NEXT_PUBLIC_SITE_URL) ' +
        'to be a public https origin, e.g. https://www.prismpro.live. ' +
        `Received: ${origin ?? 'nothing usable'}.`,
    )
  }
  return origin
}
