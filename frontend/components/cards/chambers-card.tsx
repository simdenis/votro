// 1080×1350 share card «Cum au votat camerele» — both plenary votes of a law on
// one card: per chamber a small hemicycle, the result, the counts and one line
// per party (pentru · împotrivă · abțineri in the vote colours). A chamber with
// no recorded vote says why (tacit / not voted yet) instead of leaving a hole.

import { C, F, GUTTER, CardHeader, CardFooter, clip, seat } from './kit'
import { computeArcDots } from './vote-card'
import { inkOnWhite } from '@/lib/utils'

export interface ChamberBlock {
  label: string
  outcome: 'adoptat' | 'respins' | null
  /** shown when there's no roll call (tacit adoption, not voted yet) */
  note: string | null
  date: string | null
  for: number
  against: number
  abstain: number
  absent: number
  parties: { name: string; color: string; for: number; against: number; abstain: number }[]
}

export interface ChambersCardData {
  lawCode: string
  category: string | null
  title: string
  chambers: ChamberBlock[]
}

function titleSize(n: number) {
  return n <= 50 ? 60 : n <= 80 ? 52 : n <= 120 ? 44 : 38
}

function Block({ b, arcW }: { b: ChamberBlock; arcW: number }) {
  const oc = b.outcome === 'adoptat' ? C.forDark : b.outcome === 'respins' ? C.againstDark : C.muted
  const word = b.outcome === 'adoptat' ? 'Adoptată' : b.outcome === 'respins' ? 'Respinsă' : null
  const voted = b.for + b.against + b.abstain > 0
  const head = (
    <div style={{ display: 'flex', alignItems: 'baseline', gap: 18, flexWrap: 'wrap' }}>
      <div style={{ display: 'flex', fontFamily: F.display, fontSize: 44, color: C.ink }}>{b.label}</div>
      {word ? <div style={{ display: 'flex', fontSize: 34, fontWeight: 700, color: oc }}>{word}</div> : null}
      {b.date ? <div style={{ display: 'flex', fontSize: 28, color: C.muted }}>{b.date}</div> : null}
    </div>
  )
  if (!voted) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', flexShrink: 0, paddingTop: 22, paddingBottom: 22, borderTopWidth: 2, borderTopStyle: 'solid', borderTopColor: C.ink }}>
        {head}
        <div style={{ display: 'flex', fontSize: 32, color: C.ink, marginTop: 10 }}>{b.note ?? 'Fără vot în plen'}</div>
      </div>
    )
  }
  const dots = computeArcDots(b.for, b.against, b.abstain, 0, b.absent)
  const arcH = Math.round(arcW * 308 / 952)
  const parties = b.parties.slice(0, 10)
  const big = arcW > 450 ? 48 : 44
  const line = (n: number, w: string, c: string) => (
    <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, width: arcW > 450 ? 360 : 240 }}>
      <div style={{ display: 'flex', fontFamily: F.display, fontSize: big, color: c }}>{String(n)}</div>
      <div style={{ display: 'flex', fontSize: 28, color: c === C.muted ? C.muted : C.ink }}>{w}</div>
    </div>
  )
  return (
    <div style={{ display: 'flex', flexDirection: 'column', flexGrow: 1, justifyContent: 'space-between', paddingTop: 22, paddingBottom: 14, borderTopWidth: 2, borderTopStyle: 'solid', borderTopColor: C.ink }}>
      {head}
      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: 18 }}>
        <svg width={arcW} height={arcH} viewBox="0 0 952 308">{dots.map((d, i) => seat(d, 9, i))}</svg>
        <div style={{ display: 'flex', flexWrap: 'wrap', width: arcW > 450 ? 360 : 480, rowGap: 6 }}>
          {line(b.for, 'pentru', C.forDark)}
          {line(b.against, 'împotrivă', C.againstDark)}
          {line(b.abstain, b.abstain === 1 ? 'abținere' : 'abțineri', C.abstainDark)}
          {b.absent > 0 ? line(b.absent, 'absenți', C.muted) : null}
        </div>
      </div>
      {parties.length > 0 ? (
        <div style={{ display: 'flex', flexWrap: 'wrap', marginTop: 18, columnGap: 40 }}>
          {parties.map(p => (
            <div key={p.name} style={{ display: 'flex', alignItems: 'baseline', width: (1080 - 2 * GUTTER - 40) / 2, paddingTop: 3, paddingBottom: 3, borderBottomWidth: 1, borderBottomStyle: 'solid', borderBottomColor: C.hair, fontSize: 26 }}>
              <div style={{ display: 'flex', width: 120, fontWeight: 700, color: inkOnWhite(p.color) }}>{p.name}</div>
              <div style={{ display: 'flex', gap: 14 }}>
                {p.for || (!p.against && !p.abstain) ? <div style={{ display: 'flex', color: C.forDark }}>{`${p.for} pentru`}</div> : null}
                {p.against ? <div style={{ display: 'flex', color: C.againstDark }}>{`${p.against} împotrivă`}</div> : null}
                {p.abstain ? <div style={{ display: 'flex', color: C.abstainDark }}>{`${p.abstain} ${p.abstain === 1 ? 'abținere' : 'abțineri'}`}</div> : null}
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
}

export function ChambersCard({ data }: { data: ChambersCardData }) {
  const title = clip(data.title, 140)
  const votedN = data.chambers.filter(b => b.for + b.against + b.abstain > 0).length
  const rows = data.chambers.reduce((a, b) => a + Math.ceil(Math.min(b.parties.length, 10) / 2), 0)
  // one roll call gets the room of two; many party rows shrink the arcs
  const arcW = votedN <= 1 ? 560 : rows > 6 ? 360 : 400
  return (
    <div style={{ display: 'flex', flexDirection: 'column', width: 1080, height: 1350, background: C.bg, fontFamily: F.sans, color: C.ink }}>
      <CardHeader kicker={`${data.lawCode}${data.category ? ` · ${data.category}` : ''}`} right="cum au votat camerele" />
      <div style={{ display: 'flex', flexDirection: 'column', flexGrow: 1, padding: `32px ${GUTTER}px 8px` }}>
        <div style={{ display: 'flex', fontFamily: F.display, fontSize: titleSize(title.length), lineHeight: 1.1, marginBottom: 20 }}>{title}</div>
        <div style={{ display: 'flex', flexDirection: 'column', flexGrow: 1, gap: 22 }}>
          {data.chambers.map(b => <Block key={b.label} b={b} arcW={arcW} />)}
        </div>
      </div>
      <CardFooter />
    </div>
  )
}
