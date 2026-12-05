import { notFound } from 'next/navigation'
import { ShowMore } from '@/components/show-more'
import Link from 'next/link'
import type { Metadata } from 'next'
import { previewMeta, ogUrl } from '@/lib/og-preview'
import { getSnapshot } from '@/lib/snapshot'
import { getDB } from '@/lib/supabase'
import { formatDate, choiceLabel, choiceColor, pct, hasPartyLine, personSlug, dec1, isRejectionVote, shortLawTitle, capFirst, compressOfficialTitle } from '@/lib/utils'
import { OutcomeBadge } from '@/components/outcome-badge'
import { InfoHint, METRIC_TIPS } from '@/components/info-hint'
import { textOn } from '@/lib/on-color'
import type { PartyCohesion, PoliticianStats, PartyMajorityVote } from '@/lib/types'

export const revalidate = 3600

export async function generateMetadata({ params }: { params: Promise<{ abbr: string }> }): Promise<Metadata> {
  const { abbr } = await params
  // snapshot first: the live view times out from the Worker (see lib/snapshot)
  const snap = await getSnapshot<PartyCohesion>('snap_party_cohesion')
  const data = snap?.find(p => p.abbreviation === abbr.toUpperCase())
    ?? (await getDB().from('party_cohesion').select('name, abbreviation, cohesion_pct').eq('abbreviation', abbr.toUpperCase()).maybeSingle()).data
  // real 404 for unknown abbreviations — see deputati/[id]
  if (!data) notFound()
  const desc = hasPartyLine(data.abbreviation)
    ? `Coeziune internă ${data.cohesion_pct != null ? `${dec1(data.cohesion_pct)}%` : '–'}. Vezi cum au votat senatorii și deputații ${data.abbreviation}.`
    : `Vezi cum au votat parlamentarii din grupul ${data.name}.`
  const title = `${data.abbreviation}: coeziune și voturi`
  return {
    title,
    description: desc,
    alternates: { canonical: `/partide/${data.abbreviation}` },
    ...previewMeta(ogUrl('partypreview', { abbr: data.abbreviation }), title, desc),
  }
}

