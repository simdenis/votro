import Link from 'next/link'
import { ShowMore } from '@/components/show-more'
import type { Metadata } from 'next'
import { pageMeta } from '@/lib/og-preview'
import { getSwitchers } from '@/lib/switchers'
import { countNoun , personSlug, inkOnWhite } from '@/lib/utils'
import { SectionNav, PARLAMENTARI_SECTIONS } from '@/components/section-nav'

export const revalidate = 600 // ISR — CDN-cache for 10 min
export const metadata: Metadata = {
  title: 'Schimbări de afiliere',
  description: 'Parlamentarii care au schimbat partidul în timpul mandatului actual, cu traseul complet.',
  ...pageMeta('schimbari-afiliere', 'Schimbări de afiliere | LaButoane', 'Parlamentarii care au schimbat partidul în timpul mandatului actual, cu traseul complet.'),
}

function fmt(d: string) {
  // manual parse, same as lib/utils.formatDate — new Date('YYYY-MM-DD') is UTC
  // midnight and shifts a day in negative-offset timezones
  const [y, m, day] = d.split('-').map(Number)
  return new Date(y, m - 1, day).toLocaleDateString('ro-RO', { month: 'short', year: 'numeric' })
}

export default async function TraseistiPage() {
  const switchers = await getSwitchers()
  const senate = switchers.filter(s => s.chamber === 'senate')
  const camera = switchers.filter(s => s.chamber === 'deputies')

  return (
    <div className="space-y-6">
      <SectionNav items={PARLAMENTARI_SECTIONS} />
      <div>
        <h1 className="font-serif text-[30px] sm:text-[40px] font-normal tracking-[-0.01em] leading-[1.05] text-foreground">
          Schimbări de afiliere
        </h1>
        <p className="text-sm text-muted mt-3 max-w-2xl">
          Parlamentarii care au schimbat partidul (sau au devenit neafiliați) de la începutul
          mandatului actual. Traseul e reconstruit din partidul cu care au votat la fiecare
          ședință de plen, de aceea apar aici doar schimbări reflectate în voturi nominale.
        </p>
      </div>

      {!switchers.length ? (
        <p className="text-sm text-muted py-8">Nicio schimbare de afiliere înregistrată până acum.</p>
      ) : (
        <div className="space-y-8">
          <p className="text-[13px] text-muted">
            {switchers.length} {countNoun(switchers.length, 'parlamentar', 'parlamentari')}:{' '}
            {senate.length} din Senat, {camera.length} din Cameră.
          </p>

          {/* Senat left, Cameră right (owner, 2026-12-05); stacked on phones */}
          <div className="grid gap-x-10 gap-y-8 lg:grid-cols-2 items-start">
          {([['Senat', senate, '/senatori'], ['Camera Deputaților', camera, '/deputati']] as const).map(
            ([label, group, base]) =>
              group.length > 0 && (
                <section key={label}>
                  <h2 className="font-serif text-[20px] font-normal text-foreground border-b-2 border-sidebar pb-[5px] mb-4">
                    {label} ({group.length})
                  </h2>
                  <ShowMore className="space-y-3">
                    {group.map(s => (
                      <Link
                        key={s.politician_id}
                        href={`${base}/${personSlug(s.first_name, s.name)}`}
                        className="border-t border-rim flex flex-col gap-1 py-3 transition-colors hover:bg-raised/60"
                      >
                        <span className="font-medium text-foreground">
                          {s.first_name} {s.name}
                        </span>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {s.segments.map((seg, i) => (
                            <span key={i} className="flex items-center gap-1.5">
                              {i > 0 && <span className="text-faint" aria-hidden>→</span>}
                              <span
                                className="inline-flex items-center text-xs font-bold"
                                style={{ color: inkOnWhite(seg.color ?? '#6E7480') }}
                                title={`${fmt(seg.from_date)} – ${seg.to_date ? fmt(seg.to_date) : 'prezent'}`}
                              >
                                {seg.abbreviation}
                              </span>
                            </span>
                          ))}
                        </div>
                      </Link>
                    ))}
                  </ShowMore>
                </section>
              ),
          )}
          </div>
        </div>
      )}

      <p className="text-xs text-faint max-w-2xl pt-2">
        Notă: traseul acoperă doar mandatul actual și doar partidele cu care parlamentarul a
        votat efectiv în plen. „Neafiliat" (IND) înseamnă că a părăsit grupul fără să adere la altul.
      </p>
    </div>
  )
}
