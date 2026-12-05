// 1080×1350 (4:5) law carousel slide «Inițiată de» (design B, picked 2026-12-05):
// who proposed the law. MPs → every party that signed, big, in its own colour,
// with how many signed; the type size shrinks so all parties always fit (at most
// 11 groups). Government / citizens → one big line. Category-colour rail on the
// left like the other white slides.
// Type: two sizes (the «Propusă de …» line, the party rows) and two text colours
// (ink, each party's own) — owner, 2026-12-05: fewer font colours and sizes.

import { C, F, GUTTER, CardHeader, CardFooter } from './kit'
import { inkOnWhite } from '@/lib/utils'
import { categoryColor } from '@/lib/category-colors'

export interface InitiatorCardData {
  lawCode: string
  category: string | null
  /** «Guvernul României» / «Inițiativă cetățenească»; for MPs the parties carry the slide */
  lead: string
  /** one sentence under the lead (Government, citizens) */
  sub: string | null
  parties: { name: string; color: string; count: number }[]
  /** short law title on top, so the card stands alone when shared from the site */
  title?: string | null
  /** the law's road so far, one line per step, at the bottom (fills the card) */
  journey?: { label: string; text: string; right?: string; color: string }[]
  /** the signatories by name (site share version) */
  people?: string[]
  /** what the law does, one or two sentences (site share, Government/citizens) */
  about?: string | null
}

const LINE = 40

/** Type size and row padding so n party rows fill ~900px without overflowing. */
function sizes(n: number): { font: number; pad: number } {
  if (n <= 2) return { font: 96, pad: 18 }
  if (n <= 3) return { font: 84, pad: 16 }
  if (n <= 5) return { font: 68, pad: 12 }
  if (n <= 7) return { font: 56, pad: 9 }
  if (n <= 9) return { font: 46, pad: 7 }
  return { font: 40, pad: 5 }
}

function parlamentari(n: number): string {
  const r = n % 100
  return n === 1 ? '1 parlamentar' : `${n} ${r === 0 && n >= 100 || r >= 20 ? 'de ' : ''}parlamentari`
}

export function InitiatorCard({ data }: { data: InitiatorCardData }) {
  const total = data.parties.reduce((a, p) => a + p.count, 0)
  const journey = data.journey ?? []
  const extra = (data.title ? 1 : 0) + (journey.length ? 1 : 0)
  const base = sizes(data.parties.length)
  // title + road take ~400px: the party rows shrink to keep everything on the card
  const k = extra === 2 ? 0.7 : extra === 1 ? 0.85 : 1
  const font = Math.round(base.font * k), pad = Math.round(base.pad * k)
  return (
    <div style={{ display: 'flex', flexDirection: 'column', width: 1080, height: 1350, background: C.bg, fontFamily: F.sans }}>
      <CardHeader kicker={`${data.lawCode}${data.category ? ` · ${data.category}` : ''}`} right="inițiată de" />
      {data.title ? (
        <div style={{ display: 'flex', fontFamily: F.display, fontSize: data.title.length > 80 ? 44 : 52, lineHeight: 1.1, color: C.ink, margin: `36px ${GUTTER}px 0` }}>{data.title}</div>
      ) : null}
      <div style={{ display: 'flex', flexDirection: 'column', flexGrow: 1, justifyContent: 'center', margin: `${data.title ? 32 : 44}px ${GUTTER}px`, paddingLeft: 34, borderLeftWidth: 8, borderLeftStyle: 'solid', borderLeftColor: categoryColor(data.category) ?? '#525252' }}>
        {data.parties.length === 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', fontSize: LINE, color: C.ink }}>Propusă de</div>
            <div style={{ display: 'flex', fontFamily: F.display, fontSize: 96, lineHeight: 1.02, color: C.ink, marginTop: 10 }}>{data.lead}</div>
            {data.sub ? <div style={{ display: 'flex', fontSize: LINE, lineHeight: 1.3, color: C.ink, marginTop: 24 }}>{data.sub}</div> : null}
            {data.about ? (
              <div style={{ display: 'flex', flexDirection: 'column', marginTop: 40, paddingTop: 26, borderTopWidth: 1, borderTopStyle: 'solid', borderTopColor: C.hair }}>
                <div style={{ display: 'flex', fontSize: 28, fontWeight: 700, color: C.ink }}>Ce face legea</div>
                <div style={{ display: 'flex', fontSize: 32, lineHeight: 1.35, color: C.ink, marginTop: 10 }}>{data.about}</div>
              </div>
            ) : null}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', fontSize: LINE, color: C.ink, marginBottom: 30 }}>{`Propusă de ${parlamentari(total)}`}</div>
            {(data.people?.length ? data.parties.slice(0, 6) : data.parties).map(p => (
              <div key={p.name} style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', paddingTop: pad, paddingBottom: pad, borderTopWidth: 1, borderTopStyle: 'solid', borderTopColor: C.hair }}>
                <div style={{ display: 'flex', fontFamily: F.display, fontSize: font, lineHeight: 1, color: inkOnWhite(p.color) }}>{p.name}</div>
                <div style={{ display: 'flex', fontFamily: F.display, fontSize: font, lineHeight: 1, color: inkOnWhite(p.color) }}>{p.count}</div>
              </div>
            ))}
            {data.people?.length ? (() => {
              const shown = data.people.slice(0, 36), rest = data.people.length - shown.length
              return (
                <div style={{ display: 'flex', flexWrap: 'wrap', fontSize: data.people.length > 20 ? 24 : 28, lineHeight: 1.4, color: C.ink, marginTop: 18 }}>
                  {`${shown.join(', ')}${rest > 0 ? ` și încă ${rest}` : ''}`}
                </div>
              )
            })() : null}
          </div>
        )}
      </div>
      {journey.length ? (
        <div style={{ display: 'flex', flexDirection: 'column', margin: `0 ${GUTTER}px 28px` }}>
          {journey.map(j => (
            <div key={j.label} style={{ display: 'flex', alignItems: 'baseline', paddingTop: 10, paddingBottom: 10, borderTopWidth: 1, borderTopStyle: 'solid', borderTopColor: C.hair, fontSize: 28 }}>
              <div style={{ display: 'flex', width: 210, flexShrink: 0, fontWeight: 700, color: C.ink }}>{j.label}</div>
              <div style={{ display: 'flex', flexGrow: 1, fontWeight: 600, color: j.color }}>{j.text}</div>
              {j.right ? <div style={{ display: 'flex', flexShrink: 0, color: C.ink }}>{j.right}</div> : null}
            </div>
          ))}
        </div>
      ) : null}
      <CardFooter />
    </div>
  )
}
