import { cache } from 'react'
import { ShowMore } from '@/components/show-more'
import { notFound } from 'next/navigation'
import Link from 'next/link'
import type { Metadata } from 'next'
import { getDB } from '@/lib/supabase'
import { partyOf } from '@/lib/party'
import { formatDate, shortLawTitle, compressOfficialTitle, choiceLabel, choiceColor, countNoun, capFirst, lawSlug, personSlug, CHAMBER_SEATS, isRejectionVote } from '@/lib/utils'
import { PartyBadge } from '@/components/party-badge'
import { AiSummary } from '@/components/ai-summary'
import { VotePartyBars } from '@/components/vote-party-bars'
import { RESULT_BG } from '@/components/vote-tile'
import { coverColor } from '@/lib/category-colors'
import { textOn } from '@/lib/on-color'
import { voteThreshold } from '@/lib/threshold'
import { SeatArc } from '@/components/seat-arc'
import { ShareButtons } from '@/components/share-buttons'
import { HoverNames, type HoverPerson } from '@/components/hover-names'
import { CardDownload } from '@/components/card-download'
import { voteSourceUrl } from '@/lib/types'
import type { VoteWithLaw, PoliticianVoteWithDetails, PartyVoteBreakdown } from '@/lib/types'

export const revalidate = 600 // ISR — CDN-cache per vote for 10 min (see homepage note)
export const dynamicParams = true
export async function generateStaticParams() { return [] }

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? 'https://la-butoane.ro'

// cache(): generateMetadata and the page both need the vote — one query per render
const getVote = cache(async (id: string): Promise<VoteWithLaw | null> => {
  const { data } = await getDB().from('votes').select('*, laws(*)').eq('id', id).maybeSingle()
  return data as VoteWithLaw | null
})

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>
}): Promise<Metadata> {
  const { id } = await params
  const vote = await getVote(id)
  // real 404 for unknown ids — notFound() only in the page body leaves a
  // soft-404 (200 + noindex) once the loading shell has streamed
  if (!vote) notFound()

  const code    = vote.laws?.code ?? 'Vot de plen'
  const short   = capFirst(vote.laws ? shortLawTitle(vote.laws) : compressOfficialTitle(vote.description)) || 'Vot fără lege asociată'
  const outcome = vote.outcome === 'adoptat' ? 'adoptat' : vote.outcome === 'respins' ? 'respins' : null
  const desc    = [
    `${vote.laws?.code ? `Proiectul ${vote.laws.code}` : 'Votul'}${outcome ? ` a fost ${outcome}` : ''} pe ${formatDate(vote.vote_date)}.`,
    isRejectionVote(vote.vote_type)
      ? `Vot pe raportul de respingere: ${vote.for_count ?? 0} pentru respingere, ${vote.against_count ?? 0} împotrivă, ${vote.abstention_count ?? 0} abțineri.`
      : `${vote.for_count ?? 0} pentru, ${vote.against_count ?? 0} împotrivă, ${vote.abstention_count ?? 0} abțineri.`,
  ].join(' ')
  const ogImage = `${SITE_URL}/api/og/vote?id=${id}`

  return {
    title: `${code}: ${short}`,
    description: desc,
    openGraph: { title: `${code}: ${short}`, description: desc, images: [{ url: ogImage, width: 1200, height: 630 }] },
    twitter:    { card: 'summary_large_image', title: `${code}: ${short}`, description: desc, images: [ogImage] },
  }
}

