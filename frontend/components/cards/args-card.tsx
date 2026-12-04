// 1080×1350 (4:5) slide 2 of a law carousel: what the law does, the sponsors'
// argument, the objection, who it affects. Content from scraper/law_procon.py
// (laws.pro_contra); every block is tied to a document named in the footer.
// Type system: three sizes (title, body, label) and two text colours (ink,
// muted). Colour appears only in the block markers.

import { C, F, T, GUTTER, CardHeader, CardFooter } from './kit'
import { coverColor } from '@/lib/category-colors'

export interface ProContra {
  titlu: string
  ce_face: string
  pentru: string
  contra: string | null
  contra_sursa: string | null
  pe_cine: string
  avize?: { organ: string; verdict: string }[]
  comisii?: { favorabil: number; negativ: number }
  voturi?: { camera: string; pentru: number | null; impotriva: number | null; abtineri: number | null; partide_contra: string[] }[]
  surse?: string[]
}

export interface ArgsCardData {
  lawCode: string
  category: string | null
  pc: ProContra
  /** header right: «pe scurt» by default; the weekly carousels put the week's event here */
  right?: string | null
  /** header left prefix, e.g. the slide position «2 / 5» */
  prefix?: string | null
}

const SHORT: Record<string, string> = {
  'Consiliul Legislativ': 'Consiliul Legislativ',
  'Consiliul Economic și Social': 'CES',
  'Consiliul Superior al Magistraturii': 'CSM',
  'Consiliul Fiscal': 'Consiliul Fiscal',
  'Consiliul Concurenței': 'Consiliul Concurenței',
  'Guvernul': 'Guvernul',
}

/** The «împotrivă» block when no negative document was read: facts only. */
export function contraFallback(pc: ProContra): string {
  const neg = (pc.avize ?? []).filter(a => a.verdict === 'negativ').map(a => SHORT[a.organ] ?? a.organ)
  if (neg.length) return `Aviz negativ: ${neg.join(', ')}.`
  const against = (pc.voturi ?? []).filter(v => (v.impotriva ?? 0) > 0)
  if (against.length) {
    return against.map(v => `${v.camera}: ${v.impotriva} împotrivă${v.partide_contra.length ? ` (${v.partide_contra.join(', ')})` : ''}`).join('. ') + '.'
  }
  return 'Nicio obiecție în avizele oficiale și niciun vot împotrivă.'
}

function avizeLine(pc: ProContra): string | null {
  const named = (pc.avize ?? []).filter(a => a.verdict === 'favorabil' || a.verdict === 'negativ')
    .map(a => `${SHORT[a.organ] ?? a.organ} ${a.verdict}`)
  const c = pc.comisii
  if (c && (c.favorabil || c.negativ)) {
    const parts = [c.favorabil ? `${c.favorabil} favorabile` : '', c.negativ ? `${c.negativ} negative` : ''].filter(Boolean)
    named.push(`comisii: ${parts.join(', ')}`)
  }
  return named.length ? `Avize: ${named.join(' · ')}` : null
}

const TITLE = 52

function Block({ dot, label, text }: { dot: string; label: string; text: string }) {
  return (
    <div style={{ display: 'flex', gap: 22, paddingTop: 22, paddingBottom: 22, borderTopWidth: 1, borderTopStyle: 'solid', borderTopColor: C.hair }}>
      <div style={{ display: 'flex', width: 18, height: 18, borderRadius: 9, background: dot, marginTop: 8, flexShrink: 0 }} />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flexGrow: 1, flexShrink: 1 }}>
        <div style={{ display: 'flex', fontFamily: F.mono, fontSize: T.kicker, letterSpacing: 2, textTransform: 'uppercase', color: C.muted }}>{label}</div>
        <div style={{ display: 'flex', fontFamily: F.sans, fontSize: T.body - 2, lineHeight: 1.3, color: C.ink }}>{text}</div>
      </div>
    </div>
  )
}

export function ArgsCard({ data }: { data: ArgsCardData }) {
  const { pc } = data
  const contraLabel = pc.contra && pc.contra_sursa ? `Împotrivă · ${pc.contra_sursa}` : 'Împotrivă'
  const avize = avizeLine(pc)
  return (
    <div style={{ display: 'flex', flexDirection: 'column', width: 1080, height: 1350, background: C.bg, fontFamily: F.sans }}>
      <CardHeader kicker={`${data.prefix ? `${data.prefix} · ` : ''}${data.lawCode}${data.category ? ` · ${data.category}` : ''}`} right={data.right ?? 'pe scurt'} />
      {/* the category-colour rail on the left carries the cover's colour through the carousel (owner, 2026-12-04) */}
      <div style={{ display: 'flex', flexDirection: 'column', flexGrow: 1, margin: `30px ${GUTTER}px 0`, paddingLeft: 34, borderLeftWidth: 8, borderLeftStyle: 'solid', borderLeftColor: coverColor(data.category) }}>
        <div style={{ display: 'flex', fontFamily: F.display, fontSize: TITLE, lineHeight: 1.08, letterSpacing: '-0.01em', color: C.ink, marginBottom: 26 }}>{pc.titlu}</div>
        <Block dot={C.ink} label="Ce face" text={pc.ce_face} />
        <Block dot={C.for} label="Pentru · inițiatorii" text={pc.pentru} />
        <Block dot={C.against} label={contraLabel} text={pc.contra ?? contraFallback(pc)} />
        <Block dot={C.info} label="Pe cine afectează" text={pc.pe_cine} />
        <div style={{ display: 'flex', flexGrow: 1 }} />
        {avize ? <div style={{ display: 'flex', fontFamily: F.mono, fontSize: T.fine, color: C.muted, paddingBottom: 18 }}>{avize}</div> : null}
      </div>
      <CardFooter />
    </div>
  )
}
