import Link from 'next/link'
import { ShowMore } from '@/components/show-more'
import { SelectNav } from '@/components/select-nav'
import type { Metadata } from 'next'
import { pageMeta } from '@/lib/og-preview'
import { getDB } from '@/lib/supabase'
import { allRows } from '@/lib/paging'
import { capFirst, formatDate, lawSlug, needsDe, todayRo, compressOfficialTitle } from '@/lib/utils'
import { coverColor } from '@/lib/category-colors'
import { formatCdepCode, isOrdinanceBill, NO_PLENARY_VOTE, STAGE_LABELS, type Stage } from '@/lib/initiative-stage'
import type { Initiative } from '@/lib/types'

/** {initiative id: short headline}, written daily by scraper/initiative_headlines.py. */
async function getInitiativeHeadlines(): Promise<Record<string, string>> {
  const { data } = await getDB().from('scrape_meta').select('value').eq('key', 'initiative_headlines').maybeSingle()
  try { return data?.value ? JSON.parse(data.value) : {} } catch { return {} }
}
import { SectionNav, LEGI_SECTIONS } from '@/components/section-nav'

export const revalidate = 600 // ISR — CDN-cache for 10 min
export const metadata: Metadata = {
  title: 'Inițiative legislative',
  description:
    'Toate inițiativele legislative înregistrate la Parlament, inclusiv cele aflate încă în comisie, fără vot în plen, cu stadiul oficial și timpul scurs de la depunere.',
  ...pageMeta('initiative', 'Inițiative legislative | LaButoane', 'Toate inițiativele legislative înregistrate la Parlament, inclusiv cele aflate încă în comisie, fără vot în plen, cu stadiul oficial și timpul scurs de la depunere.'),
}

type StadiuId = 'fara-vot' | 'adoptate' | 'respinse' | 'la-ccr' | 'promulgate' | 'incetate' | 'toate'

const STADII: { id: StadiuId; label: string; stages: Stage[] | null }[] = [
  { id: 'fara-vot',   label: 'Fără vot în plen', stages: NO_PLENARY_VOTE },
  { id: 'adoptate',   label: 'Adoptate',         stages: ['adoptat_prima', 'la_decizionala', 'adoptat_final'] },
  { id: 'respinse',   label: 'Respinse',         stages: ['respins_prima', 'respins_definitiv'] },
  { id: 'la-ccr',     label: 'La CCR',           stages: ['la_ccr'] },
  { id: 'promulgate', label: 'Promulgate',       stages: ['promulgat'] },
  { id: 'incetate',   label: 'Încetate / retrase', stages: ['procedura_incetata', 'retras'] },
  { id: 'toate',      label: 'Toate',            stages: null },
]

const CAMERE: { id: 'toate' | 'deputies' | 'senate'; label: string }[] = [
  { id: 'toate',    label: 'Ambele' },
  { id: 'deputies', label: 'Camera Deputaților' },
  { id: 'senate',   label: 'Senat' },
]

/** Whole days from a past date to today (RO calendar dates, tz-safe). */
function daysSince(dateStr: string, today: string): number {
  const ms = Date.parse(today + 'T00:00:00Z') - Date.parse(dateStr.slice(0, 10) + 'T00:00:00Z')
  return Math.round(ms / 86_400_000)
}

/** «1 zi», «5 zile», «20 de zile». */
const zile = (n: number) => (n === 1 ? '1 zi' : `${n} ${needsDe(n) ? 'de ' : ''}zile`)

/** senat.ro registry search from "L108/2026". */
function senatUrl(code: string): string | null {
  const m = code.match(/^L?(\d+)\/(\d{4})$/)
  return m ? `https://www.senat.ro/legis/lista.aspx?nr_cls=L${m[1]}&an_cls=${m[2]}#tabFisaAct` : null
}

