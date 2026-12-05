import { withEdgeCache } from '@/lib/og-edge-cache'
import { coverColor } from '@/lib/category-colors'
import { fetchShortTitle } from '@/lib/votecard'
import { lawRejected, passedParliament, type LawStage } from '@/lib/law-stage'
import { formatDate, isUuid } from '@/lib/utils'
import { clip } from '@/components/cards/kit'
import { preview, fallback, sbGet, Title } from '@/components/cards/link-preview'
import type { LawStatus } from '@/lib/types'

// Link preview for /legi/[id]: the law's category colour full bleed, its short
// title, and a solid block at the bottom with where it ended up.
// /api/og/lawpreview?id=<law_id>&v=<CARD_V>

const OK = '#2EA871', NO = '#EE7B5E', MID = '#4E86D8'
const day = (d: string) => formatDate(d).replace(/^0/, '')
const score = (f: number | null, a: number | null) => (f != null ? ` ${f}–${a ?? 0}` : '')

type Stage = LawStage & { stage_date: string | null }

function result(l: LawStatus, stage: Stage | null): { text: string; bg: string } {
  // a dozen promulgated laws have no presidential_date; the registry's stage date is the promulgation
  const prom = l.presidential_date ?? (stage?.stage === 'promulgat' ? stage.stage_date : null)
  if (l.presidential_status === 'promulgat' || stage?.stage === 'promulgat')
    return { text: prom ? `Adoptată de Parlament, promulgată ${day(prom)}` : 'Adoptată de Parlament și promulgată', bg: OK }
  if (l.presidential_status === 'retrimis') return { text: 'Adoptată de Parlament, retrimisă de Președinte', bg: MID }
  if (stage?.stage === 'la_ccr') return { text: 'Adoptată de Parlament, la Curtea Constituțională', bg: MID }
  if (passedParliament(l, stage)) return { text: 'Adoptată de Parlament, așteaptă promulgarea', bg: OK }
  if (stage?.stage === 'retras') return { text: 'Retrasă de inițiatori', bg: MID }
  const votes = [
    { ch: 'Senat', date: l.senate_vote_date, o: l.senate_outcome, f: l.senate_for, a: l.senate_against },
    { ch: 'Cameră', date: l.camera_vote_date, o: l.camera_outcome, f: l.camera_for, a: l.camera_against },
  ].filter(v => v.o).sort((x, y) => (x.date ?? '').localeCompare(y.date ?? ''))
  const last = votes[votes.length - 1]
  if (lawRejected(l, stage)) {
    const r = [...votes].reverse().find(v => v.o === 'respins')
    return { text: r ? `Respinsă de ${r.ch}${score(r.f, r.a)}` : 'Respinsă definitiv', bg: NO }
  }
  if (last) {
    const word = last.o === 'respins' ? 'Respinsă' : 'Adoptată'
    return { text: `${word} de ${last.ch}${score(last.f, last.a)}, urmează ${last.ch === 'Senat' ? 'Camera' : 'Senatul'}`, bg: MID }
  }
  return { text: 'În dezbatere în Parlament', bg: MID }
}

async function render(req: Request) {
  const id = new URL(req.url).searchParams.get('id')
  if (!isUuid(id)) return fallback()
  const [rows, title, stages] = await Promise.all([
    sbGet<LawStatus[]>(`law_status?law_id=eq.${id}&select=*&limit=1`),
    fetchShortTitle(id!).catch(() => null),
    sbGet<Stage[]>(`initiatives?law_id=eq.${id}&select=stage,chamber_first,stage_date&limit=1`),
  ])
  const stage = stages?.[0] ?? null
  const law = rows?.[0]
  if (!law) return fallback()
  const cat = law.summary_is_ai ? law.law_category : null
  const r = result(law, stage)
  const t = clip(title || law.title || law.code, 120)
  return preview({
    bg: coverColor(cat),
    kicker: [cat, law.code].filter(Boolean).join(' · '),
    band: { bg: r.bg, left: r.text },
    children: <Title text={t} size={t.length <= 40 ? 84 : t.length <= 70 ? 74 : t.length <= 100 ? 64 : 56} />,
  })
}

export async function GET(req: Request) {
  return withEdgeCache(req, () => render(req))
}
