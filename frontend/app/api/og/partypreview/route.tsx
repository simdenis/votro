import { withEdgeCache } from '@/lib/og-edge-cache'
import { dec1, hasPartyLine } from '@/lib/utils'
import { preview, fallback, sbGet, snapshot, Stat, Title } from '@/components/cards/link-preview'

// Link preview for /partide/[abbr]: the party colour full bleed, its name,
// seats in each chamber and how united it votes. Snapshots only.
// /api/og/partypreview?abbr=PSD&v=<CARD_V>

type Coh = { abbreviation: string; name: string; color: string | null; cohesion_pct: number | null }
type Mp = { party_abbr: string | null }

async function render(req: Request) {
  const A = (new URL(req.url).searchParams.get('abbr') ?? '').toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 12)
  if (!A) return fallback()
  const [coh, sen, dep] = await Promise.all([
    snapshot<Coh[]>('snap_party_cohesion'),
    snapshot<Mp[]>('chamber_list_senator_stats'),
    snapshot<Mp[]>('chamber_list_deputy_stats'),
  ])
  const p = coh?.find(r => r.abbreviation === A)
    ?? (await sbGet<Coh[]>(`parties?abbreviation=eq.${A}&select=abbreviation,name,color&limit=1`))?.[0]
  if (!p) return fallback()
  const s = sen?.filter(r => r.party_abbr === A).length ?? null
  const d = dep?.filter(r => r.party_abbr === A).length ?? null
  const stats: { n: string; label: string }[] = []
  if (s) stats.push({ n: String(s), label: s === 1 ? 'senator' : 'senatori' })
  if (d) stats.push({ n: String(d), label: d === 1 ? 'deputat' : 'deputați' })
  if (hasPartyLine(A) && p.cohesion_pct != null) stats.push({ n: `${dec1(p.cohesion_pct)}%`, label: 'votează unit' })
  const name = p.name || A
  return preview({
    bg: p.color ?? '#6E7480',
    kicker: name === A ? 'Partid în Parlament' : A,
    children: (
      <div style={{ display: 'flex', flexDirection: 'column' }}>
        <Title text={name} size={name.length <= 22 ? 84 : name.length <= 36 ? 66 : 54} />
        {stats.length > 0 && (
          <div style={{ display: 'flex', gap: 96, marginTop: 48 }}>
            {stats.map(x => <Stat key={x.label} n={x.n} label={x.label} />)}
          </div>
        )}
      </div>
    ),
  })
}

export async function GET(req: Request) {
  return withEdgeCache(req, () => render(req))
}