export default async function InitiativePage({
  searchParams,
}: {
  searchParams: Promise<{ stadiu?: string; camera?: string; categorie?: string; tot?: string }>
}) {
  const sp = await searchParams
  const stadiu = (STADII.some(s => s.id === sp.stadiu) ? sp.stadiu : 'fara-vot') as StadiuId
  const camera = (CAMERE.some(c => c.id === sp.camera) ? sp.camera : 'toate') as 'toate' | 'deputies' | 'senate'

  // The registry holds ~2500+ rows — a single select silently truncates at 1000.
  // explicit columns, not '*': smaller payload, and a distinct fetch-cache key
  // from the deploy-time render that cached the then-empty table
  const headlines = await getInitiativeHeadlines()
  const rows = await allRows<Initiative & { laws: { headline: string | null; ex: string | null } | null }>(async (lo, hi) => {
    const res = await getDB()
      .from('initiatives')
      .select('id,cdep_code,senat_code,cdep_idp,title,registered_date,'
        + 'chamber_first,stage,stage_date,committee_since,law_category,law_id,laws(headline,ex:explainer->>titlu)')
      .order('registered_date', { ascending: true, nullsFirst: false })
      .range(lo, hi)
    if (res.error) console.error('initiatives query failed:', JSON.stringify(res.error))
    return res
  })

  const categories = [...new Set(rows.map(r => r.law_category).filter((c): c is string => !!c))]
    .sort((a, b) => a.localeCompare(b, 'ro'))
  const categorie = categories.includes(sp.categorie ?? '') ? (sp.categorie as string) : null

  const stages = STADII.find(s => s.id === stadiu)!.stages
  const filtered = rows.filter(r =>
    (!stages || (r.stage != null && stages.includes(r.stage))) &&
    (camera === 'toate' || r.chamber_first === camera) &&
    (!categorie || r.law_category === categorie))

  const today = todayRo()

  // wide views ("toate" is ~1250 rows / 6MB of HTML) render a capped slice
  // with an explicit expand link; the sort puts the oldest waits on top anyway
  const CAP = 120
  const capped = sp.tot !== '1' && filtered.length > CAP
  const visible = capped ? filtered.slice(0, CAP) : filtered

  function buildUrl(over: { stadiu?: StadiuId; camera?: string; categorie?: string | null }) {
    const st = over.stadiu ?? stadiu
    const ca = over.camera ?? camera
    const cg = over.categorie !== undefined ? over.categorie : categorie
    const p = new URLSearchParams()
    if (st !== 'fara-vot') p.set('stadiu', st)
    if (ca !== 'toate')    p.set('camera', ca)
    if (cg)                p.set('categorie', cg)
    return `/initiative${p.size ? `?${p}` : ''}`
  }

  return (
    <div className="space-y-6">
      <SectionNav items={LEGI_SECTIONS} />
      <div className="flex items-baseline justify-between">
        <h1 className="font-serif text-[30px] sm:text-[40px] font-normal leading-[1.05] text-foreground">
          Inițiative legislative
        </h1>
        <span className="text-[12.5px] text-muted whitespace-nowrap">{filtered.length} afișate</span>
      </div>
      <p className="text-sm text-muted max-w-2xl">
        Toate inițiativele înregistrate la Parlament, din registrele oficiale ale celor două
        camere, inclusiv cele aflate încă în lucru la prima cameră sesizată, înainte de orice
        vot în plen. Două contoare, două lucruri diferite:{' '}
        <span className="text-foreground">zile de la depunere</span> curge de la
        înregistrarea inițiativei, <span className="text-foreground">zile fără raport</span>{' '}
        de când proiectul e la comisia sesizată în fond. Actualizat zilnic.
      </p>

      {/* Filters: dropdowns, each pick is a URL */}
      <div className="flex flex-wrap gap-x-6 gap-y-3">
        <SelectNav label="Stadiu" value={buildUrl({ stadiu })}
          options={STADII.map(o => ({ label: o.label, href: buildUrl({ stadiu: o.id }) }))} />
        <SelectNav label="Prima cameră" value={buildUrl({ camera })}
          options={CAMERE.map(o => ({ label: o.label, href: buildUrl({ camera: o.id }) }))} />
        {categories.length > 0 && (
          <SelectNav label="Categorie" value={buildUrl({ categorie })}
            options={[{ label: 'Toate', href: buildUrl({ categorie: null }) }, ...categories.map(c => ({ label: c, href: buildUrl({ categorie: c }) }))]} />
        )}
      </div>

      {stadiu === 'fara-vot' && (
        <p className="text-sm text-muted max-w-2xl">
          Inițiative aflate în lucru la prima cameră sesizată, înainte de orice vot sau adoptare
          tacită în plen. Proiectele adoptate tacit nu apar aici, au mers mai departe fără vot.
        </p>
      )}

      {!rows.length ? (
        <p className="text-sm text-muted py-8">
          Datele nu au putut fi încărcate. Reîncearcă în câteva momente.
        </p>
      ) : !filtered.length ? (
        <p className="text-sm text-muted py-8">
          Nicio inițiativă pentru filtrul selectat. Lista se actualizează zilnic.
        </p>
      ) : (
        // «Inițiative C» (owner pick 2026-12-05): one flat tile per initiative in its
        // category colour, stage on top. Not one link: the fișă links sit inside.
        <div>
          <ShowMore limit={8} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            {visible.map(r => {
              const code = r.senat_code ?? r.cdep_code
              // short title (linked law's explainer/headline, else scraper/initiative_headlines.py);
              // the official title stays on hover
              const label = r.laws?.ex || r.laws?.headline || headlines[r.id] || capFirst(compressOfficialTitle(r.title)) || code
              const waiting = r.committee_since && (r.stage === 'in_comisie' || r.stage === 'la_decizionala')
              return (
                <div
                  key={r.id}
                  className="flex flex-col min-h-[240px] p-5 text-white"
                  style={{ backgroundColor: coverColor(r.law_category) }}
                >
                  <span className="text-[13px] font-bold">
                    {r.stage ? capFirst(STAGE_LABELS[r.stage]) : 'Stadiu necunoscut'}
                  </span>
                  {r.law_category && (
                    <Link href={buildUrl({ categorie: r.law_category })} className="text-[13px] mt-0.5 hover:underline underline-offset-2">
                      {r.law_category}
                    </Link>
                  )}
                  {r.law_id && code ? (
                    <Link href={`/legi/${lawSlug(code)}`} title={r.title ?? undefined} className="font-serif text-[18px] leading-[1.25] mt-4 line-clamp-5 hover:underline underline-offset-4">
                      {label}
                    </Link>
                  ) : (
                    <span title={r.title ?? undefined} className="font-serif text-[18px] leading-[1.25] mt-4 line-clamp-5">{label}</span>
                  )}
                  <span className="mt-auto pt-5 text-[13px] leading-relaxed tabular-nums">
                    {r.registered_date && (
                      <span
                        className="block"
                        title="De la înregistrarea inițiativei în Parlament. Alt termen decât cel al raportului de comisie"
                      >
                        {`Depusă acum ${zile(daysSince(r.registered_date, today))}, pe ${formatDate(r.registered_date).replace(/^0/, '')}`}
                      </span>
                    )}
                    {waiting && (
                      <span
                        className="block"
                        title="De când proiectul e la comisia sesizată în fond, în așteptarea raportului"
                      >
                        {`${capFirst(zile(daysSince(r.committee_since!, today)))} fără raport de comisie`}
                      </span>
                    )}
                    {isOrdinanceBill(r.title) && (
                      <span
                        className="block cursor-help"
                        title="Ordonanța (OUG/OG) pe care acest proiect o aprobă sau o respinge e deja în vigoare de la publicarea în Monitorul Oficial. Vezi nota de jos."
                      >
                        Ordonanță deja în vigoare *
                      </span>
                    )}
                  </span>
                  <span className="flex flex-wrap gap-x-3 mt-3 pt-2 border-t border-white/40 text-[13px] tabular-nums">
                    {r.cdep_code && <span>{formatCdepCode(r.cdep_code)}</span>}
                    {r.senat_code && <span>{r.senat_code}</span>}
                    {r.cdep_idp != null && (
                      <a
                        href={`https://www.cdep.ro/ords/pls/proiecte/upl_pck2015.proiect?cam=2&idp=${r.cdep_idp}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="underline underline-offset-2"
                      >
                        fișa cdep.ro
                      </a>
                    )}
                    {r.senat_code && senatUrl(r.senat_code) && (
                      <a href={senatUrl(r.senat_code)!} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
                        fișa senat.ro
                      </a>
                    )}
                  </span>
                </div>
              )
            })}
          </ShowMore>
          {capped && (
            <p className="py-6 text-sm">
              <Link
                href={`${buildUrl({})}${buildUrl({}).includes('?') ? '&' : '?'}tot=1`}
                className="text-foreground underline underline-offset-4"
              >
                Arată toate cele {filtered.length} inițiative
              </Link>
              <span className="text-muted"> (primele {CAP} afișate, cele mai vechi întâi)</span>
            </p>
          )}
        </div>
      )}

      <p className="text-xs text-muted max-w-2xl">
        Surse: registrul PL-x al Camerei Deputaților (cdep.ro) și registrul L al Senatului
        (senat.ro), actualizate zilnic. „Fără vot în plen" înseamnă inițiative aflate în lucru
        la prima cameră sesizată, înainte de orice vot sau adoptare tacită în plen; adoptarea
        tacită nu apare în acest filtru pentru că proiectul a mers mai departe fără vot.
        „Zile de la depunere" curge de la înregistrarea inițiativei; „zile fără raport" de când
        proiectul e la comisia sesizată în fond. Sunt două termene diferite. Timpul petrecut în
        comisie nu implică prin sine rea-voință: termenele depind de complexitate, avize și
        sesiunile parlamentare. * Proiectele marcate „ordonanță în vigoare" aprobă sau resping
        o ordonanță a Guvernului (OUG/OG) care produce deja efecte de la publicarea în Monitorul
        Oficial. Până la votul final, regulile se aplică oricum; în discuție e doar confirmarea
        sau infirmarea lor de către Parlament.{' '}
        <Link href="/despre#metodologie-initiative" className="text-info hover:underline">
          Metodologia completă
        </Link>
      </p>
    </div>
  )
}
