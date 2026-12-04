import { needsDe } from '@/lib/utils'
import { ImageResponse } from 'next/og'
import { LawCard, type LawCardData } from '@/components/cards/law-card'
import { mapLawToCard, lawDecisiveVoteId, fetchShortTitle } from '@/lib/votecard'
import { fetchLawStage } from '@/lib/law-stage'
import { getCardFonts } from '@/lib/og-fonts'
import { isUuid } from '@/lib/utils'
import type { LawStatus } from '@/lib/types'


const U = process.env.NEXT_PUBLIC_SUPABASE_URL!
const K = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
const SB = { apikey: K, Authorization: `Bearer ${K}` }

const SAMPLE: LawCardData = {
  lawCode: 'L 412/2026', lawTitle: 'Lege privind transparența deciziilor parlamentare', category: 'Administrație', year: 2026,
  statusLabel: 'PROMULGATĂ', statusColor: '#171A1F', dateLine: 'Promulgată · 24 mai 2026',
  journey: [
    { label: 'Senat', outcome: 'adoptat', active: false },
    { label: 'Cameră', outcome: 'adoptat', active: true },
  ],
  voteChamber: 'CAMERA DEPUTAȚILOR', votesFor: 187, votesAgainst: 45, votesAbstain: 12,
  parties: [
    { name: 'PSD', for: 60, against: 2, abstain: 1, absent: 5 },
    { name: 'PNL', for: 50, against: 1, abstain: 2, absent: 4 },
    { name: 'AUR', for: 5, against: 30, abstain: 3, absent: 6 },
    { name: 'USR', for: 40, against: 2, abstain: 1, absent: 3 },
    { name: 'UDMR', for: 18, against: 1, abstain: 1, absent: 2 },
  ],
}

/** The adoption bar for this chamber's vote. Ordinary law: majority of those
 *  present; organic law: majority of all members (art. 76 of the Constitution).
 *  Needs laws.law_kind (migration 063, scraper/law_kind.py); unknown kind → no line. */
async function thresholdLine(lawId: string, voteId: string, chamber: 'camera' | 'senate', seatsByParty: Record<string, number> | null): Promise<{ text: string; bar: { need: number; base: number; votesFor: number } } | null> {
  const [k, v] = await Promise.all([
    fetch(`${U}/rest/v1/laws?id=eq.${lawId}&select=law_kind`, { headers: SB }).then(r => r.ok ? r.json() : null).catch(() => null),
    fetch(`${U}/rest/v1/votes?id=eq.${voteId}&select=present_count,for_count`, { headers: SB }).then(r => r.ok ? r.json() : null).catch(() => null),
  ])
  const kind = k?.[0]?.law_kind as string | undefined
  const present = v?.[0]?.present_count as number | null | undefined
  const votesFor = (v?.[0]?.for_count as number | null | undefined) ?? 0
  const de = (n: number) => needsDe(n) ? 'de ' : ''
  if (kind === 'ordinara' && present) {
    const need = Math.floor(present / 2) + 1
    return { text: `Prag: ${need} ${de(need)}voturi din ${present} ${de(present)}prezenți · lege ordinară`, bar: { need, base: present, votesFor } }
  }
  if (kind === 'organica' && seatsByParty) {
    const seats = Object.values(seatsByParty).reduce((a, b) => a + b, 0)
    const need = Math.floor(seats / 2) + 1
    const who = chamber === 'senate' ? 'senatori' : 'deputați'
    return { text: `Prag: ${need} ${de(need)}voturi din ${seats} ${de(seats)}${who} · lege organică`, bar: { need, base: seats, votesFor } }
  }
  return null
}

export async function GET(request: Request) {
  const url = new URL(request.url)
  const idParam = url.searchParams.get('id')
  const id = isUuid(idParam) ? idParam : null
  // ?chamber=senate|camera pins the party-vote section — two IG carousel
  // slides for laws voted in both chambers. Default: decisive vote.
  const chamberParam = url.searchParams.get('chamber')
  const forChamber = chamberParam === 'senate' || chamberParam === 'camera' ? chamberParam : null

  const law = id
    ? ((await (await fetch(`${U}/rest/v1/law_status?law_id=eq.${id}&select=*&limit=1`, { headers: SB })).json())?.[0] as LawStatus | undefined)
    : undefined

  let breakdown: { party_abbr: string; vote_choice: string; count: number }[] = []
  const decisive = law
    ? forChamber
      ? (forChamber === 'camera' && law.camera_vote_id ? { voteId: law.camera_vote_id, chamber: 'camera' as const }
        : forChamber === 'senate' && law.senate_vote_id ? { voteId: law.senate_vote_id, chamber: 'senate' as const }
        : null)
      : lawDecisiveVoteId(law)
    : null
  // current roster seats per party — turns the vote's recorded absents (senat.ro
  // lists only voters) into true absents: party seats − party votes
  let seatsByParty: Record<string, number> | null = null
  if (decisive) {
    const dbChamber = decisive.chamber === 'camera' ? 'deputies' : 'senate'
    const [r, roster] = await Promise.all([
      fetch(`${U}/rest/v1/party_vote_breakdown?vote_id=eq.${decisive.voteId}&select=party_abbr,vote_choice,count,party_color`, { headers: SB }),
      fetch(`${U}/rest/v1/politicians?chamber=eq.${dbChamber}&active=is.true&select=parties(abbreviation)`, { headers: SB }),
    ])
    breakdown = (await r.json()) ?? []
    const rows: { parties: { abbreviation: string } | null }[] = (await roster.json()) ?? []
    if (Array.isArray(rows) && rows.length > 100) {
      seatsByParty = {}
      for (const row of rows) {
        if (!row.parties) continue
        seatsByParty[row.parties.abbreviation] = (seatsByParty[row.parties.abbreviation] ?? 0) + 1
      }
    }
  }

  const stage = law ? await fetchLawStage(law.law_id) : null
  const data = law ? mapLawToCard(law, breakdown, forChamber, seatsByParty, stage) : SAMPLE
  if (law) data.lawTitle = (await fetchShortTitle(law.law_id)) ?? data.lawTitle
  if (law && decisive) {
    const t = await thresholdLine(law.law_id, decisive.voteId, decisive.chamber, seatsByParty)
    data.threshold = t?.text ?? null
    data.thresholdBar = t?.bar ?? null
  }
  const fonts = await getCardFonts()
  // Render at 2× (2160px) — a 1080px PNG looks soft on hi-dpi screens.
  return new ImageResponse(
    (
      <div style={{ display: 'flex', width: 1080, height: 1350 }}>
        <LawCard data={data} />
      </div>
    ),
    { width: 1080, height: 1350, fonts },
  )
}
