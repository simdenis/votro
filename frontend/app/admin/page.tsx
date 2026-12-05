import { getDB } from '@/lib/supabase'
import { hashtags } from '@/lib/hashtags'
import { PublishCard, CarouselPublishCard, ManualPublish, PeriodCard, WeekSelectionCard, SwitchMonthCard } from '@/components/admin/publish-panel'
import { AbsenceResearch } from '@/components/admin/absence-research'
import { PostingCalendar } from '@/components/admin/calendar'
import { AdminLogin, LogoutButton } from '@/components/admin/admin-login'
import { isAdmin } from '@/lib/admin-auth'
import { lawSlides, lawCarouselCaption, initiatorLineFromRows, CARD_V, type Slide } from '@/lib/ig-carousel'
import { getSwitchers, type Switcher } from '@/lib/switchers'
import type { LawStatus } from '@/lib/types'

// Curation dashboard: every posting cadence as a section — see the cards,
// pick, publish to Instagram. Auth via an httpOnly cookie (set by
// /api/admin/login) — no admin key in the URL or the page HTML; unauthenticated
// visitors get the login form instead. Publish calls carry the cookie
// automatically (same-origin).
//
// ?img=<b64url>&cap=<b64url> prefill the manual form — the monthly absence
// approval email links here (via the login exchange) with the signed
// shamecard URL + caption.

export const dynamic = 'force-dynamic'
export const metadata = {
  title: 'Admin — postări',
  robots: { index: false, follow: false },
}

const SITE = (process.env.NEXT_PUBLIC_SITE_URL || 'https://la-butoane.ro').replace(/\/$/, '')
const CANDIDATE_DAYS = 14
const HASHTAGS = hashtags()

const RO_MONTHS = ['ianuarie', 'februarie', 'martie', 'aprilie', 'mai', 'iunie',
                   'iulie', 'august', 'septembrie', 'octombrie', 'noiembrie', 'decembrie']
const RO_MONTHS_S = ['ian', 'feb', 'mar', 'apr', 'mai', 'iun', 'iul', 'aug', 'sep', 'oct', 'noi', 'dec']

const STATUS_LINE: Record<string, string> = {
  promulgat: 'Promulgată. Urmează publicarea în Monitorul Oficial.',
  retrimis: 'Retrimisă de Președinte în Parlament pentru reexaminare.',
  sesizat_ccr: 'Contestată la Curtea Constituțională.',
}

function b64urlDecode(s: string | undefined): string {
  if (!s) return ''
  try { return Buffer.from(s, 'base64url').toString('utf8') } catch { return '' }
}


function roDate(iso: string | null | undefined): string {
  if (!iso) return ''
  const [y, m, d] = iso.split('-').map(Number)
  return `${d} ${RO_MONTHS_S[m - 1]} ${y}`
}

const EVENT_LABEL: Record<string, string> = {
  promulgat: 'promulgată', retrimis: 'retrimisă de Președinte', sesizat_ccr: 'sesizare CCR',
}

// ── candidates (weekly: promulgated / returned / final votes) ────────────────

type FinalVote = {
  law_id: string; chamber: string; vote_date: string | null
  for_count: number | null; against_count: number | null; outcome: string | null
}

async function fetchCandidates() {
  const db = getDB()
  const cutoff = new Date(Date.now() - CANDIDATE_DAYS * 86400_000).toISOString().slice(0, 10)

  const [{ data: votes }, { data: presLaws }] = await Promise.all([
    db.from('votes')
      .select('law_id, chamber, vote_date, for_count, against_count, outcome')
      .eq('vote_type', 'vot final').not('law_id', 'is', null).gte('vote_date', cutoff),
    db.from('laws').select('id').gte('presidential_date', cutoff),
  ])

  const votesByLaw = new Map<string, FinalVote[]>()
  for (const v of (votes ?? []) as FinalVote[]) {
    votesByLaw.set(v.law_id, [...(votesByLaw.get(v.law_id) ?? []), v])
  }
  const ids = [...new Set([...votesByLaw.keys(), ...(presLaws ?? []).map(l => l.id)])]
  if (!ids.length) return []

  const { data: laws } = await getDB()
    .from('laws')
    .select('id, code, title, summary, headline, explainer, presidential_status, presidential_date, interest_score, interest_reason, initiator_type, law_category')
    .in('id', ids)
  // top 12 by interest (Workers Paid → 30s CPU, no longer the Free 10ms squeeze);
  // the rest are in the "Legile săptămânii" list.
  const top = (laws ?? [])
    .sort((a, b) => (b.interest_score ?? -1) - (a.interest_score ?? -1))
    .slice(0, 12)
    .map(l => {
      const last = (votesByLaw.get(l.id) ?? [])
        .sort((a, b) => (b.vote_date ?? '').localeCompare(a.vote_date ?? ''))[0]
      return { ...l, lastVote: last ?? null }
    })

  // Batched extras for the carousel decks: chamber votes/status, initiator
  // lists (caption), and per-vote deviation counts (deviation slide).
  const topIds = top.map(l => l.id)
  const [{ data: statuses }, { data: initiators }] = await Promise.all([
    db.from('law_status').select('*').in('law_id', topIds),
    db.from('law_initiators').select('law_id, role_raw, party_raw').in('law_id', topIds),
  ])
  const statusByLaw = new Map((statuses ?? []).map(s => [s.law_id, s as LawStatus]))
  const { data: stageRows } = await db.from('initiatives').select('law_id, stage, chamber_first').in('law_id', topIds)
  const stageByLaw = new Map((stageRows ?? []).map(r => [r.law_id as string,
    { stage: r.stage as string | null, chamber_first: r.chamber_first as 'senate' | 'deputies' | null }]))
  const voteIds = (statuses ?? [])
    .flatMap(s => [s.senate_vote_id, s.camera_vote_id])
    .filter((v): v is string => Boolean(v))
  const { data: devRows } = voteIds.length
    ? await db.from('politician_votes').select('vote_id').in('vote_id', voteIds).eq('party_line_deviation', true)
    : { data: [] }
  const devByVote = new Map<string, number>()
  for (const r of devRows ?? []) devByVote.set(r.vote_id, (devByVote.get(r.vote_id) ?? 0) + 1)

  return top.map(l => {
    const status = statusByLaw.get(l.id) ?? null
    let devVote: string | null = null, devCount = 0
    for (const vid of [status?.senate_vote_id, status?.camera_vote_id]) {
      if (vid && (devByVote.get(vid) ?? 0) > devCount) { devVote = vid; devCount = devByVote.get(vid)! }
    }
    const initiator = initiatorLineFromRows(l.initiator_type,
      (initiators ?? []).filter(r => r.law_id === l.id))
    return {
      ...l,
      slides: status ? lawSlides(status, devVote, Boolean(l.explainer?.titlu || l.headline), stageByLaw.get(l.id) ?? null, Boolean(l.initiator_type)) : ([] as Slide[]),
      carouselCaption: status ? lawCarouselCaption(status, { initiator, devCount, headline: l.headline ?? l.explainer?.titlu, body: l.explainer?.rezumat, category: l.law_category }) : null,
    }
  })
}

