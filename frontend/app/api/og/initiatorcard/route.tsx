import { ImageResponse } from 'next/og'
import { InitiatorCard, type InitiatorCardData } from '@/components/cards/initiator-card'
import { getCardFonts } from '@/lib/og-fonts'
import { formatDate, isUuid } from '@/lib/utils'
import { fetchShortTitle } from '@/lib/votecard'
import { fetchLawStage, tacitChambers, type LawStage } from '@/lib/law-stage'
import type { LawStatus } from '@/lib/types'
import { withEdgeCache } from '@/lib/og-edge-cache'
import { initiatorLineFromRows, initiatorParty } from '@/lib/ig-carousel'

// 1080×1350 law carousel slide «Inițiată de» — /api/og/initiatorcard?id=<law_id>.
// The carousel adds it only when laws.initiator_type is set; no type → 404.

const U = process.env.NEXT_PUBLIC_SUPABASE_URL!
const K = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
const SB = { apikey: K, Authorization: `Bearer ${K}` }
const get = (path: string) => fetch(`${U}/rest/v1/${path}`, { headers: SB }).then(r => r.ok ? r.json() : null).catch(() => null)

const norm = initiatorParty

const GREEN = '#1F7A51', RED = '#C25539', AMBER = '#B27A24', MUTED = '#4A505A'

/** The law's road for the site share version (?full=1): Senat, Cameră, Președinte. */
function road(l: LawStatus, stage: LawStage | null): { label: string; text: string; color: string }[] {
  const tacit = tacitChambers(l, stage)
  const step = (label: string, outcome: string | null, date: string | null, f: number | null, a: number | null, isTacit: boolean) => {
    if (outcome === 'adoptat' || outcome === 'respins') {
      return {
        label, text: `${outcome === 'adoptat' ? 'Adoptată' : 'Respinsă'}${date ? ` · ${formatDate(date).replace(/^0/, '')}` : ''}`,
        right: f != null ? `${f} pentru, ${a ?? 0} împotrivă` : undefined,
        color: outcome === 'adoptat' ? GREEN : RED,
      }
    }
    if (isTacit) return { label, text: 'Adoptată tacit', color: AMBER }
    return { label, text: 'Încă nu a votat', color: MUTED }
  }
  const first = stage?.chamber_first === 'deputies'
  const s = step('Senat', l.senate_outcome, l.senate_vote_date, l.senate_for, l.senate_against, tacit.senate)
  const c = step('Cameră', l.camera_outcome, l.camera_vote_date, l.camera_for, l.camera_against, tacit.camera)
  const out = first ? [c, s] : [s, c]
  // rejected for good: there is no President step
  if (l.senate_outcome === 'respins' && l.camera_outcome === 'respins') return out
  if (stage?.stage === 'respins_definitiv') return out
  const prom = l.presidential_status === 'promulgat' || stage?.stage === 'promulgat'
  out.push(prom
    ? { label: 'Președinte', text: `Promulgată${l.presidential_date ? `, ${formatDate(l.presidential_date)}` : ''}`, color: GREEN }
    : l.presidential_status === 'retrimis' ? { label: 'Președinte', text: 'Retrimisă la Parlament', color: RED }
    : { label: 'Președinte', text: 'Încă nu a semnat', color: MUTED })
  return out
}

export async function GET(req: Request) {
  return withEdgeCache(req, () => render(req))
}

async function render(req: Request): Promise<Response> {
  const id = new URL(req.url).searchParams.get('id')
  if (!isUuid(id)) return new Response('bad id', { status: 400 })
  const full = new URL(req.url).searchParams.get('full') === '1'
  const [lawRows, rows, parties, statusRows, title, stage] = await Promise.all([
    get(`laws?id=eq.${id}&select=code,law_category,initiator_type&limit=1`),
    get(`law_initiators?law_id=eq.${id}&select=name_raw,role_raw,party_raw&order=name_raw&limit=1000`),
    get('parties?select=abbreviation,color'),
    full ? get(`law_status?law_id=eq.${id}&select=*&limit=1`) : Promise.resolve(null),
    full ? fetchShortTitle(id!) : Promise.resolve(null),
    full ? fetchLawStage(id!) : Promise.resolve(null),
  ])
  const aboutRows = full ? await get(`laws?id=eq.${id}&select=explainer,pro_contra&limit=1`) : null
  const ab = aboutRows?.[0] as { explainer: { ce_face?: string } | null; pro_contra: { ce_face?: string } | null } | undefined
  const about = ab?.explainer?.ce_face || ab?.pro_contra?.ce_face || null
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
    title: full ? title : null,
    about: full && (itype === 'guvern' || itype === 'cetateni') && about ? (about.length > 260 ? about.slice(0, 257).replace(/\s+\S*$/, '') + '…' : about) : null,
    // «Anghel Răzvan-Paul» → «Răzvan-Paul Anghel»
    people: full && itype !== 'guvern' ? list.map(r => r.name_raw ?? '').filter(Boolean).map(n => { const [last, ...first] = n.split(' '); return first.length ? `${first.join(' ')} ${last}` : n }) : [],
    journey: full && statusRows?.[0] ? road(statusRows[0] as LawStatus, stage) : [],
    parties: [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([name, count]) => ({ name, count, color: color.get(name) ?? '#6E7480' })),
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
