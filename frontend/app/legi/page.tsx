import Link from 'next/link'
import type { Metadata } from 'next'
import { pageMeta } from '@/lib/og-preview'
import { getDB } from '@/lib/supabase'
import { formatDate, capFirst, lawSlug, plainSummary, shortLawTitle, compressOfficialTitle } from '@/lib/utils'
import { coverColor } from '@/lib/category-colors'
import { SelectNav } from '@/components/select-nav'
import type { LawStatus } from '@/lib/types'
import { SectionNav, LEGI_SECTIONS } from '@/components/section-nav'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = {
  title: 'Legi',
  description: 'Stadiul fiecărei legi prin Senat și Camera Deputaților.',
  ...pageMeta('legi', 'Legi | LaButoane', 'Stadiul fiecărei legi prin Senat și Camera Deputaților.'),
}

const PAGE_SIZE = 9  // owner rule: never more than 10 items visible; 9 keeps the 3-column grid even

type Tab = 'toate' | 'senat' | 'camera' | 'purgatoriu' | 'promulgate' | 'respinse'

const TABS: { id: Tab; label: string }[] = [
  { id: 'toate',      label: 'Toate' },
  { id: 'senat',      label: 'Senat' },
  { id: 'camera',     label: 'Camera' },
  { id: 'purgatoriu', label: 'Purgatoriu' },
  { id: 'promulgate', label: 'Promulgate' },
  { id: 'respinse',   label: 'Respinse' },
]

type Sort = 'presedinte' | 'senat' | 'camera'

const SORTS: { id: Sort; label: string }[] = [
  { id: 'presedinte', label: 'Președinte' },
  { id: 'senat',      label: 'Senat' },
  { id: 'camera',     label: 'Camera' },
]

// Mirrors the scraper's law-category classifier (camera_scraper._CATEGORY_RULES).
const CATEGORIES = [
  'Sănătate', 'Educație', 'Justiție', 'Social', 'Infrastructură',
  'Agricultură', 'Mediu', 'Energie', 'Apărare', 'Economie',
  'Administrație', 'Electoral',
] as const

const day = (d: string) => formatDate(d).replace(/^0/, '')

/** One chamber line on a tile: result, date, count. A law past both chambers
    with no roll call for one of them was adopted tacitly (or the vote isn't in yet). */
function chamberLine(label: string, outcome: 'adoptat' | 'respins' | null, voteId: string | null,
  date: string | null, f: number | null, a: number | null, passed: boolean): string {
  if (!voteId) return passed ? `${label}: adoptată fără vot în plen` : `${label}: încă nu a votat`
  const word = outcome === 'respins' ? 'respinsă' : 'adoptată'
  const n = f != null ? `, ${f} pentru, ${a ?? 0} împotrivă` : ''
  return `${label}: ${word}${date ? ` pe ${day(date)}` : ''}${n}`
}

/** Where the law stands, one line at the bottom of the tile. */
function stageLine(l: LawStatus): string {
  if (l.presidential_status === 'promulgat') return `Promulgată${l.presidential_date ? ` pe ${day(l.presidential_date)}` : ''}`
  if (l.presidential_status === 'retrimis') return 'Retrimisă la Parlament de Președinte'
  if (l.presidential_status) return 'Trimisă la Curtea Constituțională'
  if (l.senate_outcome === 'respins' && l.camera_outcome === 'respins') return 'Respinsă de ambele camere'
  if (l.status === 'asteapta_camera') return 'Așteaptă votul Camerei'
  if (l.status === 'asteapta_senat') return 'Așteaptă votul Senatului'
  if (l.senate_outcome === 'respins' || l.camera_outcome === 'respins') return 'Respinsă de o cameră'
  return 'În Parlament'
}

