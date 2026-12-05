import { ogUrl } from '@/lib/og-preview'
import type { Metadata, Viewport } from 'next'
import { Public_Sans, Newsreader } from 'next/font/google'
import './globals.css'
import { Analytics } from '@vercel/analytics/react'
import { Nav } from '@/components/nav'
import { Footer } from '@/components/footer'
import { jsonLd } from '@/lib/utils'

// Brand type (owner pick, 2026-12-05): Newsreader for headings, Public Sans for
// body + UI + codes (tabular figures). latin-ext for ă â î ș ț.
const bodySans = Public_Sans({
  subsets: ['latin', 'latin-ext'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-sans',
  display: 'swap',
})

const headSerif = Newsreader({
  subsets: ['latin', 'latin-ext'],
  weight: ['400', '500', '600'],
  variable: '--font-serif',
  display: 'swap',
})

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? 'https://la-butoane.ro'

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  // per-page canonical on the real domain — the votro-beta.vercel.app mirror
  // serves identical content and would otherwise split indexing
  alternates: { canonical: './' },
  title: {
    default: 'LaButoane: cum votează deputații și senatorii',
    template: '%s | LaButoane',
  },
  description:
    'Cum votează fiecare deputat și senator: voturi, absențe și devieri de la linia de partid. Date oficiale de pe cdep.ro și senat.ro, actualizate zilnic.',
  openGraph: {
    siteName: 'LaButoane',
    locale: 'ro_RO',
    type: 'website',
    // pages without their own preview get the home card (app/api/og/page)
    images: [{ url: ogUrl('page', { t: 'home' }), width: 1200, height: 630, alt: 'LaButoane' }],
  },
  twitter: {
    card: 'summary_large_image',
    images: [ogUrl('page', { t: 'home' })],
  },
  manifest: '/manifest.json',
  // Google Search Console: set NEXT_PUBLIC_GSC_VERIFICATION to the token from
  // the "HTML tag" verification method → renders <meta name="google-site-verification">
  ...(process.env.NEXT_PUBLIC_GSC_VERIFICATION
    ? { verification: { google: process.env.NEXT_PUBLIC_GSC_VERIFICATION } }
    : {}),
  icons: {
    icon: [
      { url: '/glyph.svg', type: 'image/svg+xml' },
      { url: '/icons/icon-192.png', type: 'image/png' },
    ],
    apple: '/icons/icon-192.png',
  },
}

// themeColor: mobile browser chrome. Matches manifest.json (#111111) so the
// address bar is consistent whether the site is browsed or installed as a PWA.
export const viewport: Viewport = {
  themeColor: '#111111',
}

// Sitelinks search box + site identity for Google
const SITE_LD = {
  '@context': 'https://schema.org',
  '@type': 'WebSite',
  name: 'LaButoane',
  alternateName: ['La Butoane', 'la-butoane.ro'],
  url: SITE_URL,
  description: 'Cum votează Parlamentul României: voturi, absențe, devieri de la linia de partid.',
  inLanguage: 'ro',
  potentialAction: {
    '@type': 'SearchAction',
    target: { '@type': 'EntryPoint', urlTemplate: `${SITE_URL}/cautare?q={search_term_string}` },
    'query-input': 'required name=search_term_string',
  },
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ro" className={`${bodySans.variable} ${headSerif.variable}`} suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://zmxewrkykbxawfhzxbni.supabase.co" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(SITE_LD) }} />
      </head>
      <body className="flex flex-col min-h-screen">
        <Nav />
        <main className="flex-1 max-w-[1280px] w-full mx-auto px-4 sm:px-8 lg:px-14 pt-6 sm:pt-8 pb-16">{children}</main>
        <Footer />
        {/* Vercel Analytics only reports on the *.vercel.app mirror. Production
            (la-butoane.ro) is served by Cloudflare, so it gets Cloudflare Web
            Analytics instead — privacy-first, no cookies, no consent banner.
            Set NEXT_PUBLIC_CF_BEACON_TOKEN to the token from the CF dashboard. */}
        <Analytics />
        {process.env.NEXT_PUBLIC_CF_BEACON_TOKEN ? (
          <script
            defer
            src="https://static.cloudflareinsights.com/beacon.min.js"
            data-cf-beacon={JSON.stringify({ token: process.env.NEXT_PUBLIC_CF_BEACON_TOKEN })}
          />
        ) : null}
      </body>
    </html>
  )
}