type Candidate = Awaited<ReturnType<typeof fetchCandidates>>[number]

function lawCaption(l: Candidate): string {
  // lead with the catchy AI headline when present — the hook people read
  const lines = [l.headline ? l.headline : `${l.code}, pe scurt`, '']
  if (l.summary) lines.push(l.summary.length > 500 ? l.summary.slice(0, 497).trimEnd() + '…' : l.summary, '')
  if (l.presidential_status && STATUS_LINE[l.presidential_status]) {
    lines.push(STATUS_LINE[l.presidential_status], '')
  } else if (l.lastVote) {
    const ch = l.lastVote.chamber === 'senate' ? 'Senat' : 'Camera Deputaților'
    const oc = l.lastVote.outcome === 'respins' ? 'Respinsă' : 'Adoptată'
    lines.push(`${oc} în ${ch}: ${l.lastVote.for_count ?? 0} pentru, ${l.lastVote.against_count ?? 0} împotrivă.`, '')
  }
  lines.push(`Cum a votat fiecare parlamentar: ${SITE}/legi/${l.id}, link în bio.`, '', hashtags(l.law_category))
  return lines.join('\n')
}

/** The recent decisive event that put this law on the candidates list. */
function qualifyingEvent(l: Candidate): string {
  if (l.presidential_status && l.presidential_date) {
    return `${EVENT_LABEL[l.presidential_status] ?? l.presidential_status} · ${roDate(l.presidential_date)}`
  }
  if (l.lastVote) {
    const ch = l.lastVote.chamber === 'senate' ? 'Senat' : 'Cameră'
    return `vot final ${ch} (${l.lastVote.outcome ?? '—'}) · ${roDate(l.lastVote.vote_date)}`
  }
  return ''
}

// ── "laws of the week": everything with activity in the last 7 days ──────────
// The candidate sections cap at top-10 by interest; this is the full list so a
// low-interest but noteworthy law (e.g. "Anul Americii") never gets missed.

type WeekLaw = {
  id: string; code: string; title: string; headline: string | null; summary: string | null
  presidential_status: string | null; interest_score: number | null
  event: string; eventDate: string
}

async function fetchWeekLaws(): Promise<WeekLaw[]> {
  const db = getDB()
  const cut = new Date(Date.now() - 7 * 86400_000).toISOString().slice(0, 10)
  const [{ data: votes }, { data: presLaws }] = await Promise.all([
    db.from('votes').select('law_id, vote_date, outcome, chamber')
      .eq('vote_type', 'vot final').not('law_id', 'is', null).gte('vote_date', cut),
    db.from('laws').select('id').gte('presidential_date', cut),
  ])
  const voteByLaw = new Map<string, { date: string; chamber: string; outcome: string | null }>()
  for (const v of (votes ?? []) as { law_id: string; vote_date: string; chamber: string; outcome: string | null }[]) {
    const cur = voteByLaw.get(v.law_id)
    if (!cur || (v.vote_date ?? '') > cur.date) voteByLaw.set(v.law_id, { date: v.vote_date, chamber: v.chamber, outcome: v.outcome })
  }
  const ids = [...new Set([...voteByLaw.keys(), ...(presLaws ?? []).map(l => l.id)])]
  if (!ids.length) return []
  const { data: laws } = await db.from('laws')
    .select('id, code, title, headline, summary, presidential_status, presidential_date, interest_score').in('id', ids)
  return (laws ?? []).map(l => {
    const v = voteByLaw.get(l.id)
    const event = l.presidential_status && l.presidential_date
      ? `${EVENT_LABEL[l.presidential_status] ?? l.presidential_status} · ${roDate(l.presidential_date)}`
      : v ? `vot final ${v.chamber === 'senate' ? 'Senat' : 'Cameră'} (${v.outcome ?? '—'}) · ${roDate(v.date)}` : ''
    const eventDate = (l.presidential_date && l.presidential_status ? l.presidential_date : v?.date) ?? ''
    return { ...l, event, eventDate }
  }).sort((a, b) => b.eventDate.localeCompare(a.eventDate))
}

