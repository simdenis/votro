import Link from 'next/link'
import { coverColor } from '@/lib/category-colors'
import type { Metadata } from 'next'
import { pageMeta } from '@/lib/og-preview'
import { getDB } from '@/lib/supabase'
import { lawSlug, personSlug, plainSummary, todayRo, formatDate, recessUntil, compressOfficialTitle } from '@/lib/utils'
import { AbsenceTop } from '@/components/absence-top'
import { daysLeft } from '@/components/deadline-badge'
import { CountyMap } from '@/components/county-map'
import { getCountyLeaders } from '@/lib/county-leaders'
import { getTacitHeadlines } from '@/lib/tacit-headlines'
import { NewsletterForm } from '@/components/newsletter-form'

// ISR: CDN-cache the homepage for 10 min instead of rendering from origin on
// every hit — votes change daily at most, so freshness is unaffected while
// Fast Origin Transfer drops sharply.
export const revalidate = 600

// Calendar days in Romania, not hours: a law promulgated yesterday evening is «ieri»
// at 08:00 today. Older than a week falls back to the full date.
function dayAgo(date: string): string {
  const days = Math.round((Date.parse(todayRo()) - Date.parse(date.slice(0, 10))) / 86_400_000)
  if (days <= 0) return 'azi'
  if (days === 1) return 'ieri'
  if (days < 7) return `acum ${days} zile`
  return formatDate(date)
}
// absolute: the "%s | LaButoane" template would burn the homepage SERP line on "Acasă"
export const metadata: Metadata = { title: { absolute: 'LaButoane: cum votează deputații și senatorii' }, ...pageMeta('home', 'LaButoane: cum votează deputații și senatorii') }

const ABS_COLS = 'politician_id, name, first_name, party_abbr, party_color, presence_pct, chamber_votes, context_note'

async function getAbsenceTop(db: ReturnType<typeof getDB>): Promise<{ senators: unknown[]; deputies: unknown[] }> {
  const { data } = await db.from('scrape_meta').select('value').eq('key', 'absence_top').maybeSingle()
  try {
    const v = data?.value ? JSON.parse(data.value) : null
    if (v?.senators?.length && v?.deputies?.length) return v
  } catch { /* fall through to the live query */ }
  const live = (view: string) => db.from(view).select(ABS_COLS)
    .eq('active', true).is('gov_role', null).is('context_note', null)
    .order('presence_pct', { ascending: true }).limit(15)
  const [s, d] = await Promise.all([live('senator_stats'), live('deputy_stats')])
  return { senators: s.data ?? [], deputies: d.data ?? [] }
}

type Decided = { law_id: string; code: string; text: string; date: string | null; category: string | null }

async function decided(db: ReturnType<typeof getDB>, stage: 'promulgat' | 'respins_definitiv'): Promise<Decided[]> {
  const { data } = await db.from('initiatives')
    .select('law_id, stage_date, laws(code, headline, summary, title, law_category, explainer)')
    .eq('stage', stage).not('law_id', 'is', null)
    .order('stage_date', { ascending: false }).limit(4)
  type Row = { law_id: string; stage_date: string | null; laws: { code: string; headline: string | null; summary: string | null; title: string; law_category: string | null; explainer: { titlu?: string } | null } | null }
  return ((data ?? []) as unknown as Row[]).filter(r => r.laws).map(r => ({
    law_id: r.law_id,
    code: r.laws!.code,
    // the plain explainer title first: the headlines lean clickbait (owner, 2026-12-05)
    text: r.laws!.explainer?.titlu || r.laws!.headline || plainSummary(r.laws!.summary) || compressOfficialTitle(r.laws!.title),
    date: r.stage_date,
    category: r.laws!.law_category,
  }))
}

