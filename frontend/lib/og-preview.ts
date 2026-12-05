import type { Metadata } from 'next'
import { CARD_V } from '@/lib/ig-carousel'

// Per-page link previews (app/api/og/*preview, app/api/og/page). Absolute URLs
// (crawlers don't resolve relative og:image reliably) and &v=CARD_V so a design
// change refreshes the edge cache and the platforms' caches.

const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? 'https://la-butoane.ro'

export function ogUrl(route: string, params: Record<string, string>): string {
  return `${SITE}/api/og/${route}?${new URLSearchParams({ ...params, v: CARD_V })}`
}

/** openGraph + twitter blocks for a page. A page's openGraph replaces the
 *  layout's whole object, so siteName/locale/type are repeated here. */
export function previewMeta(image: string, title?: string, description?: string): Pick<Metadata, 'openGraph' | 'twitter'> {
  const td = { ...(title ? { title } : {}), ...(description ? { description } : {}) }
  return {
    openGraph: { siteName: 'LaButoane', locale: 'ro_RO', type: 'website', ...td, images: [{ url: image, width: 1200, height: 630, alt: title ?? 'LaButoane' }] },
    twitter: { card: 'summary_large_image', ...td, images: [image] },
  }
}

/** Static / list pages: /api/og/page?t=<key>. */
export function pageMeta(key: string, title?: string, description?: string): Pick<Metadata, 'openGraph' | 'twitter'> {
  return previewMeta(ogUrl('page', { t: key }), title, description)
}
