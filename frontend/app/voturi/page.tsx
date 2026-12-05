import Link from 'next/link'
import { ShowMore } from '@/components/show-more'
import type { Metadata } from 'next'
import { pageMeta } from '@/lib/og-preview'
import { getDB } from '@/lib/supabase'
import { KEEP_NON_PROCEDURAL } from '@/lib/vote-filters'
import { capFirst, compressOfficialTitle, isRejectionVote, shortLawTitle } from '@/lib/utils'
import { VoteFilter } from '@/components/vote-filter'
import type { VoteWithLaw } from '@/lib/types'
import { SectionNav, LEGI_SECTIONS } from '@/components/section-nav'
import { CATEGORY_COLORS } from '@/lib/category-colors'
import { VoteTile } from '@/components/vote-tile'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Voturi', description: 'Toate voturile plenului Senatului și Camerei Deputaților României.', ...pageMeta('voturi', 'Voturi | LaButoane', 'Toate voturile plenului Senatului și Camerei Deputaților României.') }

const PAGE_SIZE = 24

const ZILE = ['Duminică', 'Luni', 'Marți', 'Miercuri', 'Joi', 'Vineri', 'Sâmbătă']
const LUNI = ['ianuarie', 'februarie', 'martie', 'aprilie', 'mai', 'iunie', 'iulie', 'august', 'septembrie', 'octombrie', 'noiembrie', 'decembrie']
/** «Miercuri, 25 noiembrie 2026» */
function dayName(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number)
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay()
  return `${ZILE[wd]}, ${d} ${LUNI[m - 1]} ${y}`
}

type LawLite = { code: string; title: string; headline: string | null; law_category: string | null; titlu?: string | null; pc_titlu?: string | null }

/** the short title everywhere (owner): shortLawTitle for laws, the compressed
 *  description for votes without a law; the official one only in title= */
function plainTitle(l: LawLite | null, description: string | null): string {
  const t = l
    ? shortLawTitle({ title: l.title, headline: l.headline, explainer: l.titlu ? { titlu: l.titlu } : null, pro_contra: l.pc_titlu ? { titlu: l.pc_titlu } : null })
    : compressOfficialTitle(description)
  return capFirst(t) || 'Vot procedural, fără lege identificată'
}

export default async function VotesPage({
  searchParams,
}: {
  searchParams: Promise<{ outcome?: string; from?: string; to?: string; page?: string; category?: string }>
}) {
  const sp = await searchParams
  const page = Math.max(1, Number(sp.page) || 1)
  const db = getDB()

  // inner join only when filtering on a law column — a plain join would
  // hide the ~100 plenary votes that have no law attached
  const lawCols = 'laws(code, title, headline, law_category, titlu:explainer->>titlu, pc_titlu:pro_contra->>titlu)'
  let q = db
    .from('votes')
    .select(`id, vote_date, chamber, outcome, vote_type, for_count, against_count, abstention_count, description, ${sp.category ? lawCols.replace('laws(', 'laws!inner(') : lawCols}`, { count: 'exact' })
    .or(KEEP_NON_PROCEDURAL)
    .order('vote_date', { ascending: false })
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1)
  if (sp.outcome)  q = q.eq('outcome', sp.outcome)
  if (sp.from)     q = q.gte('vote_date', sp.from)
  if (sp.to)       q = q.lte('vote_date', sp.to)
  if (sp.category) q = q.eq('laws.law_category', sp.category)
  const votesRes = await q

  const votes      = votesRes.data as unknown as VoteWithLaw[] | null
  const count      = votesRes.count
  const totalPages = Math.ceil((count ?? 0) / PAGE_SIZE)

  // static list — it mirrors the scraper's classifier, same as /legi; fetching
  // all 1200+ law rows to derive it was a full-table scan per page view
  const categories = Object.keys(CATEGORY_COLORS).sort((a, b) => a.localeCompare(b, 'ro'))

  function pageUrl(p: number) {
    const params = new URLSearchParams()
    if (sp.outcome)  params.set('outcome', sp.outcome)
    if (sp.category) params.set('category', sp.category)
    if (sp.from)     params.set('from', sp.from)
    if (sp.to)       params.set('to', sp.to)
    if (p > 1)       params.set('page', String(p))
    const s = params.toString()
    return `/voturi${s ? `?${s}` : ''}`
  }

  return (
    <div className="space-y-6">
      <SectionNav items={LEGI_SECTIONS} />
      <div className="flex items-baseline justify-between">
        <h1 className="font-serif text-[30px] sm:text-[40px] font-normal tracking-[-0.01em] leading-[1.05] text-foreground">Voturi</h1>
        <span className="text-[12.5px] text-muted">{count ?? 0} total</span>
      </div>

      <VoteFilter categories={categories} />

      {votesRes.error ? (
        <p className="text-sm text-muted py-8">Datele nu au putut fi încărcate. Reîncearcă în câteva momente.</p>
      ) : !votes?.length ? (
        <p className="text-sm text-muted py-8">Nu există voturi pentru filtrele selectate.</p>
      ) : (
        <div className="space-y-10">
          {(() => {
            // group this page's votes by sitting day, newest first (the query order)
            const days: [string, VoteWithLaw[]][] = []
            for (const v of votes) {
              const d = v.vote_date.slice(0, 10)
              const last = days[days.length - 1]
              if (last && last[0] === d) last[1].push(v)
              else days.push([d, [v]])
            }
            return days.map(([d, vs]) => (
              <section key={d}>
                <div className="flex items-baseline justify-between gap-3 border-b-2 border-sidebar pb-[5px]">
                  <h2 className="font-serif text-[22px] text-foreground">{dayName(d)}</h2>
                  <span className="text-xs text-muted whitespace-nowrap">
                    {vs.length === 1 ? '1 vot' : `${vs.length} voturi`}
                  </span>
                </div>
                <ShowMore limit={8} className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-[2px]">
                  {vs.map(v => {
                    const law = v.laws as unknown as LawLite | null
                    return (
                      <VoteTile
                        key={v.id}
                        v={{
                          id: v.id,
                          code: law?.code ?? null,
                          chamber: v.chamber,
                          title: plainTitle(law, v.description),
                          category: law?.law_category ?? null,
                          outcome: v.outcome,
                          forCount: v.for_count ?? 0,
                          againstCount: v.against_count ?? 0,
                          rejection: isRejectionVote(v.vote_type),
                        }}
                      />
                    )
                  })}
                </ShowMore>
              </section>
            ))
          })()}
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex items-center gap-4 text-sm">
          {page > 1 && (
            <Link href={pageUrl(page - 1)} className="text-muted hover:text-foreground">← Anterior</Link>
          )}
          <span className="text-muted">Pagina {page} din {totalPages}</span>
          {page < totalPages && (
            <Link href={pageUrl(page + 1)} className="text-muted hover:text-foreground">Următor</Link>
          )}
        </div>
      )}
    </div>
  )
}