export default async function Dashboard() {
  const db = getDB()

  // Romania's date, not UTC — after RO midnight (but before UTC midnight) the
  // UTC date is yesterday, which would keep just-expired tacit deadlines alive.
  const today = todayRo()
  const [promLaws, rejLaws, abs, r9, r10, leaders, tacitHeads] = await Promise.all([
    // Decided recently: the last laws promulgated and the last ones rejected for
    // good (initiatives.stage, dated by stage_date), shown side by side. Short
    // headline when the law has one, else the plain summary.
    decided(db, 'promulgat'),
    decided(db, 'respins_definitiv'),
    // Absențe — precomputed daily by scraper/absence_top.py (scrape_meta.absence_top):
    // the live sort over the stats views times out under anon often enough to cache
    // an empty chamber. Same guards: no gov_role, no context_note (a teaser has no
    // room for the ⓘ caveat). Falls back to the live query when the row is missing.
    getAbsenceTop(db),
    // Legi tacite — soonest upcoming constitutional deadlines (art. 75). The one
    // thing that doesn't stop during recess, so it belongs on the homepage.
    db.from('pending_bills').select('id, code, title, summary, tacit_deadline')
      .not('tacit_deadline', 'is', null).gte('tacit_deadline', today)
      .order('tacit_deadline', { ascending: true }).limit(5),
    // Latest final vote — only its date, for the recess banner.
    db.from('votes').select('vote_date')
      .eq('vote_type', 'vot final').not('law_id', 'is', null)
      .order('vote_date', { ascending: false }).limit(1),
    getCountyLeaders(),
    getTacitHeadlines(),
  ])

  type LowPresence = { politician_id: string; name: string; first_name: string; party_abbr: string; party_color: string; presence_pct: number; chamber_votes: number | null; context_note: string | null; href: string }
  // Split by chamber: a senator and a deputy have different denominators, so
  // ranking them in one list mixes incomparable numbers.
  const absSenators: LowPresence[] = (abs.senators as Omit<LowPresence, 'href'>[])
    .map(s => ({ ...s, href: `/senatori/${personSlug(s.first_name, s.name)}` }))
    .sort((a, b) => a.presence_pct - b.presence_pct)
  const absDeputies: LowPresence[] = (abs.deputies as Omit<LowPresence, 'href'>[])
    .map(s => ({ ...s, href: `/deputati/${personSlug(s.first_name, s.name)}` }))
    .sort((a, b) => a.presence_pct - b.presence_pct)
  const tacitBills = (r9.data ?? []) as { id: string; code: string; title: string | null; summary: string | null; tacit_deadline: string | null }[]
  // Recess banner (art. 66: parliament breaks Jul–Aug and Jan). Show it only
  // when there's genuinely no recent activity — extraordinary sessions happen.
  const lastVoteDate = (r10.data as { vote_date: string }[] | null)?.[0]?.vote_date
  const quiet  = lastVoteDate ? Date.now() - new Date(lastVoteDate).getTime() > 7 * 86_400_000 : true
  const recess = quiet ? recessUntil() : null

  return (
    <div>



      {/* ── Hero + feeds on the left, sidebar on the right, ending together ── */}
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-x-12 gap-y-10 items-start">

        {/* Recently promulgated laws — the "it's now law" feed, in plain language */}
        <section className="min-w-0">
          <header className="mb-10">
        <p className="text-xs text-faint mb-2.5">
          Parlamentul României · Legislatura 2024–2028
        </p>
        <h1 className="font-serif text-[30px] sm:text-[40px] font-normal tracking-[-0.01em] leading-[1.05] text-foreground">
          Cum votează Parlamentul?
        </h1>
        {/* One line above the fold; sources and neutrality live on /despre */}
        <p className="text-[15px] text-muted leading-relaxed mt-3.5 max-w-2xl">
          Cum votează fiecare senator și deputat. Date oficiale, actualizate zilnic.{' '}
          <Link href="/despre#in-presa" className="text-faint hover:text-foreground">Citat de Edupedu.ro</Link>
        </p>

        {/* Search-anything: many visitors arrive wanting one person or one law.
            Plain GET form → /cautare (works with no JS). Covers name, party, code. */}
        <form action="/cautare" method="GET" className="mt-6 max-w-2xl" role="search">
          <div className="flex border border-foreground rounded-none focus-within:ring-1 focus-within:ring-foreground">
            <div className="relative flex-1 min-w-0">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="absolute left-3.5 top-1/2 -translate-y-1/2 text-faint pointer-events-none">
                <circle cx="11" cy="11" r="8" /><path d="m21 21-4.35-4.35" />
              </svg>
              <input
                name="q"
                type="search"
                aria-label="Caută un parlamentar, un partid sau o lege"
                placeholder="Caută un parlamentar, un partid sau o lege…"
                className="w-full bg-surface rounded-none pl-10 pr-3 py-3 text-[15px] text-foreground placeholder:text-faint focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="btn-tactile shrink-0 px-5 sm:px-6 py-3 text-[14px] font-semibold text-white"
              style={{ background: 'var(--sidebar-bg)' }}
            >
              Caută
            </button>
          </div>
        </form>
          </header>

          {recess && (
            <div className="border-t border-rim mb-6 py-3">
              <p className="text-[13.5px] text-foreground font-medium">Parlamentul e în vacanță</p>
              <p className="text-[12px] text-muted mt-0.5 leading-relaxed">
                Sesiunea ordinară se reia pe {recess}, așa că nu se dau voturi noi
                {lastVoteDate ? `; ultimul a fost pe ${formatDate(lastVoteDate)}` : ''}. Termenele legilor
                tacite curg în continuare.
              </p>
            </div>
          )}

          {/* Legi tacite — the hero. Nobody else tracks tacit adoption, and the
              deadlines keep running during recess, so this is the live story
              when the plenary is quiet. Kept above the promulgated/vote feeds. */}
          {/* «Coperte» (owner pick 2026-12-05): decided laws as flat category-colour
              tiles like the Instagram covers, tacit bills as amber cards with the
              day count big. Square, no shadows. */}
          <h2 className="font-serif text-[22px] text-foreground border-b-2 border-sidebar pb-[5px]">
            Decise recent
          </h2>
          {([
            { label: 'Promulgate', color: 'var(--color-for-dark)', rows: promLaws, href: '/legi?tab=promulgate' },
            { label: 'Respinse definitiv', color: 'var(--color-against-dark)', rows: rejLaws, href: '/legi?tab=respinse' },
          ] as const).map(col => (
            <div key={col.label} className="mt-4">
              <div className="flex items-baseline justify-between mb-2">
                <h3 className="text-[14px] font-bold" style={{ color: col.color }}>{col.label}</h3>
                <Link href={col.href} className="text-xs text-muted hover:text-foreground underline underline-offset-2">Toate</Link>
              </div>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-[2px]">
                {col.rows.map(l => {
                  const bg = coverColor(l.category)
                  return (
                    <Link
                      key={l.law_id}
                      href={`/legi/${lawSlug(l.code)}`}
                      className="flex flex-col min-h-[170px] sm:min-h-[190px] p-3 sm:p-4 text-white hover:opacity-90 transition-opacity"
                      style={{ backgroundColor: bg }}
                    >
                      <span className="text-[13px] font-semibold tabular-nums">{l.category ?? 'Lege'} · {l.code}</span>
                      <span className="font-serif text-[17px] sm:text-[19px] leading-[1.22] mt-auto pt-5 line-clamp-5">{l.text}</span>
                      {l.date && <span className="text-[13px] mt-2 opacity-90" title={formatDate(l.date)}>{dayAgo(l.date)}</span>}
                    </Link>
                  )
                })}
              </div>
            </div>
          ))}

          {tacitBills.length > 0 && (
            <div className="mt-10">
              <div className="flex items-baseline justify-between border-b-2 border-sidebar pb-[5px]">
                <h2 className="font-serif text-[22px] text-foreground">Legi care pot trece fără vot de prima cameră</h2>
                <Link href="/tacite" className="text-xs text-muted hover:text-foreground underline underline-offset-2">Toate</Link>
              </div>
              <div className="mt-3 grid grid-cols-2 lg:grid-cols-4 gap-[2px]">
                {tacitBills.map(b => {
                  const days = b.tacit_deadline ? daysLeft(b.tacit_deadline) : null
                  return (
                    <Link
                      key={b.id}
                      href={`/tacite/${lawSlug(b.code)}`}
                      className="flex flex-col min-h-[190px] sm:min-h-[220px] p-3 sm:p-4 hover:opacity-90 transition-opacity"
                      style={{ backgroundColor: 'var(--color-abstention)', color: 'var(--ink)' }}
                    >
                      {days != null && (
                        <>
                          <span className="font-serif text-[48px] sm:text-[64px] leading-[0.95] font-semibold tabular-nums">{Math.max(days, 0)}</span>
                          <span className="text-[14px] font-semibold mt-0.5">{days === 1 ? 'zi' : 'zile'} până trece fără vot</span>
                        </>
                      )}
                      <span className="text-[14px] leading-snug font-medium mt-auto pt-4 line-clamp-4">{tacitHeads[b.code] || plainSummary(b.summary) || compressOfficialTitle(b.title) || b.code}</span>
                      <span className="text-[13px] font-semibold tabular-nums mt-2">{b.code}</span>
                    </Link>
                  )
                })}
              </div>
            </div>
          )}

        </section>

        {/* Sidebar: top absences · find-your-MP map · newsletter */}
        <aside>
            {/* Absențe — lowest plenary presence, split Senat / Cameră */}
            {(absSenators.length > 0 || absDeputies.length > 0) && (
              <>
                {/* caveats live on the methodology page; the link stays as the one pointer */}
                <div className="flex items-baseline justify-between border-b-2 border-sidebar pb-[5px] mb-3">
                  <h2 className="font-serif text-[16px] font-normal text-foreground">Cine lipsește cel mai mult</h2>
                  <Link href="/despre#metodologie-absente" className="text-xs text-muted hover:text-foreground transition-colors">Metodologie</Link>
                </div>
                <div className="mb-10"><AbsenceTop senators={absSenators} deputies={absDeputies} /></div>
              </>
            )}

            {/* find your MP */}
            <div className="flex items-baseline justify-between border-b-2 border-sidebar pb-[5px] mb-3">
              <h2 className="font-serif text-[16px] font-normal text-foreground">Cine te reprezintă?</h2>
            </div>
            <p className="text-xs text-faint mb-2">Apasă pe județul tău.</p>
            <CountyMap leaders={leaders} />
            {/* newsletter signup, last in the sidebar */}
            <div className="mt-10">
              <h2 className="font-serif text-[16px] font-normal text-foreground border-b-2 border-sidebar pb-[5px]">Parlamentul, pe email</h2>
              <p className="text-[12px] text-muted mt-2 mb-3">
                Ce s-a votat săptămâna asta: sâmbăta, pe scurt. Te poți dezabona oricând.{' '}
                <a href="/newsletter-exemplu" target="_blank" rel="noopener" className="underline decoration-rim underline-offset-2 hover:text-foreground">
                  Vezi un exemplu
                </a>
              </p>
              <NewsletterForm compact hideNote />
            </div>

          </aside>
      </div>
    </div>
  )
}
