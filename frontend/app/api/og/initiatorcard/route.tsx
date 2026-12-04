import { ImageResponse } from 'next/og'
import { InitiatorCard, type InitiatorCardData } from '@/components/cards/initiator-card'
import { getCardFonts } from '@/lib/og-fonts'
import { isUuid } from '@/lib/utils'
import { withEdgeCache } from '@/lib/og-edge-cache'
import { initiatorLineFromRows, initiatorParty } from '@/lib/ig-carousel'

// 1080×1350 law carousel slide «Inițiată de» — /api/og/initiatorcard?id=<law_id>.
// The carousel adds it only when laws.initiator_type is set; no type → 404.

const U = process.env.NEXT_PUBLIC_SUPABASE_URL!
const K = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
const SB = { apikey: K, Authorization: `Bearer ${K}` }
const get = (path: string) => fetch(`${U}/rest/v1/${path}`, { headers: SB }).then(r => r.ok ? r.json() : null).catch(() => null)

const norm = initiatorParty

export async function GET(req: Request) {
  return withEdgeCache(req, () => render(req))
}

async function render(req: Request): Promise<Response> {
  const id = new URL(req.url).searchParams.get('id')
  if (!isUuid(id)) return new Response('bad id', { status: 400 })
  const [lawRows, rows, parties] = await Promise.all([
    get(`laws?id=eq.${id}&select=code,law_category,initiator_type&limit=1`),
    get(`law_initiators?law_id=eq.${id}&select=name_raw,role_raw,party_raw&order=name_raw&limit=1000`),
    get('parties?select=abbreviation,color'),
  ])
  const law = lawRows?.[0]
  const itype = law?.initiator_type as string | null
  if (!law || !itype) return new Response('no initiator', { status: 404 })

  const list = (rows ?? []) as { name_raw: string | null; role_raw: string | null; party_raw: string | null }[]
  const color = new Map<string, string>(((parties ?? []) as { abbreviation: string; color: string | null }[]).map(p => [p.abbreviation, p.color || '#6E7480']))
  const counts = new Map<string, number>()
  for (const r of list) if (r.party_raw) { const p = norm(r.party_raw); if (p) counts.set(p, (counts.get(p) ?? 0) + 1) }

  const line = initiatorLineFromRows(itype, list) ?? 'Parlamentari'
  const data: InitiatorCardData = {
    lawCode: String(law.code),
    category: law.law_category,
    lead: itype === 'guvern' ? 'Guvernul României'
      : itype === 'cetateni' ? 'Inițiativă cetățenească'
      : line.replace(/^Inițiativă:\s*/, ''),
    sub: itype === 'guvern' ? 'Proiect de lege trimis de Guvern Parlamentului.'
      : itype === 'cetateni' ? 'Propusă de cetățeni, cu cel puțin 100.000 de semnături.'
      : null,
    parties: [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([name, count]) => ({ name, count, color: color.get(name) ?? '#6E7480' })),
    names: itype === 'parlamentari' ? list.map(r => (r.name_raw ?? '').trim()).filter(Boolean) : [],
    people: itype === 'parlamentari' ? list.filter(r => (r.name_raw ?? '').trim()).map(r => {
      const party = r.party_raw ? norm(r.party_raw) : 'IND'
      return { name: (r.name_raw ?? '').trim(), party, color: color.get(party) ?? '#6E7480',
               chamber: r.role_raw === 'senator' ? 'S' as const : r.role_raw === 'deputat' ? 'D' as const : null }
    }) : [],
    variant: (['a', 'b'] as const).find(x => x === new URL(req.url).searchParams.get('style')) ?? null,
  }

  const fonts = await getCardFonts()
  return new ImageResponse(
    (
      <div style={{ display: 'flex', width: 1080, height: 1350 }}>
        <InitiatorCard data={data} />
      </div>
    ),
    { width: 1080, height: 1350, fonts },
  )
}
