import Link from 'next/link'
import type { Metadata } from 'next'
import { pageMeta } from '@/lib/og-preview'
import { getDB } from '@/lib/supabase'
import { allRows } from '@/lib/paging'
import { formatDate, capFirst, hasPartyLine, plainSummary, compressOfficialTitle } from '@/lib/utils'
import { AgreementMatrix, type MatrixParty, type AgreementBucket } from '@/components/charts/agreement-matrix'
import { AttendanceTrend, type TrendSeries } from '@/components/charts/attendance-trend'

export const revalidate = 3600
export const metadata: Metadata = {
  title: 'Analize',
  description: 'Cine votează cu cine, cele mai strânse voturi și evoluția prezenței în Parlamentul României.',
  ...pageMeta('analize', 'Analize | LaButoane', 'Cine votează cu cine, cele mai strânse voturi și evoluția prezenței în Parlamentul României.'),
}

// Preferred party order (big → small); only those present in the data show up.
const PARTY_ORDER = ['PSD', 'AUR', 'PNL', 'USR', 'UDMR', 'POT', 'SOSRO', 'PACE']
const MONTHS_RO_FULL = ['ianuarie', 'februarie', 'martie', 'aprilie', 'mai', 'iunie', 'iulie', 'august', 'septembrie', 'octombrie', 'noiembrie', 'decembrie']
const MONTHS_RO = ['ian', 'feb', 'mar', 'apr', 'mai', 'iun', 'iul', 'aug', 'sep', 'oct', 'nov', 'dec']

type AttendRow = { month: string; chamber: 'senate' | 'deputies'; attendance_pct: number }
type ClosestRow = {
  id: string; vote_date: string; chamber: 'senate' | 'deputies'
  for_count: number; against_count: number; margin: number
  law_code: string | null; law_title: string | null
}

// party_agreement_monthly is pairs × months and grows past PostgREST's 1000-row
// cap over a legislature, silently dropping cells — so it's read via allRows.

