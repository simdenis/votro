// 1080×1350 (4:5) law carousel slide «Inițiată de» (design B, picked 2026-12-05):
// who proposed the law. MPs → every party that signed, big, in its own colour,
// with how many signed; the type size shrinks so all parties always fit (at most
// 11 groups). Government / citizens → one big line. Category-colour rail on the
// left like the other white slides.
// Type: two sizes (the «Propusă de …» line, the party rows) and two text colours
// (ink, each party's own) — owner, 2026-12-05: fewer font colours and sizes.

import { C, F, GUTTER, CardHeader, CardFooter } from './kit'
import { inkOnWhite } from '@/lib/utils'
import { coverColor } from '@/lib/category-colors'

export interface InitiatorCardData {
  lawCode: string
  category: string | null
  /** «Guvernul României» / «Inițiativă cetățenească»; for MPs the parties carry the slide */
  lead: string
  /** one sentence under the lead (Government, citizens) */
  sub: string | null
  parties: { name: string; color: string; count: number }[]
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
  const { font, pad } = sizes(data.parties.length)
  return (
    <div style={{ display: 'flex', flexDirection: 'column', width: 1080, height: 1350, background: C.bg, fontFamily: F.sans }}>
      <CardHeader kicker={`${data.lawCode}${data.category ? ` · ${data.category}` : ''}`} right="inițiată de" />
      <div style={{ display: 'flex', flexDirection: 'column', flexGrow: 1, justifyContent: 'center', margin: `44px ${GUTTER}px`, paddingLeft: 34, borderLeftWidth: 8, borderLeftStyle: 'solid', borderLeftColor: coverColor(data.category) }}>
        {data.parties.length === 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', fontSize: LINE, color: C.ink }}>Propusă de</div>
            <div style={{ display: 'flex', fontFamily: F.display, fontSize: 96, lineHeight: 1.02, color: C.ink, marginTop: 10 }}>{data.lead}</div>
            {data.sub ? <div style={{ display: 'flex', fontSize: LINE, lineHeight: 1.3, color: C.ink, marginTop: 24 }}>{data.sub}</div> : null}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', fontSize: LINE, color: C.ink, marginBottom: 30 }}>{`Propusă de ${parlamentari(total)}`}</div>
            {data.parties.map(p => (
              <div key={p.name} style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', paddingTop: pad, paddingBottom: pad, borderTopWidth: 1, borderTopStyle: 'solid', borderTopColor: C.hair }}>
                <div style={{ display: 'flex', fontFamily: F.display, fontSize: font, lineHeight: 1, color: inkOnWhite(p.color) }}>{p.name}</div>
                <div style={{ display: 'flex', fontFamily: F.display, fontSize: font, lineHeight: 1, color: inkOnWhite(p.color) }}>{p.count}</div>
              </div>
            ))}
          </div>
        )}
      </div>
      <CardFooter />
    </div>
  )
}