// ── passed both chambers, awaiting the President — standing post pool ────────
// Not window-bound like the candidates above: a law can sit weeks between the
// second chamber's vote and promulgation, and that whole time it's postable.

/** Final votes of the previous calendar week (Mon–Sun), one row per law, for
 *  the Monday «ce a votat Parlamentul săptămâna trecută» carousel — the same
 *  window the weekcover ?kind=votate cover prints. */
async function fetchPrevWeekVotes() {
  const db = getDB()
  const now = new Date()
  const dow = now.getUTCDay() || 7
  const monday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - (dow - 1) - 7))
  const sunday = new Date(monday.getTime() + 6 * 86400_000)
  const iso = (d: Date) => d.toISOString().slice(0, 10)
  const { data } = await db.from('votes')
    .select('law_id, chamber, vote_date, for_count, against_count, outcome, laws(id, code, title, headline, summary, interest_score)')
    .eq('vote_type', 'vot final').gte('vote_date', iso(monday)).lte('vote_date', iso(sunday))
    .not('law_id', 'is', null).order('vote_date')
  const byLaw = new Map<string, { id: string; code: string; title: string; desc: string; score: number }>()
  for (const v of (data ?? []) as any[]) {
    const l = v.laws
    if (!l) continue
    const ch = v.chamber === 'senate' ? 'Senat' : 'Cameră'
    const tally = v.against_count == null ? `${v.for_count} pentru` : `${v.for_count}–${v.against_count}`
    const line = `${l.headline || l.title} (${ch}, ${tally}${v.outcome === 'respins' ? ', respins' : ''})`
    byLaw.set(l.id, { id: l.id, code: l.code, title: line, desc: l.summary || l.headline || l.title, score: l.interest_score ?? 0 })
  }
  return { range: `${monday.getUTCDate()}–${sunday.getUTCDate()} ${RO_MONTHS[sunday.getUTCMonth()]}`,
           laws: [...byLaw.values()].sort((a, b) => b.score - a.score) }
}

async function fetchAwaitingPromulgation() {
  const db = getDB()
  const { data } = await db.from('law_status')
    .select('law_id, code, title, summary, camera_vote_date, senate_vote_date, camera_for, camera_against, senate_for, senate_against')
    .eq('senate_outcome', 'adoptat').eq('camera_outcome', 'adoptat')
    .is('presidential_status', null)
  if (!data?.length) return []
  const { data: laws } = await db.from('laws')
    .select('id, headline, interest_score, interest_reason, law_category')
    .in('id', data.map(r => r.law_id))
  const extra = new Map((laws ?? []).map(l => [l.id, l]))
  return data
    .map(r => {
      const e = extra.get(r.law_id)
      const lastVote = [r.camera_vote_date, r.senate_vote_date].filter(Boolean).sort().pop() ?? ''
      return { ...r, headline: e?.headline ?? null, interest_score: e?.interest_score ?? null,
               interest_reason: e?.interest_reason ?? null, law_category: e?.law_category ?? null, lastVote }
    })
    .sort((a, b) => (b.interest_score ?? -1) - (a.interest_score ?? -1))
}

// ── weekly: tacit deadlines ──────────────────────────────────────────────────

async function fetchTacit() {
  const today = new Date().toISOString().slice(0, 10)
  const limit = new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 10)
  const { data } = await getDB().from('pending_bills')
    .select('code, title, summary, chamber, tacit_deadline, interest_score, interest_reason')
    .gte('tacit_deadline', today).lte('tacit_deadline', limit)
    .order('interest_score', { ascending: false, nullsFirst: false })
    .order('tacit_deadline', { ascending: true })
    .limit(10)
  return data ?? []
}

// ── monthly: last-month top-10 absents (matview from migration 036) ──────────

type MonthlyAbsRow = {
  politician_id: string; name: string; first_name: string; chamber: string
  party_abbr: string | null; party_color: string | null
  gov_role: string | null; context_note: string | null; mandate_start: string | null
  month: string; held: number; present: number; absent: number; absence_pct: number
}

async function fetchMonthlyAbsents() {
  const now = new Date()
  const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1)
  const month = `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, '0')}`
  const label = `${RO_MONTHS[prev.getMonth()]} ${prev.getFullYear()}`
  const monthStart = `${month}-01`
  const { data, error } = await getDB().from('politician_monthly_absences')
    .select('*').eq('month', month).eq('active', true)
  if (error) return { month, label, missing: true as const, entries: [] }
  const rows = (data ?? []) as MonthlyAbsRow[]
  // same guardrails as the poster: gov excluded, context_note excluded, seated
  // the whole month, chambers with <5 votes dropped
  const heldByChamber = new Map<string, number>()
  for (const r of rows) heldByChamber.set(r.chamber, r.held)
  const entries = rows
    .filter(r => !r.gov_role && !r.context_note
      && (r.mandate_start ?? '2000-01-01') <= monthStart
      && (heldByChamber.get(r.chamber) ?? 0) >= 5)
    .sort((a, b) => (b.absent / b.held) - (a.absent / a.held))
    .slice(0, 10)
    .map(r => ({
      n: `${r.first_name} ${r.name}`, p: r.party_abbr ?? 'IND', c: r.party_color ?? '#9e9e9e',
      ch: r.chamber === 'senate' ? 'SENAT' : 'CAMERĂ',
      a: Math.round(r.absent / r.held * 100), x: r.absent, h: r.held,
    }))
  return { month, label, missing: false as const, entries }
}