export default async function AnalizePage() {
  const db = getDB()
  const [buckets, attendRes, closestRes, partiesRes, contestedRes] = await Promise.all([
    allRows<AgreementBucket>((lo, hi) =>
      db.from('party_agreement_monthly').select('party_a, party_b, month, shared, agreed')
        .order('month').order('party_a').order('party_b').range(lo, hi)),
    db.from('monthly_attendance').select('month, chamber, attendance_pct'),
    // over-fetch: we keep only votes whose law has a plain-language summary
    db.from('closest_votes').select('*').order('margin', { ascending: true }).limit(60),
    db.from('parties').select('abbreviation, color'),
    // contested-vote counts per chamber per month (migration 034 — resilient:
    // if the view isn't applied yet, .data is null and the footer just omits counts)
    db.from('contested_votes_by_month').select('chamber, month, n'),
  ])

  const colorOf: Record<string, string> = {}
  for (const p of (partiesRes.data ?? []) as { abbreviation: string; color: string }[]) colorOf[p.abbreviation] = p.color

  // month → { senate, deputies } contested-vote counts for the matrix footer
  const contestedByMonth: Record<string, { senate: number; deputies: number }> = {}
  for (const r of (contestedRes.data ?? []) as { chamber: 'senate' | 'deputies'; month: string; n: number }[]) {
    ;(contestedByMonth[r.month] ??= { senate: 0, deputies: 0 })[r.chamber] = r.n
  }

  // ── 1. Agreement matrix ────────────────────────────────────────────────
  // only parties that actually appear in contested-vote data (drops e.g. PACE,
  // which currently has no members mapped to it)
  const present = new Set<string>()
  for (const b of buckets) { present.add(b.party_a); present.add(b.party_b) }
  const parties: MatrixParty[] = PARTY_ORDER
    .filter(a => colorOf[a] && hasPartyLine(a) && present.has(a))
    .map(a => ({ abbr: a, color: colorOf[a] }))
  const agMonths = [...new Set(buckets.map(b => b.month))].sort()
  const agMonthLabels = agMonths.map(mk => {
    const [y, m] = mk.split('-').map(Number)
    return `${MONTHS_RO_FULL[m - 1]} ${y}`
  })

  // ── 2. Closest votes ───────────────────────────────────────────────────
  const closestAll = (closestRes.data ?? []) as ClosestRow[]
  // the view has no text columns: pull the short headline (else the summary) by law code
  const closestCodes = [...new Set(closestAll.map(v => v.law_code).filter((c): c is string => !!c))]
  const summaryOf: Record<string, string> = {}
  if (closestCodes.length) {
    const { data: sumRows } = await db.from('laws').select('code, headline, summary, explainer').in('code', closestCodes)
    for (const r of (sumRows ?? []) as { code: string; headline: string | null; summary: string | null; explainer: { titlu?: string } | null }[]) {
      // the plain explainer title first: headlines lean clickbait
      const t = r.explainer?.titlu || r.headline || (r.summary ? plainSummary(r.summary) : '')
      if (t) summaryOf[r.code] = t
    }
  }
  // only votes that have a plain-language summary (skip bare titles), top 12
  const closest = closestAll.filter(v => v.law_code && summaryOf[v.law_code]).slice(0, 12)
  // the tile colour is the real result, not for > against (organic laws need a
  // majority of the whole chamber, so 60–40 can still fail)
  const outcomeOf: Record<string, string | null> = {}
  if (closest.length) {
    const { data: oc } = await db.from('votes').select('id, outcome').in('id', closest.map(v => v.id))
    for (const r of (oc ?? []) as { id: string; outcome: string | null }[]) outcomeOf[r.id] = r.outcome
  }

  // ── 3. Attendance trend ────────────────────────────────────────────────
  const attend = (attendRes.data ?? []) as AttendRow[]
  // Every calendar month from first to last, not just the ones with votes —
  // otherwise a full recess vanishes from the axis instead of showing as the
  // gap the caption promises, and the time axis stops being linear.
  const seen = [...new Set(attend.map(r => r.month))].sort()
  const monthKeys: string[] = []
  if (seen.length) {
    const [y0, m0] = seen[0].split('-').map(Number)
    const [y1, m1] = seen[seen.length - 1].split('-').map(Number)
    for (let t = y0 * 12 + (m0 - 1); t <= y1 * 12 + (m1 - 1); t++) {
      monthKeys.push(`${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`)
    }
  }
  const rateOf: Record<string, Record<string, number>> = { senate: {}, deputies: {} }
  for (const r of attend) rateOf[r.chamber][r.month] = r.attendance_pct
  const trend: TrendSeries[] = [
    { name: 'Senat',  color: '#4E86D8', points: monthKeys.map(mk => rateOf.senate[mk] ?? null) },
    { name: 'Cameră', color: '#B27A24', points: monthKeys.map(mk => rateOf.deputies[mk] ?? null) },
  ]
  const monthLabels = monthKeys.map(mk => {
    const [y, m] = mk.split('-').map(Number)
    return `${MONTHS_RO[m - 1]} ${y}`
  })

  return (
    <div className="space-y-14">
      <div>
        <h1 className="font-serif text-[30px] sm:text-[40px] font-normal tracking-[-0.01em] leading-[1.05] text-foreground">Analize</h1>
        <p className="text-[15px] text-muted mt-2 max-w-2xl">
          Trei imagini de ansamblu asupra Parlamentului, de la începutul legislaturii (decembrie 2024).
        </p>
      </div>

      {/* ── 1. Agreement matrix ─────────────────────────────── */}
      <section className="space-y-3">
        <h2 className="font-serif text-[20px] font-normal text-foreground border-b-2 border-sidebar pb-[5px]">Cine votează cu cine</h2>
        <p className="text-[13px] text-muted max-w-2xl">
          Cât de des au votat la fel majoritățile a două partide, pe <span className="text-foreground">voturile disputate</span>.
          Albastrul închis înseamnă acord mare. Voturile aproape unanime sunt excluse, altfel toate partidele ar părea aliate.
        </p>
        <p className="text-[13px] text-muted max-w-2xl">
          Citește o celulă așa: <span className="text-foreground">X%</span> din voturile disputate din perioada aleasă,
          de câte ori majoritățile celor două partide au ales la fel (pentru / împotrivă / abținere).
        </p>
        {parties.length >= 2 && buckets.length > 0
          ? <AgreementMatrix parties={parties} months={agMonths} monthLabels={agMonthLabels} buckets={buckets} contestedByMonth={contestedByMonth} />
          : <p className="text-sm text-faint">Date insuficiente.</p>}
      </section>

      {/* ── 2. Closest votes ────────────────────────────────── */}
      <section className="space-y-3">
        <h2 className="font-serif text-[20px] font-normal text-foreground border-b-2 border-sidebar pb-[5px]">Cele mai strânse voturi</h2>
        <p className="text-[13px] text-muted max-w-2xl">Voturile decise la cea mai mică diferență.</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-[2px] pt-2">
          {closest.map(v => {
            const out = outcomeOf[v.id] ?? (v.for_count > v.against_count ? 'adoptat' : 'respins')
            const won = out === 'adoptat'
            const bg = won ? 'var(--color-for)' : 'var(--color-against)'
            return (
              <Link key={v.id} href={`/voturi/${v.id}`} className="flex flex-col p-4 min-h-[230px] hover:opacity-90 transition-opacity"
                    style={{ backgroundColor: bg, color: 'var(--ink)' }}>
                <span className="text-[13px] font-semibold tabular-nums">
                  {v.law_code ?? 'Plen'} · {v.chamber === 'deputies' ? 'Camera' : 'Senat'} · {formatDate(v.vote_date)}
                </span>
                <span className="font-serif text-[52px] leading-none tabular-nums mt-3">{v.for_count}–{v.against_count}</span>
                <span className="text-[13px] mt-1">pentru, împotrivă</span>
                <span className="text-[15px] font-bold mt-2">
                  {won ? 'Adoptată' : 'Respinsă'}, diferență de {v.margin} {v.margin === 1 ? 'vot' : 'voturi'}
                </span>
                <span className="text-[15px] leading-snug mt-auto pt-3 line-clamp-3">
                  {v.law_code ? summaryOf[v.law_code] : capFirst(compressOfficialTitle(v.law_title)) || 'Vot de plen'}
                </span>
              </Link>
            )
          })}
        </div>
        <p className="text-xs text-muted">Diferența e voturi pentru minus voturi împotrivă. Doar voturi cu cel puțin 100 de parlamentari prezenți. Verde: adoptată, coral: respinsă.</p>
      </section>

      {/* ── 3. Attendance trend ─────────────────────────────── */}
      <section className="space-y-3">
        <h2 className="font-serif text-[20px] font-normal text-foreground border-b-2 border-sidebar pb-[5px]">Prezența în timp</h2>
        <p className="text-[13px] text-muted max-w-2xl">
          Prezența medie la voturile din plen, lună de lună, pe cameră. Vacanțele parlamentare apar ca goluri.
        </p>
        {monthKeys.length > 1
          ? <AttendanceTrend months={monthLabels} series={trend} />
          : <p className="text-sm text-faint">Date insuficiente.</p>}
      </section>
    </div>
  )
}