export default async function VoteDetail({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const db = getDB()

  const [vote, r1, r2] = await Promise.all([
    getVote(id),
    db
      .from('politician_votes')
      .select('id, politician_id, vote_choice, party_line_deviation, politicians!inner(first_name, name, parties(abbreviation, color))')
      .eq('vote_id', id)
      .order('vote_choice'),
    db.from('party_vote_breakdown').select('*').eq('vote_id', id),
  ])

  const senatorVotes = r1.data as unknown as PoliticianVoteWithDetails[] | null
  const breakdown    = r2.data as PartyVoteBreakdown[] | null

  if (!vote) notFound()

  // Active roster of the vote's chamber — one query supplies both the occupied
  // seat count (tracks vacancies the nominal totals miss) and the names for the
  // synthetic absents below. Sanity floor: a broken/short roster must not zero
  // out absentees, so fall back to the nominal seat totals.
  const { data: rosterData } = await db
    .from('politicians')
    .select('id, name, first_name, parties(abbreviation, color)')
    .eq('chamber', vote.chamber)
    .eq('active', true)
  const roster = (rosterData ?? []) as any[]
  const seats = roster.length > 100 ? roster.length : CHAMBER_SEATS[vote.chamber]

  // True absentees: official chamber seats − everyone counted here (distinct
  // from not_voted_count = present but didn't press a button). Joint sessions
  // (Chamber + Senate together) have more participants than one chamber's
  // seats — there the single-chamber absentee framing is meaningless, so hide it.
  const participants = (vote.for_count ?? 0) + (vote.against_count ?? 0)
    + (vote.abstention_count ?? 0) + (vote.not_voted_count ?? 0)
  const jointSession = participants > seats
  const absentCount = jointSession ? null : Math.max(0, seats - participants)
  const rejection = isRejectionVote(vote.vote_type)

  // The source only names *some* absentees individually (a roll call rarely lists
  // every empty seat). Fill the gap: any active member of this chamber with no
  // recorded vote is shown as "Absent", so the list matches the count above.
  const CHOICE_ORDER: Record<string, number> = { for: 0, against: 1, abstention: 2, not_voted: 3, absent: 4 }
  let individualVotes = senatorVotes ?? []
  if (!jointSession && individualVotes.length > 0) {
    const recorded = new Set(individualVotes.map(sv => sv.politician_id))
    const synthetic = roster
      .filter(p => !recorded.has(p.id))
      .map(p => ({
        id: `absent-${p.id}`,
        politician_id: p.id,
        party_line_deviation: false,
        vote_choice: 'absent',
        politicians: { name: p.name, first_name: p.first_name, parties: p.parties },
      })) as PoliticianVoteWithDetails[]
    individualVotes = [...individualVotes, ...synthetic]
      .sort((a, b) => (CHOICE_ORDER[a.vote_choice] ?? 9) - (CHOICE_ORDER[b.vote_choice] ?? 9))
  }

  // adoption threshold (ordinary: majority of those present; organic: of all members)
  let threshold: Awaited<ReturnType<typeof voteThreshold>> = null
  if (vote.law_id && !rejection && !jointSession) {
    const seatsByParty: Record<string, number> = {}
    for (const p of roster) {
      const a = (p.parties as { abbreviation?: string } | null)?.abbreviation
      if (a) seatsByParty[a] = (seatsByParty[a] ?? 0) + 1
    }
    threshold = await voteThreshold(vote.law_id, vote.id, vote.chamber === 'deputies' ? 'camera' : 'senate', roster.length > 100 ? seatsByParty : null)
  }

  const cover   = coverColor(vote.laws?.law_category ?? null)
  const coverFg = textOn(cover)
  const band    = vote.outcome ? RESULT_BG[vote.outcome] : RESULT_BG.none
  const bandFg  = textOn(band)
  const chamberName = vote.chamber === 'deputies' ? 'Camera Deputaților' : 'Senat'
  const resultLine = vote.outcome === 'adoptat' ? `Adoptată de ${vote.chamber === 'deputies' ? 'Cameră' : 'Senat'}`
    : vote.outcome === 'respins' ? `Respinsă de ${vote.chamber === 'deputies' ? 'Cameră' : 'Senat'}`
    : 'Fără rezultat înregistrat'
  const title = capFirst(vote.laws ? shortLawTitle(vote.laws) : compressOfficialTitle(vote.description)) || 'Vot fără lege asociată'
  // the long official text (law title or vote description) only inside «Titlul oficial»
  const official = vote.laws?.title?.trim() || vote.description?.trim() || ''
  const deviatorCount = senatorVotes?.filter(sv => sv.party_line_deviation).length ?? 0
  const sourceUrl     = voteSourceUrl(vote)
  const isDep         = vote.chamber === 'deputies'
  const memberPath    = isDep ? '/deputati' : '/senatori'
  const memberNoun    = (n: number) =>
    isDep ? countNoun(n, 'deputat', 'deputați') : countNoun(n, 'senator', 'senatori')

  const person = (sv: PoliticianVoteWithDetails): HoverPerson => ({
    name: `${sv.politicians.first_name} ${sv.politicians.name}`.trim(),
    color: partyOf(sv.politicians).color,
    party: partyOf(sv.politicians).abbreviation,
  })
  const deviatorPeople = senatorVotes?.filter(sv => sv.party_line_deviation).map(person) ?? []
  // party -> vote_choice -> people, for hoverable numbers in the breakdown
  const voters: Record<string, Record<string, HoverPerson[]>> = {}
  for (const sv of individualVotes) {
    const party = partyOf(sv.politicians).abbreviation
    ;((voters[party] ??= {})[sv.vote_choice] ??= []).push(person(sv))
  }

  // party_vote_breakdown only counts recorded votes, so absentees per party
  // read as ~0. Where we synthesized the full roster (single chamber), rebuild
  // the breakdown from individualVotes so absents are attributed per party.
  let breakdownRows = breakdown ?? []
  if (!jointSession && individualVotes.length > 0) {
    const acc = new Map<string, { color: string; ch: Record<string, number> }>()
    for (const sv of individualVotes) {
      const abbr = partyOf(sv.politicians).abbreviation
      const e = acc.get(abbr) ?? acc.set(abbr, { color: partyOf(sv.politicians).color, ch: {} }).get(abbr)!
      e.ch[sv.vote_choice] = (e.ch[sv.vote_choice] ?? 0) + 1
    }
    breakdownRows = [...acc].flatMap(([abbr, { color, ch }]) =>
      Object.entries(ch).map(([choice, count]) => ({
        vote_id: id, party_id: abbr, party_name: abbr, party_abbr: abbr,
        party_color: color, vote_choice: choice as PartyVoteBreakdown['vote_choice'], count,
      })),
    )
  }


  return (
    <div className="space-y-6">

      {/* ── «Coperte pe categorii» (owner pick 2026-12-05): category cover, result band, four tiles */}
      <div>
        <div className="flex items-center gap-1.5 text-xs text-muted mb-3">
          <Link href="/voturi" className="hover:text-foreground transition-colors">Voturi</Link>
          <span className="text-faint">›</span>
          {vote.law_id && vote.laws ? (
            <Link href={`/legi/${lawSlug(vote.laws.code)}`} className="hover:text-foreground transition-colors font-semibold">
              {vote.laws.code}
            </Link>
          ) : (
            <span className="font-semibold">Vot de plen</span>
          )}
        </div>

        <div className="px-5 sm:px-7 pt-6 sm:pt-8 pb-6" style={{ backgroundColor: cover, color: coverFg }}>
          <div className="text-[13px] font-semibold tabular-nums">
            {[vote.laws?.law_category, vote.laws?.code ?? 'Vot de plen', chamberName, formatDate(vote.vote_date)].filter(Boolean).join(' · ')}
          </div>
          <h1 className="font-serif text-[28px] sm:text-[36px] leading-[1.12] mt-3 max-w-[30ch] text-balance" style={{ color: coverFg }}>{title}</h1>
          {official && official !== title && (
            <details className="mt-3 text-[13px] max-w-[80ch]">
              <summary className="cursor-pointer select-none w-fit underline underline-offset-2">Titlul oficial</summary>
              <p className="mt-1.5 leading-snug">{capFirst(official)}</p>
            </details>
          )}
          {vote.law_id && vote.laws && (
            <Link href={`/legi/${lawSlug(vote.laws.code)}`} className="inline-block mt-4 text-[14px] font-semibold underline underline-offset-4">
              Pagina legii {vote.laws.code}
            </Link>
          )}
        </div>

        <div className="mt-[2px] px-5 sm:px-7 py-3 text-[17px] sm:text-[19px] font-bold" style={{ backgroundColor: band, color: bandFg }}>
          {resultLine}
          {threshold && <span className="block sm:inline text-[14px] font-semibold sm:ml-3">{threshold.text}</span>}
        </div>

        {threshold && (() => {
          const { need, base, votesFor } = threshold.bar
          const f = Math.min(100, (100 * votesFor) / base), n = Math.min(99.6, (100 * need) / base)
          return (
            <div className="mt-[2px] bg-[#F1F2F4] px-5 sm:px-7 pt-4 pb-3">
              <div className="relative h-[18px] bg-white border border-[#C3C8CF]">
                <div className="h-full" style={{ width: `${f}%`, backgroundColor: votesFor >= need ? '#2EA871' : '#EE7B5E' }} />
                <div className="absolute -top-[6px] w-[3px] h-[28px] bg-foreground" style={{ left: `${n}%` }} />
              </div>
              <div className="relative h-5 mt-1.5 text-xs text-foreground">
                <span className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: `${n}%` }}>{`prag ${need}`}</span>
              </div>
              <p className="text-[13px] text-foreground">{`${votesFor} pentru, din ${need} necesare`}</p>
            </div>
          )
        })()}

        <div className="mt-[2px] grid grid-cols-2 sm:grid-cols-4 gap-[2px]">
          {[
            { label: rejection ? 'pentru respingere' : 'pentru', value: vote.for_count ?? 0, bg: '#2EA871' },
            { label: rejection ? 'împotriva respingerii' : 'împotrivă', value: vote.against_count ?? 0, bg: '#EE7B5E' },
            { label: (vote.abstention_count ?? 0) === 1 ? 'abținere' : 'abțineri', value: vote.abstention_count ?? 0, bg: '#E3A23C' },
            // absentees: seats minus present; a joint sitting (both chambers) has no single-chamber count
            { label: 'absenți', value: absentCount, bg: '#171A1F' },
          ].map(t => (
            <div key={t.label} className="min-h-[130px] sm:min-h-[150px] p-4 sm:p-5 flex flex-col justify-end" style={{ backgroundColor: t.bg, color: textOn(t.bg) }}>
              <span className="font-serif text-[48px] sm:text-[64px] leading-none tabular-nums">{t.value ?? 'n/a'}</span>
              <span className="text-[15px] sm:text-[17px] font-bold mt-1.5">{t.label}</span>
            </div>
          ))}
        </div>
        {(vote.not_voted_count ?? 0) > 0 && (
          <p className="mt-2 text-[13px] text-muted">
            {vote.not_voted_count} {memberNoun(vote.not_voted_count ?? 0)} au fost prezenți, dar nu au votat.
          </p>
        )}
        {jointSession && <p className="mt-2 text-[13px] text-muted">Ședință comună a celor două camere: absenții nu se pot număra pe o singură cameră.</p>}

        {rejection && (
          <p className="mt-3 text-sm text-muted max-w-[68ch]">
            Senatul a votat raportul de respingere al comisiei, nu proiectul în sine. «Pentru» înseamnă aici
            pentru respingerea proiectului, «împotrivă» înseamnă împotriva respingerii.
          </p>
        )}

        {/* Share row + official source */}
        <div className="mt-3 pt-3 border-t border-rim/50 flex items-center justify-between gap-4 flex-wrap">
          <div className="flex items-center gap-3 flex-wrap">
            <ShareButtons
              url={`${SITE_URL}/voturi/${vote.id}`}
              card={{ src: `/api/og/vote?id=${vote.id}`, filename: `labutoane-vot-${(vote.laws?.code ?? 'plen').replace(/[^\w]+/g, '-')}.png` }}
              tweet={`${vote.laws?.code ?? 'Vot de plen'}: ${title}. ${vote.outcome === 'adoptat' ? 'Adoptată' : vote.outcome === 'respins' ? 'Respinsă' : ''} cu ${vote.for_count ?? 0} ${rejection ? 'pentru respingere' : 'pentru'} și ${vote.against_count ?? 0} împotrivă. ${SITE_URL}/voturi/${vote.id}`}
            />
            {deviatorCount > 0 && (
              <CardDownload
                href={`/api/og/deviationcard?vote=${vote.id}`}
                filename={`labutoane-devieri-${(vote.laws?.code ?? 'vot').replace(/[^\w]+/g, '-')}.png`}
                label="Card devieri"
              />
            )}
          </div>
          {sourceUrl && (
            <a
              href={sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs text-muted hover:text-foreground transition-colors whitespace-nowrap"
            >
              Sursă oficială: {vote.chamber === 'deputies' ? 'cdep.ro' : 'senat.ro'}
            </a>
          )}
        </div>
      </div>

      {/* ── AI law summary (same box as the law page) ────── */}
      {vote.laws?.summary && (
        <AiSummary
          summary={vote.laws.summary}
          isAi={vote.laws.summary_is_ai}
          emUrl={vote.laws.em_url}
          code={vote.laws.code}
          motivare={vote.laws.motivare_initiatori}
          summarySource={vote.laws.summary_source}
          billPdfUrl={vote.laws.bill_pdf_url}
        />
      )}

      {/* ── Parties: one solid bar each ─────────────────── */}
      {breakdownRows.length > 0 && (
        <section>
          <div className="flex items-baseline justify-between gap-3 flex-wrap border-b-2 border-sidebar pb-[5px] mb-4">
            <h2 className="font-serif text-[22px] text-foreground">Partidele, după cum au votat</h2>
            <span className="flex gap-3 flex-wrap text-xs text-muted">
              {[['#2EA871', rejection ? 'pentru respingere' : 'pentru'], ['#EE7B5E', rejection ? 'împotriva respingerii' : 'împotrivă'], ['#E3A23C', 'abțineri'], ['#F1F2F4', 'absenți']].map(([c, l]) => (
                <span key={l} className="flex items-center gap-1.5"><span className="w-3 h-3 border border-[#C3C8CF]" style={{ backgroundColor: c }} />{l}</span>
              ))}
            </span>
          </div>
          <p className="text-[13px] text-muted mb-3">Fiecare bară e un partid: toți membrii lui din {vote.chamber === 'deputies' ? 'Cameră' : 'Senat'}, împărțiți după cum au votat. Treci cu mouse-ul peste un număr ca să vezi numele.</p>
          <VotePartyBars rows={breakdownRows} voters={voters} rejection={rejection} />
        </section>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-[1fr_320px] gap-8 items-start">

          {/* Seat arc */}
          <div className="xl:col-start-2 xl:row-start-1">
            <h2 className="font-serif text-[20px] text-foreground border-b-2 border-sidebar pb-[5px] mb-3">
              În plen · {vote.present_count ?? 'n/a'} {memberNoun(vote.present_count ?? 2)} prezenți
            </h2>
            <div className="py-2 flex flex-col items-center">
              <SeatArc
                forCount={vote.for_count ?? 0}
                againstCount={vote.against_count ?? 0}
                abstentionCount={vote.abstention_count ?? 0}
                notVotedCount={vote.not_voted_count ?? 0}
                absentCount={absentCount ?? 0}
                outcome={vote.outcome}
                bare
              />
            </div>
          </div>

          {/* Individual senator votes */}
          {individualVotes.length > 0 && (
            <div className="xl:col-start-1 xl:row-start-1">
              <h2 className="font-serif text-[20px] text-foreground border-b-2 border-sidebar pb-[5px] mb-3">
                Cine cum a votat, pe nume
              </h2>
              {deviatorCount > 0 && (
                <p className="text-sm text-muted mb-3">
                  <HoverNames people={deviatorPeople} title="Au deviat de la linia de partid">
                    <span className="text-deviere font-semibold">
                      {deviatorCount} {memberNoun(deviatorCount)}
                    </span>
                  </HoverNames>{' '}
                  {deviatorCount === 1 ? 'a votat' : 'au votat'} împotriva liniei de partid.
                </p>
              )}
              <ShowMore className="border-y border-rim overflow-hidden divide-y divide-rim">
                {individualVotes.map(sv => (
                  <Link
                    key={sv.id}
                    href={`${memberPath}/${personSlug(sv.politicians.first_name, sv.politicians.name)}`}
                    className="flex items-center gap-3 px-4 py-3 hover:bg-raised transition-colors"
                    style={sv.party_line_deviation ? { backgroundColor: 'rgba(227,162,60,0.12)' } : undefined}
                  >
                    <span className="text-sm text-foreground font-medium flex-1 flex items-center gap-1.5">
                      {sv.politicians.first_name} {sv.politicians.name}
                      {sv.party_line_deviation && (
                        <span className="text-xs text-deviere font-bold">deviere</span>
                      )}
                    </span>
                    {/* noLink: this badge sits inside the row <Link>; nested <a> breaks hydration */}
                    <PartyBadge
                      abbreviation={partyOf(sv.politicians).abbreviation}
                      color={partyOf(sv.politicians).color}
                      noLink
                    />
                    <span
                      className={`text-sm font-bold text-right tabular-nums ${rejection ? 'w-auto whitespace-nowrap' : 'w-20'}`}
                      style={{ color: choiceColor(sv.vote_choice) }}
                    >
                      {choiceLabel(sv.vote_choice, rejection)}
                    </span>
                  </Link>
                ))}
              </ShowMore>
            </div>
          )}
      </div>
    </div>
  )
}
