import { withEdgeCache } from '@/lib/og-edge-cache'
import { capFirst, compressOfficialTitle, formatDate, isRejectionVote, isUuid, shortLawTitle } from '@/lib/utils'
import { C, F, clip } from '@/components/cards/kit'
import { preview, fallback, sbGet, Title } from '@/components/cards/link-preview'

// Link preview for /voturi/[id]: the result colour full bleed (dark green /
// dark coral, both carry white text), the score big, chamber + date, the
// short title. /api/og/votepreview?id=<vote_id>&v=<CARD_V>

type LawLite = { code: string | null; title: string | null; headline: string | null; explainer: { titlu?: string } | null; pro_contra: { titlu?: string } | null }
type VoteRow = {
  chamber: 'senate' | 'deputies'; vote_date: string; outcome: 'adoptat' | 'respins' | null; vote_type: string | null
  description: string | null; for_count: number | null; against_count: number | null; abstention_count: number | null
  laws: LawLite | null
}

async function render(req: Request) {
  const id = new URL(req.url).searchParams.get('id')
  if (!isUuid(id)) return fallback()
  const rows = await sbGet<VoteRow[]>(`votes?id=eq.${id}&select=chamber,vote_date,outcome,vote_type,description,for_count,against_count,abstention_count,laws(code,title,headline,explainer,pro_contra)&limit=1`)
  const v = rows?.[0]
  if (!v) return fallback()
  const rejection = isRejectionVote(v.vote_type)
  const chamber = v.chamber === 'deputies' ? 'Camera Deputaților' : 'Senat'
  const bg = v.outcome === 'adoptat' ? C.forDark : v.outcome === 'respins' ? C.againstDark : C.ink
  const word = v.outcome === 'adoptat' ? `Adoptată de ${v.chamber === 'deputies' ? 'Cameră' : 'Senat'}`
    : v.outcome === 'respins' ? `Respinsă de ${v.chamber === 'deputies' ? 'Cameră' : 'Senat'}` : 'Fără rezultat înregistrat'
  const title = clip(capFirst(v.laws ? shortLawTitle(v.laws) : compressOfficialTitle(v.description)) || 'Vot de plen', 95)
  const f = v.for_count ?? 0, a = v.against_count ?? 0, ab = v.abstention_count ?? 0
  const legend = rejection
    ? `${f} pentru respingere, ${a} împotrivă${ab ? `, ${ab} abțineri` : ''}`
    : `${f} pentru, ${a} împotrivă${ab ? `, ${ab} ${ab === 1 ? 'abținere' : 'abțineri'}` : ''}`
  return preview({
    bg,
    kicker: [v.laws?.code, chamber, formatDate(v.vote_date).replace(/^0/, '')].filter(Boolean).join(' · '),
    children: (
      <div style={{ display: 'flex', flexDirection: 'column' }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 28 }}>
          <div style={{ display: 'flex', fontFamily: F.display, fontSize: 150, lineHeight: 1 }}>{`${f}–${a}`}</div>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', fontSize: 36, fontWeight: 700 }}>{word}</div>
            <div style={{ display: 'flex', fontSize: 26, fontWeight: 500, marginTop: 6 }}>{legend}</div>
          </div>
        </div>
        <div style={{ display: 'flex', marginTop: 40 }}>
          <Title text={title} size={title.length <= 50 ? 52 : title.length <= 80 ? 44 : 40} />
        </div>
      </div>
    ),
  })
}

export async function GET(req: Request) {
  return withEdgeCache(req, () => render(req))
}
