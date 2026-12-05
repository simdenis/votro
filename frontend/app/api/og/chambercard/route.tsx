import { ImageResponse } from 'next/og'
import { ChambersCard, type ChamberBlock, type ChambersCardData } from '@/components/cards/chambers-card'
import { fetchShortTitle } from '@/lib/votecard'
import { fetchLawStage, tacitChambers } from '@/lib/law-stage'
import { getCardFonts } from '@/lib/og-fonts'
import { withEdgeCache } from '@/lib/og-edge-cache'
import { formatDate, isUuid } from '@/lib/utils'
import type { LawStatus } from '@/lib/types'

// 1080×1350 share card «Cum au votat camerele» — /api/og/chambercard?id=<law_id>.
// Both plenary votes on one card (law page «Distribuie»).

const U = process.env.NEXT_PUBLIC_SUPABASE_URL!
const K = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
const SB = { apikey: K, Authorization: `Bearer ${K}` }
const get = (path: string) => fetch(`${U}/rest/v1/${path}`, { headers: SB }).then(r => r.ok ? r.json() : null).catch(() => null)

// the same groups the law page shows: P (no party on senat.ro) counts as IND
const norm = (a: string) => (a === 'P' || a === 'NEAFILIAT' ? 'IND' : a)

export async function GET(req: Request) {
  return withEdgeCache(req, () => render(req))
}

async function chamber(
  label: string, voteId: string | null, dbChamber: 'senate' | 'deputies',
  outcome: string | null, date: string | null, tacit: boolean, colors: Map<string, string>,
): Promise<ChamberBlock> {
  const empty: ChamberBlock = {
    label, outcome: null, date: null, for: 0, against: 0, abstain: 0, absent: 0, parties: [],
    note: tacit ? 'Adoptată tacit: termenul a expirat fără vot' : 'Nu a votat încă',
  }
  if (!voteId) return empty
  const [rows, roster] = await Promise.all([
    get(`party_vote_breakdown?vote_id=eq.${voteId}&select=party_abbr,vote_choice,count&limit=1000`),
    get(`politicians?chamber=eq.${dbChamber}&active=is.true&select=id&limit=1000`),
  ])
  const by = new Map<string, { for: number; against: number; abstain: number }>()
  for (const r of (rows ?? []) as { party_abbr: string; vote_choice: string; count: number }[]) {
    const k = norm(r.party_abbr || 'IND')
    const p = by.get(k) ?? { for: 0, against: 0, abstain: 0 }
    if (r.vote_choice === 'for') p.for += r.count
    else if (r.vote_choice === 'against') p.against += r.count
    else if (r.vote_choice === 'abstention') p.abstain += r.count
    by.set(k, p)
  }
  const parties = [...by.entries()]
    .map(([name, p]) => ({ name, color: colors.get(name) ?? '#6E7480', ...p }))
    .filter(p => p.for + p.against + p.abstain > 0)
    .sort((a, b) => (b.for + b.against + b.abstain) - (a.for + a.against + a.abstain))
  const f = parties.reduce((a, p) => a + p.for, 0)
  const ag = parties.reduce((a, p) => a + p.against, 0)
  const ab = parties.reduce((a, p) => a + p.abstain, 0)
  const seats = Array.isArray(roster) && roster.length > 100 ? roster.length : 0
  return {
    label,
    outcome: outcome === 'adoptat' || outcome === 'respins' ? outcome : null,
    note: null,
    date: date ? formatDate(date) : null,
    for: f, against: ag, abstain: ab,
    absent: seats ? Math.max(0, seats - f - ag - ab) : 0,
    parties,
  }
}

async function render(req: Request): Promise<Response> {
  const id = new URL(req.url).searchParams.get('id')
  if (!isUuid(id)) return new Response('bad id', { status: 400 })
  const [lawRows, partyRows] = await Promise.all([
    get(`law_status?law_id=eq.${id}&select=*&limit=1`),
    get('parties?select=abbreviation,color'),
  ])
  const law = lawRows?.[0] as LawStatus | undefined
  if (!law) return new Response('not found', { status: 404 })
  const colors = new Map<string, string>(((partyRows ?? []) as { abbreviation: string; color: string | null }[]).map(p => [p.abbreviation, p.color || '#6E7480']))
  const stage = await fetchLawStage(law.law_id)
  const tacit = tacitChambers(law, stage)
  const [senate, camera, title] = await Promise.all([
    chamber('Senat', law.senate_vote_id, 'senate', law.senate_outcome, law.senate_vote_date, tacit.senate, colors),
    chamber('Camera Deputaților', law.camera_vote_id, 'deputies', law.camera_outcome, law.camera_vote_date, tacit.camera, colors),
    fetchShortTitle(law.law_id),
  ])
  // the chamber that voted first goes on top
  const first = stage?.chamber_first === 'deputies' ? [camera, senate] : [senate, camera]
  const data: ChambersCardData = { lawCode: law.code, category: law.law_category ?? null, title: title ?? law.code, chambers: first }
  const fonts = await getCardFonts()
  return new ImageResponse(
    (
      <div style={{ display: 'flex', width: 1080, height: 1350 }}>
        <ChambersCard data={data} />
      </div>
    ),
    { width: 1080, height: 1350, fonts },
  )
}
