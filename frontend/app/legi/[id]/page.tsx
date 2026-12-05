import { cache } from 'react'
import { notFound } from 'next/navigation'
import Link from 'next/link'
import type { Metadata } from 'next'
import { getDB } from '@/lib/supabase'
import { formatDate, capFirst, shortLawTitle, isUuid, lawSlug, plainSummary, slugToCode, jsonLd, isRejectionVote } from '@/lib/utils'
import { activeSeats } from '@/lib/seats'
import { OutcomeBadge } from '@/components/outcome-badge'
import { AiSummary } from '@/components/ai-summary'
import { LawExplainer } from '@/components/law-explainer'
import { ShareButtons } from '@/components/share-buttons'
import type { ProContra } from '@/components/cards/args-card'
import { SeatArc } from '@/components/seat-arc'
import { LawTimeline } from '@/components/law-timeline'
import { BaseLawBadges } from '@/components/base-law-badge'
import { CategoryBadge } from '@/components/category-badge'
import { ReportMistake } from '@/components/report-mistake'
import { FollowButton } from '@/components/follow-button'
import type { LawStatus, PartyVoteBreakdown, LawExplainer as LawExplainerData } from '@/lib/types'

export const revalidate = 3600
// Enable on-demand ISR for this dynamic segment: without generateStaticParams,
// OpenNext serves `[id]` pages no-store (dynamic) despite `revalidate`, so every
// shared law link hit Supabase. Empty list = pre-render none, cache on first hit.
export const dynamicParams = true
export async function generateStaticParams() { return [] }

// A law is addressed by its code slug (/legi/L597-2025); UUIDs still resolve
// (old shared/indexed links) and get redirected to the canonical slug.
// cache(): generateMetadata and the page share one query per render.
const getLaw = cache(async (id: string): Promise<LawStatus | null> => {
  const q = getDB().from('law_status').select('*')
  // ilike, not eq: codes are typed and pasted lower-cased ("/legi/l230-2026"),
  // and Postgres eq is case-sensitive, so those all 404'd. Codes are
  // [A-Za-z]+\d+/\d+ — no % or _ — so there is nothing to escape here.
  const { data } = await (isUuid(id) ? q.eq('law_id', id) : q.ilike('code', slugToCode(id)).limit(1)).maybeSingle()
  return data as LawStatus | null
})

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params
  const law = await getLaw(id)
  // real 404 for unknown codes — see deputati/[id]
  if (!law) notFound()
  // plain-language summary as the description (unique per law — was the generic
  // site description on all 1200+ law pages); law-specific 1200×630 OG card
  const desc = (law.summary
    ? plainSummary(law.summary)
    : `${law.code}: ${(law.title ?? '').trim()}`).slice(0, 300)
  const og = `${process.env.NEXT_PUBLIC_SITE_URL ?? ''}/api/og/lawlink?id=${law.law_id}`
  const title = `${law.code}: ${(law.title ?? '').slice(0, 60)}`
  return {
    title,
    description: desc,
    alternates: { canonical: `/legi/${lawSlug(law.code)}` },
    openGraph: { title, description: desc, images: [{ url: og, width: 1200, height: 630 }] },
    twitter: { card: 'summary_large_image', title, description: desc, images: [og] },
  }
}