export default async function LegiPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; page?: string; sort?: string; category?: string }>
}) {
  const sp   = await searchParams
  const tab  = (TABS.some(t => t.id === sp.tab) ? sp.tab : 'toate') as Tab
  const sort = (SORTS.some(s => s.id === sp.sort) ? sp.sort : 'presedinte') as Sort
  const category = CATEGORIES.includes(sp.category as typeof CATEGORIES[number])
    ? (sp.category as string)
    : null
  const page = Math.max(1, Number(sp.page) || 1)
  const db   = getDB()

  let q = db
    .from('law_status')
    .select('*', { count: 'exact' })
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1)

  // Sort
  if (sort === 'senat') {
    q = q.order('senate_vote_date', { ascending: false, nullsFirst: false })
  } else if (sort === 'camera') {
    q = q.order('camera_vote_date', { ascending: false, nullsFirst: false })
  } else {
    // 'presedinte': most recently promulgated first, Senate vote as fallback.
    q = q
      .order('presidential_date', { ascending: false, nullsFirst: false })
      .order('senate_vote_date', { ascending: false, nullsFirst: false })
  }

  // Filters
  if (tab === 'senat')      q = q.not('senate_vote_id', 'is', null)
  if (tab === 'camera')     q = q.not('camera_vote_id', 'is', null)
  if (tab === 'purgatoriu') q = q.in('status', ['asteapta_camera', 'asteapta_senat'])
  if (tab === 'promulgate') q = q.eq('presidential_status', 'promulgat')
  if (tab === 'respinse')   q = q.or('senate_outcome.eq.respins,camera_outcome.eq.respins')
  if (category)             q = q.eq('law_category', category)

  const { data, count } = await q
  const laws = (data as LawStatus[] | null) ?? []
  // the reader's title (explainer → pro/contra → headline); law_status doesn't carry them
  const { data: heads } = laws.length
    ? await db.from('laws').select('id, headline, ex:explainer->>titlu, pc:pro_contra->>titlu').in('id', laws.map(l => l.law_id))
    : { data: [] }
  type Head = { id: string; headline: string | null; ex: string | null; pc: string | null }
  const heading = new Map(((heads ?? []) as unknown as Head[]).map(h => [h.id,
    shortLawTitle({ headline: h.headline, explainer: h.ex ? { titlu: h.ex } : null, pro_contra: h.pc ? { titlu: h.pc } : null })]))
  const totalPages = Math.ceil((count ?? 0) / PAGE_SIZE)

  // Build a /legi URL from the current state with selective overrides.
  // Any change other than `page` resets pagination to 1.
  function buildUrl(over: { tab?: Tab; sort?: Sort; category?: string | null; page?: number }) {
    const t = over.tab ?? tab
    const s = over.sort ?? sort
    const c = over.category !== undefined ? over.category : category
    const pg = over.page ?? 1
    const p = new URLSearchParams()
    if (t !== 'toate')      p.set('tab', t)
    if (s !== 'presedinte') p.set('sort', s)
    if (c)                  p.set('category', c)
    if (pg > 1)             p.set('page', String(pg))
    return `/legi${p.size ? `?${p}` : ''}`
  }

  return (
    <div className="space-y-8">
      <SectionNav items={LEGI_SECTIONS} />
      <div className="flex items-baseline justify-between gap-4">
        <h1 className="font-serif text-[30px] sm:text-[40px] font-normal leading-[1.05] text-foreground">Legi</h1>
        <span className="text-[13px] text-muted tabular-nums">{count ?? 0} în total</span>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 border-b border-rim overflow-x-auto">
        {TABS.map(t => (
          <Link
            key={t.id}
            href={buildUrl({ tab: t.id })}
            className={`px-4 py-2.5 text-[15px] font-semibold transition-colors border-b-2 -mb-px whitespace-nowrap flex-shrink-0 ${
              tab === t.id
                ? 'border-sidebar text-foreground'
                : 'border-transparent text-foreground/55 hover:text-foreground'
            }`}
          >
            {t.label}
          </Link>
        ))}
      </div>

      {/* Sort + category: dropdowns, each pick is a URL */}
      <div className="flex flex-wrap gap-x-6 gap-y-3">
        <SelectNav label="Sortează după" value={buildUrl({ sort })}
          options={SORTS.map(o => ({ label: o.label, href: buildUrl({ sort: o.id }) }))} />
        <SelectNav label="Categorie" value={buildUrl({ category })}
          options={[{ label: 'Toate', href: buildUrl({ category: null }) }, ...CATEGORIES.map(c => ({ label: c, href: buildUrl({ category: c }) }))]} />
      </div>

      {tab === 'purgatoriu' && (
        <p className="text-sm text-muted">
          Legi care au trecut printr-o cameră dar încă așteaptă votul celeilalte.
        </p>
      )}

      {!laws.length ? (
        <p className="text-sm text-muted py-8">
          {tab === 'camera'
            ? 'Datele Camerei Deputaților nu au fost încă importate.'
            : 'Nu există legi pentru filtrul selectat.'}
        </p>
      ) : (
        // «Legi A, aerat» (owner pick 2026-12-05): one flat tile per law in its
        // category colour, three per row with real gaps. Square, no shadows.
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 sm:gap-6">
          {laws.map(law => {
            const cat = law.summary_is_ai ? law.law_category : null
            const passed = !!law.presidential_status
            const title = heading.get(law.law_id) || plainSummary(law.summary) || capFirst(compressOfficialTitle(law.title))
            return (
              <Link
                key={law.law_id}
                href={`/legi/${lawSlug(law.code)}`}
                title={capFirst(law.title)}
                className="flex flex-col min-h-[300px] p-6 sm:p-7 text-white hover:opacity-90 transition-opacity"
                style={{ backgroundColor: coverColor(cat) }}
              >
                <span className="text-[13px] font-semibold tabular-nums">{cat ? `${cat} · ` : ''}{law.code}</span>
                <span className="font-serif text-[22px] leading-[1.22] mt-6 line-clamp-4">{title}</span>
                <span className="mt-auto pt-8 text-[13px] leading-relaxed tabular-nums">
                  <span className="block">{chamberLine('Senat', law.senate_outcome, law.senate_vote_id, law.senate_vote_date, law.senate_for, law.senate_against, passed)}</span>
                  <span className="block">{chamberLine('Camera', law.camera_outcome, law.camera_vote_id, law.camera_vote_date, law.camera_for, law.camera_against, passed)}</span>
                </span>
                <span className="mt-4 pt-3 border-t border-white/40 text-[14px] font-bold">{stageLine(law)}</span>
              </Link>
            )
          })}
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex items-center gap-6 text-sm pt-2">
          {page > 1 && (
            <Link href={buildUrl({ page: page - 1 })} className="text-foreground underline underline-offset-4">Anterior</Link>
          )}
          <span className="text-muted tabular-nums">Pagina {page} din {totalPages}</span>
          {page < totalPages && (
            <Link href={buildUrl({ page: page + 1 })} className="text-foreground underline underline-offset-4">Următoarea</Link>
          )}
        </div>
      )}
    </div>
  )
}
