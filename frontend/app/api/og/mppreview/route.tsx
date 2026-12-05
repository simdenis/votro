import { withEdgeCache } from '@/lib/og-edge-cache'
import { hasPartyLine, isUuid } from '@/lib/utils'
import { clip } from '@/components/cards/kit'
import { preview, fallback, sbGet, snapshot, deN, Stat, Title } from '@/components/cards/link-preview'

// Link preview for /senatori/[id] and /deputati/[id]: the party colour full
// bleed, name, chamber + county, presence and party-line numbers. Reads the
// daily chamber_list_* snapshot (the stats views time out from the Worker).
// /api/og/mppreview?id=<politician_id>&v=<CARD_V>

type Row = {
  politician_id: string; name: string; first_name: string; party_abbr: string | null; party_color: string | null
  total_votes: number; votes_for: number; votes_against: number; votes_abstention: number
  deviations?: number; deviation_pct: number | null; presence_pct: number | null; chamber_votes: number | null
  gov_role: string | null; context_note: string | null
}
type Pol = { chamber: 'senate' | 'deputies'; county: string | null; name: string; first_name: string; active: boolean; parties: { abbreviation: string; color: string | null } | null }

async function render(req: Request) {
  const id = new URL(req.url).searchParams.get('id')
  if (!isUuid(id)) return fallback()
  const pol = (await sbGet<Pol[]>(`politicians?id=eq.${id}&select=chamber,county,name,first_name,active,parties(abbreviation,color)&limit=1`))?.[0]
  if (!pol) return fallback()
  const dep = pol.chamber === 'deputies'
  const list = await snapshot<Row[]>(dep ? 'chamber_list_deputy_stats' : 'chamber_list_senator_stats')
  const s = list?.find(r => r.politician_id === id) ?? null

  const abbr = s?.party_abbr ?? pol.parties?.abbreviation ?? null
  const bg = s?.party_color ?? pol.parties?.color ?? '#6E7480'
  const role = dep ? 'Deputat' : 'Senator'
  const county = pol.county === 'Diaspora' ? 'Românii din străinătate' : pol.county
  const name = `${pol.first_name} ${pol.name}`

  const stats: { n: string; label: string }[] = []
  let note: string | null = null
  if (s && pol.active) {
    const expressed = s.votes_for + s.votes_against + s.votes_abstention
    const dev = s.deviations ?? (s.deviation_pct != null ? Math.round((s.deviation_pct / 100) * expressed) : null)
    const loyalty = hasPartyLine(abbr) && expressed && dev != null ? Math.floor(((expressed - dev) / expressed) * 100) : null
    if (s.gov_role) {
      note = `Membru al Guvernului (${s.gov_role}): cât e în funcție nu votează în plen.`
    } else if (s.presence_pct != null && (s.chamber_votes ?? 0) >= 5) {
      stats.push({ n: `${Math.round(s.presence_pct)}%`, label: 'prezent la vot' })
    }
    if (loyalty != null) stats.push({ n: `${loyalty}%`, label: 'a votat cu partidul' })
    else if (expressed) stats.push({ n: String(expressed), label: deN(expressed, 'vot exprimat', 'voturi exprimate').replace(/^\d+ /, '') })
    if (!note && s.context_note) note = clip(`Context pentru absențe: ${s.context_note}`, 120)
  } else if (!pol.active) {
    note = 'Nu mai este în Parlament.'
  }

  return preview({
    bg,
    kicker: [abbr, [role, county].filter(Boolean).join(', ')].filter(Boolean).join(' · '),
    children: (
      <div style={{ display: 'flex', flexDirection: 'column' }}>
        <Title text={name} size={name.length <= 22 ? 84 : name.length <= 32 ? 70 : 58} />
        {stats.length > 0 && (
          <div style={{ display: 'flex', gap: 96, marginTop: 44 }}>
            {stats.map(x => <Stat key={x.label} n={x.n} label={x.label} />)}
          </div>
        )}
        {note && <div style={{ display: 'flex', fontSize: 30, fontWeight: 500, lineHeight: 1.3, marginTop: 36, maxWidth: 1000 }}>{note}</div>}
      </div>
    ),
  })
}

export async function GET(req: Request) {
  return withEdgeCache(req, () => render(req))
}