export default async function LawDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const db = getDB()

  const law = await getLaw(id)
  if (!law) notFound()
  // UUID / wrong-case URLs still serve the page; the canonical tag (in
  // generateMetadata) points search engines at the code-slug URL.

  // Absentees per chamber: official seats − present. Joint sessions (present >
  // one chamber's seats) return null — the single-chamber framing doesn't apply.
  // notVoted rides along so the seat arc can draw the full chamber exactly like
  // the vote page: voters → present-not-voting (darker grey) → absent (light).
  async function absentFor(voteId: string | null, chamber: 'senate' | 'deputies') {
    if (!voteId) return null
    const { data } = await db
      .from('votes')
      .select('present_count, for_count, against_count, abstention_count, not_voted_count, vote_type')
      .eq('id', voteId)
      .maybeSingle()
    if (!data) return null
    const seats = await activeSeats(chamber)
    const present = data.present_count
      ?? (data.for_count ?? 0) + (data.against_count ?? 0) + (data.abstention_count ?? 0) + (data.not_voted_count ?? 0)
    return {
      absent: present > seats ? null : Math.max(0, seats - present),
      notVoted: data.not_voted_count ?? 0,
      rejection: isRejectionVote(data.vote_type),
    }
  }

  // Fetch party breakdowns + absentees for both chambers in parallel
  const [senateBreakdown, cameraBreakdown, senateAbsent, cameraAbsent, lawRow, initiators] = await Promise.all([
    law.senate_vote_id
      ? db.from('party_vote_breakdown').select('*').eq('vote_id', law.senate_vote_id).then(r => r.data as PartyVoteBreakdown[] | null)
      : Promise.resolve(null),
    law.camera_vote_id
      ? db.from('party_vote_breakdown').select('*').eq('vote_id', law.camera_vote_id).then(r => r.data as PartyVoteBreakdown[] | null)
      : Promise.resolve(null),
    absentFor(law.senate_vote_id, 'senate'),
    absentFor(law.camera_vote_id, 'deputies'),
    // law.law_id, NOT the route param — the param is usually a code slug
    // (L99-2026) and uuid columns reject it, silently hiding the initiators.
    db.from('laws').select('initiator_type, explainer, explainer_source, pro_contra, headline').eq('id', law.law_id).maybeSingle().then(r => r.data as { initiator_type: string | null; explainer: LawExplainerData | null; explainer_source: string | null; pro_contra: ProContra | null; headline: string | null } | null),
    db.from('law_initiators')
      .select('name_raw, party_raw, role_raw, politician_id, politicians(chamber)')
      .eq('law_id', law.law_id)
      .order('name_raw')
      .then(r => (r.data ?? []) as unknown as { name_raw: string; party_raw: string | null; role_raw: string | null; politician_id: string | null; politicians: { chamber: string } | null }[]),
  ])
  const initiatorType = lawRow?.initiator_type ?? null

  const lawLd = {
    '@context': 'https://schema.org',
    '@type': 'Legislation',
    name: capFirst(law.title),
    legislationIdentifier: law.code,
    inLanguage: 'ro',
    ...(law.summary ? { abstract: plainSummary(law.summary) } : {}),
    legislationPassedBy: { '@type': 'Organization', name: 'Parlamentul României' },
  }

  return (
    <div className="space-y-10">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(lawLd) }} />

      {/* Breadcrumb */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-1.5 text-xs text-muted">
          <Link href="/legi" className="hover:text-foreground transition-colors">Legi</Link>
          <span className="text-faint">›</span>
          <span className="font-semibold text-foreground font-mono">{law.code}</span>
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          {(() => {
            // next to «Urmărește» (owner, 2026-12-05)
            const url = `${process.env.NEXT_PUBLIC_SITE_URL ?? 'https://la-butoane.ro'}/legi/${lawSlug(law.code).toLowerCase()}`
            const short = capFirst(shortLawTitle({ title: law.title, ...lawRow }))
            return <ShareButtons compact url={url} tweet={`${short} (${law.code}) ${url}`} cards={[
              { label: 'Pe scurt', src: `/api/og/hookcard?id=${law.law_id}`, filename: `labutoane-${lawSlug(law.code).toLowerCase()}.png` },
              ...(law.senate_vote_id || law.camera_vote_id ? [{ label: 'Cum au votat camerele', src: `/api/og/chambercard?id=${law.law_id}`, filename: `labutoane-${lawSlug(law.code).toLowerCase()}-voturi.png` }] : []),
              ...(lawRow?.initiator_type ? [{ label: 'Cine a propus-o', src: `/api/og/initiatorcard?id=${law.law_id}&full=1`, filename: `labutoane-${lawSlug(law.code).toLowerCase()}-initiatori.png` }] : []),
            ]} />
          })()}
          <FollowButton targetType="law" targetId={law.law_id} what="această lege" />
          <ReportMistake context={{ lege: law.code, pagina: '/legi/' + law.law_id }} variant="button" />
        </div>
      </div>

      {/* Header */}
      <div>
        <div className="flex items-center gap-2 mb-2 flex-wrap">
          <span className="font-mono text-sm font-bold text-muted">{law.code}</span>
          {law.law_category && <CategoryBadge category={law.law_category} className="text-xs" />}
          <BaseLawBadges title={law.title} />
        </div>
        {/* the big line is the plain short title; the official title stays, small (owner, 2026-12-04) */}
        <h1 className="font-serif text-[26px] sm:text-[32px] font-normal tracking-[-0.01em] leading-[1.15] text-foreground text-balance">{capFirst(shortLawTitle({ title: law.title, ...lawRow }))}</h1>
        {shortLawTitle({ title: law.title, ...lawRow }) !== law.title.trim() && (
          <details className="mt-2 text-[13px] text-muted max-w-[80ch]">
            <summary className="cursor-pointer select-none w-fit hover:text-foreground">Titlul oficial</summary>
            <p className="mt-1.5 leading-snug">{capFirst(law.title)}</p>
          </details>
        )}

        {lawRow?.explainer && (
          <div className="mt-5">
            <LawExplainer data={lawRow.explainer} source={lawRow.explainer_source} code={law.code} hideTitle />
          </div>
        )}

        {/* the two chamber votes sit right under «Pe scurt», where pro/contra was (owner, 2026-12-05) */}
        <div className="mt-6 grid gap-3 sm:grid-cols-2 max-w-[720px]">
        <ChamberSection
          chamber="Senat"
          voteId={law.senate_vote_id}
          date={law.senate_vote_date}
          outcome={law.senate_outcome}
          forCount={law.senate_for}
          againstCount={law.senate_against}
          abstentionCount={law.senate_abstentions}
          breakdown={senateBreakdown}
          absentCount={senateAbsent?.absent ?? null}
          notVotedCount={senateAbsent?.notVoted ?? 0}
          rejection={senateAbsent?.rejection ?? false}
          passed={!!law.presidential_status}
        />

        <ChamberSection
          chamber="Camera Deputaților"
          voteId={law.camera_vote_id}
          date={law.camera_vote_date}
          outcome={law.camera_outcome}
          forCount={law.camera_for}
          againstCount={law.camera_against}
          abstentionCount={law.camera_abstentions}
          breakdown={cameraBreakdown}
          absentCount={cameraAbsent?.absent ?? null}
          notVotedCount={cameraAbsent?.notVoted ?? 0}
          rejection={cameraAbsent?.rejection ?? false}
          passed={!!law.presidential_status}
        />
        </div>

        {law.summary && (() => {
          const summary = (
            <AiSummary
              summary={law.summary}
              isAi={law.summary_is_ai}
              emUrl={law.em_url}
              code={law.code}
              motivare={law.motivare_initiatori}
              summarySource={law.summary_source}
              billPdfUrl={law.bill_pdf_url}
            />
          )
          // with an explainer of the final text on top, the draft's summary is
          // background — folded, so two summaries never contradict each other
          // in plain view (L470/2026: the draft postponed admission, the law doesn't)
          return lawRow?.explainer || lawRow?.pro_contra?.pentru ? (
            <details className="mt-4">
              <summary className="cursor-pointer select-none text-[13px] text-muted hover:text-foreground w-fit">
                Proiectul inițial și motivarea inițiatorilor
              </summary>
              <div className="mt-3">{summary}</div>
            </details>
          ) : (
            <div className="mt-5">{summary}</div>
          )
        })()}

        {law.em_url && !law.summary && (
          <a
            href={law.em_url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 mt-3 text-sm text-muted hover:text-foreground transition-colors"
          >
            Citește expunerea de motive (PDF)
          </a>
        )}

        {/* Who proposed it */}
        {initiatorType === 'guvern' && (
          <p className="mt-4 text-sm text-muted">
            <span className="font-semibold text-foreground">Inițiativă:</span> Guvernul României
          </p>
        )}
        {initiatorType === 'cetateni' && (
          <p className="mt-4 text-sm text-muted">
            <span className="font-semibold text-foreground">Inițiativă:</span> cetățenească
          </p>
        )}
        {initiatorType === 'parlamentari' && initiators.length > 0 && (
          <details className="mt-4 text-sm text-muted group">
            <summary className="cursor-pointer select-none list-none [&::-webkit-details-marker]:hidden">
              <span className="font-semibold text-foreground">{`Inițiatori (${initiators.length}):`}</span>{' '}
              {initiators.slice(0, 3).map(i => i.name_raw).join(', ')}
              {initiators.length > 3 && (
                <span className="text-adoptat font-medium group-open:hidden">{` + încă ${initiators.length - 3} ›`}</span>
              )}
            </summary>
            <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
              {initiators.map(i => {
                const href = i.politician_id
                  ? `/${i.politicians?.chamber === 'deputies' ? 'deputati' : 'senatori'}/${i.politician_id}`
                  : null
                const label = `${i.name_raw}${i.party_raw ? ` (${i.party_raw})` : ''}`
                return href ? (
                  <Link key={i.name_raw} href={href} className="hover:text-foreground underline underline-offset-2 transition-colors">
                    {label}
                  </Link>
                ) : (
                  <span key={i.name_raw}>{label}</span>
                )
              })}
            </div>
          </details>
        )}
      </div>

      {/* Timeline */}
      <div className="border-t border-rim py-5">
        <LawTimeline law={law} />
      </div>

    </div>
  )
}