// ── most recent sitting: who did not vote that day ───────────────────────────
// Event-driven, not calendar-driven: a session opening or any sitting day is
// worth posting the day it happens, which the monthly ranking above cannot
// carry. Absence is derived — the chamber publishes who voted, so an absentee is
// a sitting deputy who appears in none of that day's roll-calls.

async function fetchRecentSitting() {
  const db = getDB()
  const { data: last } = await db.from('votes')
    .select('vote_date').eq('chamber', 'deputies')
    .order('vote_date', { ascending: false }).limit(1)
  const date = last?.[0]?.vote_date as string | undefined
  if (!date) return null

  const [{ data: dayVotes }, { data: deputies }] = await Promise.all([
    db.from('votes').select('id, description').eq('chamber', 'deputies').eq('vote_date', date),
    db.from('politicians').select('id, gov_role, parties(abbreviation)')
      .eq('chamber', 'deputies').eq('active', true).limit(1000),
  ])
  const voteIds = (dayVotes ?? []).map(v => v.id as string)
  if (!voteIds.length || !deputies?.length) return null

  const present = new Set<string>()
  for (const id of voteIds) {
    const { data } = await db.from('politician_votes').select('politician_id').eq('vote_id', id).limit(1000)
    for (const r of data ?? []) present.add(r.politician_id as string)
  }

  type Row = { id: string; gov_role: string | null; parties: { abbreviation: string } | null }
  const rows = deputies as unknown as Row[]
  const absent = rows.filter(d => !present.has(d.id))
  const seats = new Map<string, number>()
  const missing = new Map<string, number>()
  for (const d of rows) {
    const a = d.parties?.abbreviation ?? 'IND'
    seats.set(a, (seats.get(a) ?? 0) + 1)
  }
  for (const d of absent) {
    const a = d.parties?.abbreviation ?? 'IND'
    missing.set(a, (missing.get(a) ?? 0) + 1)
  }
  const parties = [...seats.entries()]
    .map(([abbr, s]) => ({ abbr, absent: missing.get(abbr) ?? 0, seats: s,
                           pct: Math.round(((missing.get(abbr) ?? 0) / s) * 100) }))
    .sort((a, b) => b.pct - a.pct)

  const [y, m, d] = date.split('-')
  const label = `${Number(d)} ${RO_MONTHS[Number(m) - 1]} ${y} · camera deputaților`
  return {
    date, label, voteIds,
    descriptions: (dayVotes ?? []).map(v => (v.description as string | null) ?? '').filter(Boolean),
    absent: absent.length, total: rows.length,
    ministers: absent.filter(d => d.gov_role).length,
    parties,
  }
}

// ── month options for the period pickers ─────────────────────────────────────
// dec 2024 (mandate start) → last complete month, newest first.
function monthOptions(): { value: string; label: string }[] {
  const now = new Date()
  const out: { value: string; label: string }[] = []
  // start from last complete month, walk back to 2024-12
  let y = now.getFullYear(), m = now.getMonth() - 1 // 0-indexed, prev month
  if (m < 0) { m = 11; y -= 1 }
  while (y > 2024 || (y === 2024 && m >= 11)) {
    out.push({ value: `${y}-${String(m + 1).padStart(2, '0')}`, label: `${RO_MONTHS[m]} ${y}` })
    m -= 1
    if (m < 0) { m = 11; y -= 1 }
  }
  return out
}

// ── page ─────────────────────────────────────────────────────────────────────

function Section({ title, cadence, hint, id, children }: {
  title: string; cadence: string; hint?: string; id?: string; children: React.ReactNode
}) {
  return (
    <section className="mt-10 scroll-mt-4" id={id}>
      <div className="flex items-baseline gap-2 flex-wrap">
        <h2 className="text-[15px] font-bold">{title}</h2>
        <span className="text-[10px] uppercase tracking-wider font-semibold text-faint border border-rim rounded px-1.5 py-px">{cadence}</span>
      </div>
      {hint && <p className="text-[12px] text-faint mt-0.5">{hint}</p>}
      <div className="mt-3">{children}</div>
    </section>
  )
}

function CandidateBlock({ l, i }: { l: Candidate; i: number }) {
  return (
    <div className="border border-rim rounded-xl p-4">
      <div className="flex items-baseline gap-2 flex-wrap mb-3">
        <span className="text-[13px] font-bold">{l.code}</span>
        <span className="text-[11px] font-medium text-adoptat">{qualifyingEvent(l)}</span>
        {l.interest_score != null && (
          <span className="text-[11px] text-faint">interes {l.interest_score}/100{l.interest_reason ? ` — ${l.interest_reason}` : ''}</span>
        )}
      </div>
      <p className="text-[12.5px] text-muted mb-3">{l.title.length > 160 ? l.title.slice(0, 157) + '…' : l.title}</p>
      {l.slides.length > 0 ? (
        // dynamic URLs — suffix already starts with "og/" → /api/<suffix>
        <CarouselPublishCard
          slides={l.slides.map(s => ({ url: `${SITE}/api/${s.suffix}`, label: s.label }))}
          initialCaption={l.carouselCaption ?? lawCaption(l)}
        />
      ) : (
        <PublishCard image={`${SITE}/api/og/summarycard?id=${l.id}`}
                     initialCaption={lawCaption(l)} />
      )}
    </div>
  )
}

