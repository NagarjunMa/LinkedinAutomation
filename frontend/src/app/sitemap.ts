import { MetadataRoute } from 'next'

import { PAGE_DATES } from '@/lib/seo'
import { getConfiguredAppOrigin } from '@/lib/url'

// Dates are maintained constants (see PAGE_DATES), never "now", so crawlers
// only see a change when the content changes.
export default function sitemap(): MetadataRoute.Sitemap {
  const baseUrl = getConfiguredAppOrigin()

  return [
    {
      url: baseUrl,
      lastModified: PAGE_DATES.home,
      changeFrequency: 'weekly',
      priority: 1,
    },
    {
      url: `${baseUrl}/privacy-policy`,
      lastModified: PAGE_DATES.privacy,
      changeFrequency: 'monthly',
      priority: 0.5,
    },
    {
      url: `${baseUrl}/terms`,
      lastModified: PAGE_DATES.terms,
      changeFrequency: 'monthly',
      priority: 0.5,
    },
  ]
}