export default async function PartyPage({ params }: { params: Promise<{ abbr: string }> }) {
  const { abbr } = await params
  const db = getDB()

  const A = abbr.toUpperCase()
  const [snapC, snapS, snapD] = await Promise.all([
    getSnapshot<PartyCohesion>('snap_party_cohesion'),
    getSnapshot<PoliticianStats>('chamber_list_senator_stats'),
    getSnapshot<PoliticianStats>('chamber_list_deputy_stats'),
  ])
  const [r0, r1, r2, r3, r4] = await Promise.all([
    snapC ? Promise.resolve({ data: snapC.find(p => p.abbreviation === A) ?? null }) : db.from('party_cohesion').select('*').eq('abbreviation', A).maybeSingle(),
    snapS ? Promise.resolve({ data: snapS.filter(p => p.party_abbr === A) }) : db.from('senator_stats').select('politician_id, name, first_name, total_votes, deviation_pct').eq('party_abbr', A).eq('active', true).order('name'),
    snapD ? Promise.resolve({ data: snapD.filter(p => p.party_abbr === A) }) : db.from('deputy_stats').select('politician_id, name, first_name, total_votes, deviation_pct').eq('party_abbr', A).eq('active', true).order('name'),
    db.from('party_majority_votes').select('*').eq('party_abbr', abbr.toUpperCase())
      .order('vote_date', { ascending: false }).limit(20),
    db.from('party_absence').select('absence_pct').eq('abbreviation', abbr.toUpperCase()).maybeSingle(),
  ])

  // party_majority_votes is a heavy view that times out under load; an error
  // here used to cache «Nu există date» for an hour. Retry once, then throw so
  // ISR keeps serving the last good page.
  if (r3.error) {
    const again = await db.from('party_majority_votes').select('*').eq('party_abbr', abbr.toUpperCase())
      .order('vote_date', { ascending: false }).limit(20)
    if (again.error) throw new Error(`party_majority_votes ${A}: ${again.error.message}`)
    Object.assign(r3, again)
  }
  const memberErr = ('error' in r1 && r1.error) || ('error' in r2 && r2.error)
  if (memberErr) throw new Error(`party members ${A}: ${memberErr.message}`)

  const cohesion    = r0.data as PartyCohesion | null
  const senators    = r1.data as PoliticianStats[] | null
  const deputies    = r2.data as PoliticianStats[] | null
  const recentVotes = r3.data as PartyMajorityVote[] | null
  // party_majority_votes has no vote_type; fetch it for the 20 rows shown so
  // rejection-report votes read «Pentru respingere», not «Pentru».
  const rejectionIds = new Set<string>()
  const shortTitles = new Map<string, string>()
  if (recentVotes?.length) {
    const { data: vt } = await db.from('votes').select('id, vote_type, laws(title, headline, explainer, pro_contra)').in('id', recentVotes.map(v => v.vote_id))
    for (const v of vt ?? []) {
      if (isRejectionVote(v.vote_type)) rejectionIds.add(v.id)
      const l = (v as unknown as { laws: Parameters<typeof shortLawTitle>[0] }).laws
      if (l) shortTitles.set(v.id, capFirst(shortLawTitle(l)))
    }
  }
  const absencePct  = (r4.data as { absence_pct: number | null } | null)?.absence_pct ?? null

  if (!cohesion) notFound()

  // IND/MIN are catch-all labels, not parties — no party line, so cohesion,
  // deviations and "party position" make no sense for them.
  const noLine = !hasPartyLine(cohesion.abbreviation)

  return (
    <div className="space-y-10">
      {/* Cover in the party colour (option A, owner pick 2026-12-05): name and
          the key numbers, each labelled in words; text ink or white by contrast */}
      <div className="p-6 sm:p-8" style={{ backgroundColor: cohesion.color || '#6E7480', color: textOn(cohesion.color) }}>
        <div className="text-[15px] font-bold">{cohesion.abbreviation}</div>
        <h1 className="font-serif text-[30px] sm:text-[40px] font-normal leading-[1.1] mt-1" style={{ color: 'inherit' }}>{cohesion.name}</h1>
        {noLine && (
          <p className="text-[15px] mt-2 max-w-[65ch]">
            Grup de parlamentari fără partid comun. Nu există linie de partid, deci nu calculăm cât de unit votează sau devierile.
          </p>
        )}
        <div className="mt-6 flex flex-wrap gap-x-10 gap-y-5">
          {[
            [String(senators?.length ?? 0), (senators?.length ?? 0) === 1 ? 'senator' : 'senatori', null],
            [String(deputies?.length ?? 0), (deputies?.length ?? 0) === 1 ? 'deputat' : 'deputați', null],
            ...(!noLine ? [[pct(cohesion.cohesion_pct), 'votează unit', METRIC_TIPS.coeziune]] : []),
            ...(!noLine && cohesion.total_active_votes ? [[dec1(cohesion.deviation_count / cohesion.total_active_votes * 100), 'devieri la 100 de voturi', METRIC_TIPS.devieri]] : []),
            ...(absencePct != null ? [[pct(absencePct), 'absență medie', METRIC_TIPS.absenta]] : []),
          ].map(([n, l, tip]) => (
            <div key={l as string} title={(tip as string | null) ?? undefined}>
              <div className="font-serif text-[44px] sm:text-[52px] leading-none tabular-nums">{n}</div>
              <div className="text-[14px] mt-1">{l}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Members — two columns: senators | deputies */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-8 gap-y-10">
      {[
        { label: 'Senatori', members: senators, basePath: '/senatori' },
        { label: 'Deputați',  members: deputies,  basePath: '/deputati' },
      ].map(({ label, members, basePath }) => (
        <div key={label}>
          <h2 className="font-serif text-[20px] font-normal text-foreground border-b-2 border-sidebar pb-[5px] mb-4">
            {label} ({members?.length ?? 0})
          </h2>
          {!members?.length ? (
            <p className="text-sm text-muted">Nu există date.</p>
          ) : (
            <div className="overflow-x-auto">
              <ShowMore as="table" count={members.length} className="w-full text-[15px]">
                <thead>
                  <tr className="border-b-2 border-sidebar text-xs text-faint">
                    <th className="text-left py-2.5 px-3 font-medium">Nume</th>
                    <th className="text-right py-2.5 px-3 font-medium hidden md:table-cell">Voturi</th>
                    <th className="text-right py-2.5 px-3 font-medium">Devieri</th>
                  </tr>
                </thead>
                <tbody>
                  {members.map(m => (
                    <tr key={m.politician_id} className="border-b border-rim hover:bg-raised transition-colors">
                      <td className="py-2.5 px-3">
                        <Link href={`${basePath}/${personSlug(m.first_name, m.name)}`} className="font-medium text-foreground hover:underline">
                          {m.first_name} {m.name}
                        </Link>
                      </td>
                      <td className="py-2.5 px-3 text-right text-muted tabular-nums hidden md:table-cell">
                        {m.total_votes}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums">
                        {noLine ? (
                          <span className="text-faint" title="Fără linie de partid">–</span>
                        ) : (
                          <span className={m.deviation_pct != null && m.deviation_pct > 10 ? 'text-deviere font-bold' : 'text-muted'}>
                            
                            {pct(m.deviation_pct)}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </ShowMore>
            </div>
          )}
        </div>
      ))}
      </div>

      {/* Vote history — a "party position" only exists for real parties */}
      {!noLine && (
      <div>
        <h2 className="font-serif text-[20px] font-normal text-foreground border-b-2 border-sidebar pb-[5px] mb-4">
          Poziție partid (ultimele 20 voturi) <InfoHint title="Poziție partid" tip={METRIC_TIPS.pozitie} />
        </h2>
        {!recentVotes?.length ? (
          <p className="text-sm text-muted">Nu există date.</p>
        ) : (
          <div className="overflow-x-auto">
            <ShowMore as="table" count={recentVotes.length} className="w-full text-[15px]">
              <thead>
                <tr className="border-b-2 border-sidebar text-xs text-faint">
                  <th className="text-left py-2.5 px-3 font-medium">Cod</th>
                  <th className="text-left py-2.5 px-3 font-medium hidden md:table-cell">Titlu</th>
                  <th className="text-left py-2.5 px-3 font-medium hidden sm:table-cell">Dată</th>
                  <th className="text-left py-2.5 px-3 font-medium">Poziție partid</th>
                  <th className="text-left py-2.5 px-3 font-medium hidden md:table-cell">Rezultat</th>
                </tr>
              </thead>
              <tbody>
                {recentVotes.map(v => (
                  <tr key={v.vote_id} className="border-b border-rim hover:bg-raised transition-colors">
                    <td className="py-2.5 px-3">
                      <Link href={`/voturi/${v.vote_id}`} className="font-mono hover:underline text-foreground">
                        {v.law_code}
                      </Link>
                    </td>
                    <td className="py-2.5 px-3 text-muted max-w-xs hidden md:table-cell">
                      <span className="line-clamp-1" title={v.law_title ?? undefined}>{shortTitles.get(v.vote_id) || capFirst(compressOfficialTitle(v.law_title))}</span>
                    </td>
                    <td className="py-2.5 px-3 text-muted whitespace-nowrap hidden sm:table-cell">
                      {formatDate(v.vote_date)}
                    </td>
                    <td className="py-2.5 px-3 font-semibold" style={{ color: choiceColor(v.majority_choice) }}>
                      {choiceLabel(v.majority_choice, rejectionIds.has(v.vote_id))}
                      <span className="text-abstention font-normal ml-2 tabular-nums">({v.majority_count})</span>
                    </td>
                    <td className="py-2.5 px-3 hidden md:table-cell">
                      <OutcomeBadge outcome={v.outcome} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </ShowMore>
          </div>
        )}
      </div>
      )}
    </div>
  )
}
