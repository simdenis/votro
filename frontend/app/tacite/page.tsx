import Link from 'next/link'
import { ShowMore } from '@/components/show-more'
import type { Metadata } from 'next'
import { pageMeta } from '@/lib/og-preview'
import { getDB } from '@/lib/supabase'
import { formatDate, lawSlug, plainSummary, compressOfficialTitle } from '@/lib/utils'
import { getTacitHeadlines } from '@/lib/tacit-headlines'
import { daysLeft } from '@/lib/deadline'
import type { PendingBill } from '@/lib/types'
import { SectionNav, LEGI_SECTIONS } from '@/components/section-nav'
import { NewsletterForm } from '@/components/newsletter-form'

export const revalidate = 600 // ISR — CDN-cache for 10 min
export const metadata: Metadata = {
  title: 'Termene tacite',
  description:
    'Proiecte de lege care trec de prima cameră fără vot dacă aceasta nu se pronunță la timp: termenele constituționale de adoptare tacită (art. 75).',
  ...pageMeta('tacite', 'Termene tacite | LaButoane', 'Proiecte de lege care trec de prima cameră fără vot dacă aceasta nu se pronunță la timp: termenele constituționale de adoptare tacită (art. 75).'),
}

export default async function TacitePage() {
  const [{ data, error }, heads] = await Promise.all([
    getDB().from('pending_bills').select('*').order('tacit_deadline', { ascending: true }),
    getTacitHeadlines(),
  ])
  const bills = (data as PendingBill[] | null) ?? []

  return (
    <div className="space-y-8">
      <SectionNav items={LEGI_SECTIONS} />
      <div>
        <h1 className="font-serif text-[30px] sm:text-[40px] font-normal leading-[1.05] text-foreground">
          Legi care pot trece fără vot
        </h1>
        <p className="text-[15px] text-muted mt-3 max-w-2xl leading-relaxed">
          Constituția (art. 75) dă primei camere sesizate 45 de zile să se pronunțe asupra
          unui proiect de lege (60 pentru coduri și legi complexe). Dacă termenul expiră fără
          vot, proiectul e <span className="text-foreground">considerat adoptat, fără ca cineva să fi votat</span>,
          și merge mai departe la camera decizională. Mai jos: proiectele înregistrate la
          Camera Deputaților ca primă cameră, cu termenul constituțional în curs (sursa:{' '}
          <a
            href="https://www.cdep.ro/ords/pls/proiecte/upl_pck2015.termene_camera1"
            target="_blank"
            rel="noopener noreferrer"
            className="text-foreground underline underline-offset-2"
          >
            cdep.ro, verificare termene legale
          </a>
          , actualizat zilnic).
        </p>
      </div>

      {error ? (
        <p className="text-sm text-muted py-8">
          Datele nu au putut fi încărcate. Reîncearcă în câteva momente.
        </p>
      ) : !bills.length ? (
        <p className="text-sm text-muted py-8">
          Niciun proiect cu termen constituțional în curs. Lista se actualizează zilnic.
        </p>
      ) : (
        // «Tacite A» (owner pick 2026-12-05): amber cards with the day count big,
        // like the home. The card isn't one link: the source links sit inside it.
        <ShowMore limit={9} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 sm:gap-6">
          {bills.map(b => {
            const days = b.tacit_deadline ? daysLeft(b.tacit_deadline) : null
            const href = `/tacite/${lawSlug(b.code)}`
            return (
              <div
                key={b.id}
                className="flex flex-col min-h-[300px] p-6 sm:p-7"
                style={{ backgroundColor: 'var(--color-abstention)', color: 'var(--ink)' }}
              >
                {days != null && (
                  <Link href={href} className="block hover:opacity-80 transition-opacity">
                    <span className="block font-serif text-[64px] sm:text-[72px] leading-[0.95] font-semibold tabular-nums">{Math.max(days, 0)}</span>
                    <span className="block text-[14px] font-semibold mt-1">
                      {days < 0 ? 'termen depășit' : `${days === 1 ? 'zi' : 'zile'} până trece fără vot`}
                    </span>
                  </Link>
                )}
                <Link href={href} className="block font-serif text-[20px] leading-[1.25] mt-6 hover:underline underline-offset-4">
                  {heads[b.code] || plainSummary(b.summary) || compressOfficialTitle(b.title) || b.code}
                </Link>
                <div className="mt-auto pt-6 text-[13px] leading-relaxed">
                  <span className="block font-semibold tabular-nums">
                    {b.code} · Camera Deputaților{b.tacit_deadline ? ` · termen ${formatDate(b.tacit_deadline).replace(/^0/, '')}` : ''}
                  </span>
                  {/* several committees arrive glued together: «… Comisia pentru …» */}
                  {b.committee && <span className="line-clamp-2">{b.committee.replace(/\s+(?=Comisia\b)/g, '; ')}</span>}
                  {(b.source_url || b.pdf_url) && (
                    <span className="flex flex-wrap gap-x-4 mt-2 pt-2 border-t border-[color:var(--ink)]/25">
                      {b.source_url && (
                        <a href={b.source_url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">fișa cdep.ro</a>
                      )}
                      {b.pdf_url && (
                        <a href={b.pdf_url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">PDF proiect</a>
                      )}
                    </span>
                  )}
                </div>
              </div>
            )
          })}
        </ShowMore>
      )}

      {/* Deadlines are the one thing that moves during recess — the reader who
          cares about them today is exactly the one who wants the Saturday digest. */}
      <div className="border-t border-rim pt-5 max-w-2xl">
        <p className="text-[14px] font-medium text-foreground mb-2">
          Urmărim termenele astea pentru tine. Sâmbăta, pe email, ce s-a votat și ce urmează să treacă tacit.
        </p>
        <NewsletterForm compact />
      </div>

      <p className="text-xs text-muted max-w-2xl">
        Termenul curge de la prezentarea în Biroul permanent și se suspendă în vacanțele
        parlamentare; datele de mai sus sunt termenele oficiale publicate de Camera Deputaților.
        Proiectele cu Senatul ca primă cameră nu au o listă publică echivalentă.
      </p>
    </div>
  )
}
