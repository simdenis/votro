// 1200×630 link previews (og:image / twitter:image), one per page type, in the
// card language: one solid colour full bleed, text picked for contrast, the
// lockup top right, a solid result block at the bottom when there is one.
// Kept deliberately cheap to render: no hemicycles, no SVG charts (CF Free
// kills renders over ~10ms CPU). Satori: inline styles, flex on every box.
import { ImageResponse } from 'next/og'
import type { ReactNode } from 'react'
import { getCardFonts } from '@/lib/og-fonts'
import { textOn } from '@/lib/on-color'
import { Glyph, F } from '@/components/cards/kit'

export const W = 1200
export const H = 630
const PAD = 64

const U = process.env.NEXT_PUBLIC_SUPABASE_URL!
const K = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
const SB = { apikey: K, Authorization: `Bearer ${K}` }

/** PostgREST GET, null on any failure (a preview must never 500). */
export const sbGet = <T,>(path: string): Promise<T | null> =>
  fetch(`${U}/rest/v1/${path}`, { headers: SB }).then(r => (r.ok ? r.json() : null)).catch(() => null)

/** Exact row count of a filtered table, null on failure. */
export async function sbCount(path: string): Promise<number | null> {
  try {
    const r = await fetch(`${U}/rest/v1/${path}${path.includes('?') ? '&' : '?'}limit=1`, { headers: { ...SB, Prefer: 'count=exact' } })
    const n = Number(r.headers.get('content-range')?.split('/')[1])
    return Number.isFinite(n) ? n : null
  } catch {
    return null
  }
}

/** A scrape_meta snapshot (written daily on the VPS), parsed. */
export async function snapshot<T>(key: string): Promise<T | null> {
  const rows = await sbGet<{ value: string }[]>(`scrape_meta?key=eq.${key}&select=value&limit=1`)
  try { return rows?.[0]?.value ? (JSON.parse(rows[0].value) as T) : null } catch { return null }
}

/** «20 de legi», «3 legi»: Romanian puts «de» after 20+ (and round hundreds). */
export function deN(n: number, one: string, many: string): string {
  if (n === 1) return `1 ${one}`
  const r = n % 100
  return `${n} ${n >= 20 && (r === 0 || r >= 20) ? 'de ' : ''}${many}`
}

export function Mark({ color }: { color: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 13 }}>
      <Glyph size={40} />
      <div style={{ display: 'flex', alignItems: 'baseline', fontFamily: F.sans, fontSize: 31, letterSpacing: '-0.015em', color }}>
        <span style={{ fontWeight: 400 }}>La</span><span style={{ fontWeight: 700 }}>Butoane</span>
      </div>
    </div>
  )
}

/** Title size that keeps a short title to about three lines at the given width. */
export function titleSize(s: string, big = 64): number {
  const n = s.length
  return n <= 34 ? big : n <= 60 ? Math.round(big * 0.84) : n <= 95 ? Math.round(big * 0.7) : Math.round(big * 0.6)
}

export interface FrameProps {
  bg: string
  /** small line top left: category · code, chamber · county … */
  kicker?: string
  children: ReactNode
  /** solid block along the bottom (result) */
  band?: { bg: string; left: string; right?: string }
}

export async function preview({ bg, kicker, children, band }: FrameProps): Promise<ImageResponse> {
  const fg = textOn(bg)
  const fonts = await getCardFonts()
  const bandFg = band ? textOn(band.bg) : fg
  return new ImageResponse(
    (
      <div style={{ width: W, height: H, display: 'flex', flexDirection: 'column', background: bg, color: fg, fontFamily: F.sans }}>
        <div style={{ display: 'flex', flexDirection: 'column', flex: 1, padding: `52px ${PAD}px ${band ? 40 : 52}px` }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 32 }}>
            <div style={{ display: 'flex', fontSize: 27, fontWeight: 600 }}>{kicker ?? ''}</div>
            <Mark color={fg} />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', flex: 1, justifyContent: 'center' }}>{children}</div>
        </div>
        {band && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 32, background: band.bg, color: bandFg, padding: `0 ${PAD}px`, height: 108 }}>
            <div style={{ display: 'flex', fontSize: 34, fontWeight: 700 }}>{band.left}</div>
            {band.right && <div style={{ display: 'flex', fontSize: 34, fontWeight: 700 }}>{band.right}</div>}
          </div>
        )}
      </div>
    ),
    { width: W, height: H, fonts },
  )
}

/** Big number over its label, for the profile / party / tacit previews. */
export function Stat({ n, label, size = 112 }: { n: string; label: string; size?: number }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column' }}>
      <div style={{ display: 'flex', fontFamily: F.display, fontSize: size, lineHeight: 1 }}>{n}</div>
      <div style={{ display: 'flex', fontSize: 28, fontWeight: 500, marginTop: 12 }}>{label}</div>
    </div>
  )
}

export function Title({ text, size }: { text: string; size?: number }) {
  return <div style={{ display: 'flex', fontFamily: F.display, fontSize: size ?? titleSize(text), lineHeight: 1.1, letterSpacing: '-0.01em' }}>{text}</div>
}

/** Brand fallback when the id doesn't resolve. */
export function fallback(): Promise<ImageResponse> {
  return preview({ bg: '#171A1F', children: <Title text="Cum votează deputații și senatorii" size={72} /> })
}