export default async function AdminPage({ searchParams }: {
  searchParams: Promise<{ img?: string; cap?: string }>
}) {
  // Auth via httpOnly cookie (set by /api/admin/login) — no key in the URL.
  if (!(await isAdmin())) return <AdminLogin />
  const sp = await searchParams

  const today = new Date().toISOString().slice(0, 10)
  const thisMonth = today.slice(0, 7)
  // hourly cache-bust for the period cards: the matview can be refreshed
  // mid-day, so a date-only bust could serve stale (all-caps) names all day
  const cardBust = new Date().toISOString().slice(0, 13).replace(/[-:T]/g, '')
  const db = getDB()

  const [candidates, weekLaws, tacit, monthlyAbs, recentSitting, allSwitchers, awaiting, { data: todayVotes }, prevWeek] = await Promise.all([
    fetchCandidates(),
    fetchWeekLaws(),
    fetchTacit(),
    fetchMonthlyAbsents(),
    fetchRecentSitting(),
    getSwitchers(),
    fetchAwaitingPromulgation(),
    db.from('votes').select('law_id, chamber, outcome, laws(id, code, title)')
      .eq('vote_type', 'vot final').eq('vote_date', today).not('law_id', 'is', null),
    fetchPrevWeekVotes(),
  ])

  const promulgated = candidates.filter(l => l.presidential_status === 'promulgat')
  const returned = candidates.filter(l => l.presidential_status === 'retrimis' || l.presidential_status === 'sesizat_ccr')
  const voteOnly = candidates.filter(l => !l.presidential_status)

  const monthSwitchers = allSwitchers.filter((s: Switcher) => {
    const last = s.segments[s.segments.length - 1]
    return last && (last.from_date ?? '').startsWith(thisMonth)
  })
  const todaySwitchers = allSwitchers.filter((s: Switcher) => {
    const last = s.segments[s.segments.length - 1]
    return last && last.from_date === today
  })

  const prefillImg = b64urlDecode(sp.img)
  const prefillCap = b64urlDecode(sp.cap)

  // month options for the period pickers: dec 2024 → last complete month, newest first
  const recentMonths = monthOptions()

  // traseiști per month (current month first) — a switcher lands in the month
  // of their LATEST hop, mirroring the switchcard og route's ?month= filter
  const nowD = new Date()
  const thisMonthLabel = `${RO_MONTHS[nowD.getMonth()]} ${nowD.getFullYear()}`
  const switchMonths = [{ value: thisMonth, label: thisMonthLabel }, ...recentMonths].map(m => ({
    ...m,
    entries: allSwitchers
      .filter((s: Switcher) => (s.segments[s.segments.length - 1]?.from_date ?? '').startsWith(m.value))
      .map((s: Switcher) => ({
        name: `${s.first_name} ${s.name}`,
        chamber: s.chamber === 'senate' ? 'Senat' : 'Cameră',
        from: s.segments[s.segments.length - 2]?.abbreviation ?? '?',
        to: s.segments[s.segments.length - 1]?.abbreviation ?? '?',
      })),
  }))
  // this week's promulgated laws → the select-and-post carousel. `desc` (the
  // plain-language summary) is shown for picking; `title` (headline/official)
  // is the shorter caption line.
  const weekPromulgated = weekLaws
    .filter(l => l.presidential_status === 'promulgat')
    .map(l => ({ id: l.id, code: l.code, title: l.headline || l.title, desc: l.summary || l.headline || l.title }))

  const tacitCaption = tacit.length ? [
    'Legi care pot trece tacit, fără niciun vot', '',
    'Dacă termenul constituțional expiră fără vot, proiectul e considerat adoptat automat (art. 75). Termene care expiră în următoarele 7 zile:', '',
    ...tacit.map((b, i) => `${i + 1}. ${b.summary || b.title || b.code} (${b.code}, ${b.chamber === 'senate' ? 'Senat' : 'Cameră'}), termen ${roDate(b.tacit_deadline)}`),
    '', `Lista completă: ${SITE}/tacite`, '', HASHTAGS,
  ].join('\n') : ''

  const switchCaption = monthSwitchers.length ? [
    `Cine a schimbat partidul, ${RO_MONTHS[new Date().getMonth()]} ${new Date().getFullYear()}`, '',
    ...monthSwitchers.map(s => {
      const from = s.segments[s.segments.length - 2], to = s.segments[s.segments.length - 1]
      return `• ${s.first_name} ${s.name} (${s.chamber === 'senate' ? 'Senat' : 'Cameră'}): ${from?.abbreviation ?? '?'} → ${to?.abbreviation ?? '?'}`
    }),
    '', `Parcursul fiecăruia: ${SITE}/schimbari-afiliere`, '', HASHTAGS,
  ].join('\n') : ''

  // Cumulative "de la alegeri" — the launch stat (origin → current party).
  const switchNoun = allSwitchers.some((s: Switcher) => s.chamber === 'senate') ? 'parlamentari' : 'deputați'
  const switchAllCaption = allSwitchers.length ? [
    `${allSwitchers.length} ${switchNoun} și-au schimbat partidul de la alegeri`, '',
    ...allSwitchers.slice(0, 12).map(s => {
      const from = s.segments[0], to = s.segments[s.segments.length - 1]
      return `• ${s.first_name} ${s.name}: ${from?.abbreviation ?? '?'} → ${to?.abbreviation ?? '?'}`
    }),
    ...(allSwitchers.length > 12 ? ['…și alții.'] : []),
    '', `Parcursul fiecăruia: ${SITE}/schimbari-afiliere`, '', HASHTAGS,
  ].join('\n') : ''

  return (
    <div className="max-w-[860px]">
      <div className="flex items-start justify-between gap-4">
        <h1 className="text-xl font-bold">Postări — alege și publică</h1>
        <LogoutButton />
      </div>
      <p className="text-[13px] text-muted mt-1">
        Publicarea merge direct pe @vot.romania — butonul cere o a doua apăsare de confirmare.
        Nimic nu se postează singur.
      </p>

      <PostingCalendar />

      {/* the "laws of the week" button — full list, nothing capped/missed */}
      <details className="mt-5 border border-rim rounded-xl overflow-hidden">
        <summary className="cursor-pointer select-none px-4 py-3 text-[13px] font-semibold bg-surface hover:bg-raised transition-colors">
          Legile săptămânii, tot ce a mișcat în ultimele 7 zile ({weekLaws.length})
        </summary>
        <div className="divide-y divide-rim border-t border-rim">
          {weekLaws.length === 0 && <p className="px-4 py-3 text-[12px] text-faint">Nimic în ultimele 7 zile (recess).</p>}
          {weekLaws.map(l => (
            <a key={l.id} href={`${SITE}/legi/${l.id}`} target="_blank" rel="noopener noreferrer"
               className="flex items-baseline gap-2 px-4 py-2 hover:bg-raised transition-colors">
              <span className="text-[12px] font-bold font-mono flex-shrink-0 w-24">{l.code}</span>
              <span className="text-[11px] text-adoptat flex-shrink-0 w-40 truncate">{l.event}</span>
              <span className="text-[12px] text-muted truncate flex-1">{l.headline || l.title}</span>
              {l.interest_score != null && <span className="text-[11px] text-faint flex-shrink-0">interes {l.interest_score}</span>}
            </a>
          ))}
        </div>
        <p className="px-4 py-2 text-[11px] text-faint border-t border-rim">
          Cele cu scor mare apar deja ca postări gata mai jos. Pentru oricare alta, cere-mi să o adaug —
          slide-urile se randează live, fără pre-render.
        </p>
      </details>

      {(prefillImg || prefillCap) && (
        <Section title="Din emailul de aprobare" cadence="email">
          <ManualPublish initialImages={prefillImg} initialCaption={prefillCap} />
        </Section>
      )}

      {(todayVotes ?? []).length + todaySwitchers.length > 0 && (
        <Section id="sect-today" title="Astăzi" cadence="zilnic"
                 hint="Voturi finale de azi și schimbări de partid de azi — de regulă story (fără caption, 24h), dar ai și butonul de post.">
          <div className="flex flex-col gap-6">
            {(todayVotes ?? []).map((v: any) => (
              <div key={v.law_id} className="border border-rim rounded-xl p-4">
                <p className="text-[12.5px] font-medium mb-2">
                  {v.laws?.code} — vot final {v.chamber === 'senate' ? 'Senat' : 'Cameră'} ({v.outcome})
                </p>
                <PublishCard image={`${SITE}/api/og/summarycard?id=${v.law_id}&v=${CARD_V}`}
                             initialCaption={`${v.laws?.code} — vot final azi în ${v.chamber === 'senate' ? 'Senat' : 'Camera Deputaților'} (${v.outcome}).\n\nDetalii: ${SITE}/legi/${v.law_id} (link în bio)\n\n${'#parlament #transparență #românia #laButoane'}`} />
              </div>
            ))}
            {todaySwitchers.length > 0 && (
              <div className="border border-rim rounded-xl p-4">
                <p className="text-[12.5px] font-medium mb-2">Schimbare de partid azi: {todaySwitchers.map(s => `${s.first_name} ${s.name}`).join(', ')}</p>
                <PublishCard image={`${SITE}/api/og/switchcard?month=${thisMonth}`} initialCaption={switchCaption} />
              </div>
            )}
          </div>
        </Section>
      )}

      <Section id="sect-week" title={`Ce a votat Parlamentul săptămâna trecută (${prevWeek.range})`} cadence="luni"
               hint="Toate voturile finale din săptămâna calendaristică trecută, sortate după interes. Bifează ce intră în carusel — coperta e weekcover ?kind=votate.">
        {prevWeek.laws.length === 0 ? (
          <p className="text-[13px] text-faint">Niciun vot final săptămâna trecută.</p>
        ) : (
          <div className="border border-rim rounded-xl p-4">
            <WeekSelectionCard site={SITE} coverKind="votate"
              captionHeader={`Ce a votat Parlamentul săptămâna trecută (${prevWeek.range})`}
              captionOutro={`Un vot final nu înseamnă încă lege — urmează cealaltă cameră sau Președintele. Fiecare, explicată pe ${SITE} (link în bio)`}
              laws={prevWeek.laws} />
          </div>
        )}
      </Section>

      <Section id="sect-promulgate" title="Promulgate de Președinte" cadence="săptămânal"
               hint={`Legi promulgate în ultimele ${CANDIDATE_DAYS} zile, sortate după interes. Fiecare carusel e gata de publicat — slide-urile se randează live.`}>
        <div className="flex flex-col gap-6">
          {promulgated.length === 0 && <p className="text-[13px] text-faint">Nicio promulgare recentă.</p>}
          {promulgated.map((l, i) => <CandidateBlock key={l.id} l={l} i={i} />)}
        </div>
      </Section>

      <Section title="Retrimise / contestate de Președinte" cadence="săptămânal"
               hint="Legi retrimise în Parlament sau trimise la CCR — de obicei cele mai controversate.">
        <div className="flex flex-col gap-6">
          {returned.length === 0 && <p className="text-[13px] text-faint">Nimic retrimis sau contestat recent.</p>}
          {returned.map((l, i) => <CandidateBlock key={l.id} l={l} i={i} />)}
        </div>
      </Section>

      {voteOnly.length > 0 && (
        <Section title="Vot final recent (încă la Președinte)" cadence="săptămânal">
          <div className="flex flex-col gap-6">
            {voteOnly.map((l, i) => <CandidateBlock key={l.id} l={l} i={i} />)}
          </div>
        </Section>
      )}

      <Section id="sect-parlament" title="Trecute de ambele camere săptămâna asta" cadence="săptămânal"
               hint="Votul final decisiv în ultimele 7 zile — acum la Președinte. Bifează ce vrei să incluzi → un carusel (coperta + un slide per lege).">
        <div className="border border-rim rounded-xl p-4">
          <WeekSelectionCard site={SITE} coverKind="parlament"
            captionHeader="Trecute de Parlament săptămâna asta, acum la Președinte pentru promulgare"
            captionOutro={`Pot fi promulgate, retrimise sau contestate la CCR. Fiecare, explicată pe ${SITE} (link în bio)`}
            laws={awaiting
              .filter(l => l.lastVote >= new Date(Date.now() - 7 * 86400_000).toISOString().slice(0, 10))
              .map(l => ({ id: l.law_id, code: l.code, title: l.headline || l.title,
                           desc: l.headline || l.summary || l.title }))} />
        </div>
      </Section>

      <Section title="Adoptate de ambele camere — așteaptă promulgarea" cadence="oricând"
               hint="Trecute de Senat și Cameră, încă nesemnate de Președinte — postabile oricând, sortate după interes. Nu sunt legi încă: pot fi retrimise sau contestate la CCR.">
        {awaiting.length === 0 ? (
          <p className="text-[13px] text-faint">Nimic în așteptare la Președinte.</p>
        ) : (
          <div className="flex flex-col gap-6">
            {awaiting.slice(0, 12).map(l => (
              <div key={l.law_id} className="border border-rim rounded-xl p-4">
                <div className="flex items-baseline gap-2 flex-wrap mb-3">
                  <span className="text-[13px] font-bold">{l.code}</span>
                  <span className="text-[11px] font-medium text-adoptat">ultimul vot final · {roDate(l.lastVote)}</span>
                  {l.interest_score != null && (
                    <span className="text-[11px] text-faint">interes {l.interest_score}/100{l.interest_reason ? ` — ${l.interest_reason}` : ''}</span>
                  )}
                </div>
                <p className="text-[12.5px] text-muted mb-3">{(l.headline || l.title).length > 160 ? (l.headline || l.title).slice(0, 157) + '…' : (l.headline || l.title)}</p>
                <PublishCard image={`${SITE}/api/og/summarycard?id=${l.law_id}&v=${CARD_V}`}
                             initialCaption={[
                               l.headline ? l.headline : `${l.code}, pe scurt`, '',
                               ...(l.summary ? [l.summary.length > 500 ? l.summary.slice(0, 497).trimEnd() + '…' : l.summary, ''] : []),
                               `Adoptată de ambele camere (Senat ${l.senate_for ?? '–'}–${l.senate_against ?? '–'}, Cameră ${l.camera_for ?? '–'}–${l.camera_against ?? '–'}). Urmează promulgarea sau, eventual, retrimiterea/CCR.`, '',
                               `Cum a votat fiecare parlamentar: ${SITE}/legi/${l.law_id}, link în bio.`, '', hashtags(l.law_category),
                             ].join('\n')} />
              </div>
            ))}
          </div>
        )}
      </Section>

      <Section id="sect-tacit" title="Pe cale să treacă tacit (≤ 7 zile)" cadence="săptămânal"
               hint="Termene constituționale care expiră în 7 zile — cele mai fierbinți primele (scor AI din expunerea de motive), la egalitate cel mai apropiat termen.">
        {tacit.length === 0 ? (
          <p className="text-[13px] text-faint">Niciun termen tacit în următoarele 7 zile.</p>
        ) : (
          <div className="border border-rim rounded-xl p-4">
            <PublishCard image={`${SITE}/api/og/tacitlist?d=${today}`} initialCaption={tacitCaption} />
          </div>
        )}
      </Section>

      {recentSitting && (
        <Section title={`Absenți la ultima ședință — ${recentSitting.date}`} cadence="la fiecare ședință"
                 hint="Cine nu apare în apelul nominal la niciun vot din ziua aia. Se actualizează singur la următoarea ședință; membrii Guvernului sunt numărați, dar semnalați separat, fiindcă absența lor e structurală.">
          <div className="border border-rim rounded-xl p-4">
            <PublishCard
              // sv = design version. og responses are immutable and the edge
              // copy lives 6h, so an hourly bust is not enough on its own: the
              // hour's URL is already cached when a redesign ships, and the
              // button keeps showing the previous card until it expires. Bump
              // this whenever session-open-card.tsx changes.
              image={`${SITE}/api/og/sessioncard?v=${recentSitting.voteIds.join(',')}`
                     + `&sv=2&b=${cardBust}`}
              initialCaption={[
                `${recentSitting.absent} din ${recentSitting.total} de deputați nu apar în apelul nominal la niciunul dintre cele ${recentSitting.voteIds.length === 1 ? 'vot' : `${recentSitting.voteIds.length} voturi`} din ${recentSitting.date}.`,
                '',
                'Raportat la propriile mandate: ' + recentSitting.parties.slice(0, 3)
                  .map(p => `${p.abbr} ${p.absent} din ${p.seats} (${p.pct}%)`).join(', ') + '.',
                ...(recentSitting.ministers
                  ? ['', `${recentSitting.ministers} dintre cei absenți sunt membri ai Guvernului, care nu votează în plen.`]
                  : []),
                '',
                'Camera publică doar cine a votat, nu cine a lipsit — cifra acoperă deci și absența din sală și prezența fără vot exprimat.',
                '',
                'Lista completă pe nume, pentru fiecare vot: la-butoane.ro',
              ].join('\n')}
            />
            <p className="text-[12px] text-muted mt-3">
              Voturile din ziua aia: {recentSitting.descriptions.map(d => d.split('\n')[0]).join(' · ') || '—'}
            </p>
          </div>
        </Section>
      )}

      <Section id="sect-absents" title="Absențe — clasament" cadence="lunar / mandat"
               hint="Alege perioada: tot mandatul sau o lună anume. Fără membri ai Guvernului, fără cei cu notă de context, doar mandate întregi.">
        {monthlyAbs.missing ? (
          <p className="text-[13px] text-respins">Tabelul „politician_monthly_absences" lipsește — rulează migrația 036 în Supabase SQL editor.</p>
        ) : (
          <div className="border border-rim rounded-xl p-4">
            <PeriodCard site={SITE} kind="absente" months={recentMonths} bust={cardBust} />
            <div className="mt-4 pt-4 border-t border-rim">
              <p className="text-[12px] text-faint mb-2">
                Înainte de publicare: research web pe top 10 — există motive legitime (concediu medical,
                delegație, demisie) care ar trebui să-i scoată din clasament?
              </p>
              <AbsenceResearch months={recentMonths} />
            </div>
          </div>
        )}
      </Section>

      <Section title={`Traseiști — de la alegeri (${allSwitchers.length}) · pt. lansare`} cadence="cumulativ"
               hint="Statul cumulativ de la începutul mandatului (origine→partid actual). Un card sau carusel (8 nume/slide) care acoperă pe toți. Bun de lead la lansare.">
        {allSwitchers.length === 0 ? (
          <p className="text-[13px] text-faint">Niciun traseist confirmat încă.</p>
        ) : allSwitchers.length <= 8 ? (
          <div className="border border-rim rounded-xl p-4">
            {/* v=count busts next/og's immutable cache when the roster changes */}
            <PublishCard image={`${SITE}/api/og/switchcard?all=1&v=${allSwitchers.length}`} initialCaption={switchAllCaption} />
          </div>
        ) : (
          <div className="border border-rim rounded-xl p-4">
            <CarouselPublishCard
              slides={Array.from({ length: Math.ceil(allSwitchers.length / 8) }, (_, i) => ({
                url: `${SITE}/api/og/switchcard?all=1&page=${i}&v=${allSwitchers.length}`,
                label: `Slide ${i + 1}`,
              }))}
              initialCaption={switchAllCaption}
            />
          </div>
        )}
      </Section>

      <Section id="sect-switchers" title="Traseiști — pe lună" cadence="lunar"
               hint="Alege luna — cardul arată cine a trecut la alt partid în luna aia (în paranteză, câți).">
        <div className="border border-rim rounded-xl p-4">
          <SwitchMonthCard site={SITE} months={switchMonths} hashtags={HASHTAGS} />
        </div>
      </Section>

      <Section id="sect-matrix" title="Matricea partidelor" cadence="lunar / mandat"
               hint="Cine votează cu cine, pe voturile disputate. Alege perioada: tot mandatul sau o lună anume.">
        <div className="border border-rim rounded-xl p-4">
          <PeriodCard site={SITE} kind="matrice" months={recentMonths} bust={cardBust} />
        </div>
      </Section>

      <Section title="Legi promulgate săptămâna aceasta" cadence="săptămânal"
               hint="Bifează ce vrei să incluzi → se postează ca un carusel (un slide per lege).">
        <div className="border border-rim rounded-xl p-4">
          <WeekSelectionCard site={SITE} laws={weekPromulgated} />
        </div>
      </Section>

      <Section title="Postare manuală" cadence="oricând"
               hint={`Orice URL de card de pe ${SITE} — un URL pe linie, 2+ = carusel.`}>
        <div className="border border-rim rounded-xl p-4">
          <ManualPublish />
        </div>
      </Section>
      <div className="mb-8" />
    </div>
  )
}