function ChamberSection({
  chamber, voteId, date, outcome, forCount, againstCount, abstentionCount, breakdown, passed, absentCount, notVotedCount,
  rejection,
}: {
  rejection: boolean
  chamber: string
  voteId: string | null
  date: string | null
  outcome: 'adoptat' | 'respins' | null
  forCount: number | null
  againstCount: number | null
  abstentionCount: number | null
  breakdown: PartyVoteBreakdown[] | null
  passed: boolean
  absentCount: number | null
  notVotedCount: number
}) {
  const borderColor =
    outcome === 'adoptat' ? 'border-adoptat/30' :
    outcome === 'respins' ? 'border-respins/30' :
    'border-rim'

  // compact (owner, 2026-12-05: «a quarter of the size»): the two chambers sit side by
  // side, a small arc, one short line per party
  const parties = new Map<string, { abbr: string; color: string; for: number; against: number; abstention: number }>()
  for (const r of breakdown ?? []) {
    const abbr = r.party_abbr === 'P' ? 'IND' : r.party_abbr
    const p = parties.get(abbr) ?? { abbr, color: r.party_color, for: 0, against: 0, abstention: 0 }
    if (r.vote_choice === 'for' || r.vote_choice === 'against' || r.vote_choice === 'abstention') p[r.vote_choice] += r.count
    parties.set(abbr, p)
  }
  const rows = [...parties.values()].filter(p => p.for + p.against + p.abstention > 0)
    .sort((x, y) => (y.for + y.against + y.abstention) - (x.for + x.against + x.abstention))

  return (
    <div className={`rounded-lg border ${voteId ? borderColor : 'border-dashed border-rim'} p-4`}>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-xs font-semibold text-foreground">{chamber}</span>
        {voteId
          ? <OutcomeBadge outcome={outcome} />
          : passed
            ? <span className="text-xs text-adoptat/80 italic">Fără vot în plen</span>
            : <span className="text-xs text-faint italic">Nesupus la vot</span>}
      </div>

      {!voteId ? (
        <p className="mt-2 text-xs text-faint">
          {passed ? 'Adoptată tacit sau fără vot înregistrat.' : 'Această cameră nu a votat încă.'}
        </p>
      ) : (
        <>
          {date && (
            <p className="text-xs text-muted mt-0.5">
              {formatDate(date)}
              {rejection && ' · vot pe raportul de respingere'}
            </p>
          )}
          <div className="flex items-center gap-4 mt-2">
            <div className="w-[120px] flex-shrink-0">
              <SeatArc
                forCount={forCount ?? 0}
                againstCount={againstCount ?? 0}
                abstentionCount={abstentionCount ?? 0}
                notVotedCount={notVotedCount}
                absentCount={absentCount ?? 0}
                outcome={outcome}
                bare
              />
            </div>
            <div className="text-[12px] leading-5 tabular-nums">
              <div><span className="font-bold text-adoptat">{forCount ?? 0}</span> <span className="text-muted">{rejection ? 'pentru respingere' : 'pentru'}</span></div>
              <div><span className="font-bold text-respins">{againstCount ?? 0}</span> <span className="text-muted">împotrivă</span></div>
              <div><span className="font-bold text-abstention">{abstentionCount ?? 0}</span> <span className="text-muted">abțineri</span></div>
              {absentCount != null && <div><span className="font-bold text-foreground">{absentCount}</span> <span className="text-muted">absenți</span></div>}
            </div>
          </div>
          {rows.length > 0 && (
            <ul className="mt-2 grid grid-cols-2 gap-x-3 text-xs leading-[18px] tabular-nums">
              {rows.map(p => (
                <li key={p.abbr} className="flex items-baseline justify-between gap-2 min-w-0">
                  <span className="font-semibold truncate" style={{ color: p.color }}>{p.abbr}</span>
                  <span className="text-muted whitespace-nowrap">
                    <span className="text-adoptat">{p.for}</span>
                    {p.against > 0 && <> · <span className="text-respins">{p.against}</span></>}
                    {p.abstention > 0 && <> · <span className="text-abstention">{p.abstention}</span></>}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <Link href={`/voturi/${voteId}`} className="mt-2 inline-flex text-xs text-muted hover:text-foreground underline underline-offset-2">
            Voturi individuale
          </Link>
        </>
      )}
    </div>
  )
}
