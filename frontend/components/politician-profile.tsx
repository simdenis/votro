import { pct, countNoun, hasPartyLine, loyaltyParts, personSlug, jsonLd, inkOnWhite } from '@/lib/utils'
import { ShareButtons } from '@/components/share-buttons'
import { PartyHistory } from '@/components/party-history'
import { ReportMistake } from '@/components/report-mistake'
import { FollowButton } from '@/components/follow-button'
import { VoteHistory } from '@/components/vote-history'
import { DeviationList } from '@/components/deviation-list'
import { trueAbsent, type PoliticianStats, type VoteHistoryRow, type PartyHistoryEntry } from '@/lib/types'

interface Props {
  stats: PoliticianStats
  history: VoteHistoryRow[]
  /** Fetched directly — deviations can be older than the history window. */
  deviationRows?: VoteHistoryRow[]
  /** Party membership periods — the card renders only for actual switchers. */
  partyHistory?: PartyHistoryEntry[]
  basePath: string
  chamberLabel: string
  siteUrl: string
}

export function PoliticianProfile({ stats, history, deviationRows, partyHistory, basePath, chamberLabel, siteUrl }: Props) {
  const total      = stats.total_votes
  const expressed  = stats.votes_for + stats.votes_against + stats.votes_abstention
  // IND/MIN have no party line — loyalty/deviation framing would be meaningless
  const noLine     = !hasPartyLine(stats.party_abbr)
  const parts      = loyaltyParts(stats)
  const loyalty    = noLine ? null : parts.loyaltyPct
  const isHighDev  = stats.deviation_pct != null && stats.deviation_pct > 10

  // Denominator = ALL plenary votes since mandate start, not just recorded
  // rows — the sources rarely list absentees, so recorded 'absent' rows
  // undercount massively (Anisie: 9 recorded vs ~200 real). Falls back to
  // recorded rows if the view predates migration 023.
  const denom      = stats.chamber_votes || total
  const absentReal = trueAbsent(stats) ?? stats.votes_absent
  const notVoted   = stats.votes_not_voted ?? 0
  const deviations = deviationRows ?? history.filter(r => r.party_line_deviation)

  const personLd = {
    '@context': 'https://schema.org',
    '@type': 'Person',
    name: `${stats.first_name} ${stats.name}`,
    url: `${siteUrl}${basePath}/${personSlug(stats.first_name, stats.name)}`,
    jobTitle: chamberLabel === 'Senat' ? 'Senator' : 'Deputat',
    memberOf: { '@type': 'Organization', name: stats.party_name ?? stats.party_abbr },
    worksFor: { '@type': 'Organization', name: 'Parlamentul României' },
  }

  // «Patru cifre» (owner pick 2026-12-05): four solid tiles, each number says
  // what it counts and out of what
  const pctOf = (n: number) => (denom > 0 ? Math.round((n / denom) * 100) : 0)
  const tiles = [
    { label: 'pentru', value: stats.votes_for, bg: '#2EA871' },
    { label: 'împotrivă', value: stats.votes_against, bg: '#EE7B5E' },
    { label: stats.votes_abstention === 1 ? 'abținere' : 'abțineri', value: stats.votes_abstention, bg: '#E3A23C' },
    { label: 'absent', value: absentReal, bg: '#D9DCE1' },
  ]
  const url = `${siteUrl}${basePath}/${personSlug(stats.first_name, stats.name)}`
  const tooFew = (stats.chamber_votes ?? 0) < 5

  return (
    <div className="space-y-8">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(personLd) }} />

      {/* ── Header ─────────────────────────────────── */}
      <div className="pt-2">
        <div className="flex items-baseline gap-x-3 gap-y-1 flex-wrap text-[14px]">
          {stats.party_abbr && (
            <span className="font-bold" style={{ color: inkOnWhite(stats.party_color ?? '#6E7480') }} title="Partidul din care face parte acum. Voturile sunt atribuite afilierii curente.">
              {stats.party_abbr}
            </span>
          )}
          <span className="text-muted">
            {chamberLabel}
            {stats.county && (stats.county === 'Diaspora' ? ' · Românii din străinătate' : ` · ${stats.county}`)}
          </span>
          {/* Two different facts share party_abbr: the electoral category a member
              was elected on, and the parliamentary group they sit in. A minorities
              deputy who left the group keeps a reserved-seat mandate. */}
          {stats.county === 'Minorități' && stats.party_abbr !== 'MIN' && (
            <span className="text-muted" title="Ales pe un mandat rezervat organizațiilor minorităților naționale, dar nu face parte din grupul parlamentar al minorităților.">
              mandat al minorităților
            </span>
          )}
        </div>
        <h1 className="font-serif text-[32px] sm:text-[44px] leading-[1.08] text-foreground mt-2">
          {stats.first_name} {stats.name}
        </h1>
        <p className="mt-2 text-[15px] text-muted">
          {stats.gov_role
            ? `Membru al Guvernului (${stats.gov_role}): cât timp e în funcție nu votează în plen, deci absențele lui sunt din motive de funcție.`
            : <>A votat la {expressed + notVoted} din {denom} {countNoun(denom, 'vot de plen', 'voturi de plen')} ținute de la validarea mandatului{stats.presence_pct != null && !tooFew ? <>, adică o prezență de <span className="font-semibold text-foreground">{Math.round(stats.presence_pct)}%</span></> : null}.</>}
        </p>
      </div>

      {/* ── Context note: a documented absence (medical leave, delegation) ── */}
      {stats.context_note && (
        <p className="text-[15px] text-foreground leading-relaxed border-l-4 border-abstention pl-4">
          <span className="font-semibold">Context pentru absențe:</span> {stats.context_note}
          {stats.context_note_url && (
            <>
              {' '}
              <a href={stats.context_note_url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:opacity-70">sursă</a>
            </>
          )}
        </p>
      )}

      {/* ── Buttons ─────────────────────────────────── */}
      <div className="flex items-center gap-3 flex-wrap">
        <FollowButton targetType="politician" targetId={stats.politician_id} what="acest parlamentar" />
        <ShareButtons
          compact
          url={url}
          card={{ src: `/api/og/senatorcard?id=${stats.politician_id}`, filename: `labutoane-${stats.first_name}-${stats.name}.png`.replace(/\s+/g, '-') }}
          tweet={noLine || loyalty == null
            ? `Cum votează ${stats.first_name} ${stats.name} în Parlament: ${url}`
            : `${stats.first_name} ${stats.name} (${stats.party_abbr}): votează cu partidul la ${loyalty}% din voturile exprimate${stats.presence_pct != null ? `, prezent la ${Math.round(stats.presence_pct)}% din voturi` : ''}. ${url}`}
        />
        <ReportMistake context={{ parlamentar: `${stats.first_name} ${stats.name}`, pagina: personLd.url }} variant="button" />
        <a
          href={`mailto:siminiucdenis@gmail.com?subject=${encodeURIComponent(`Contestație date: ${stats.first_name} ${stats.name}`)}&body=${encodeURIComponent(`Pagină: ${url}\n\nCe date consider greșite (ex. absență justificată prin concediu medical sau delegație) și sursa:\n`)}`}
          className="text-[13px] text-muted underline underline-offset-4 hover:text-foreground"
          title="Semnalează o eroare sau o absență justificată. Verificăm și, dacă e cazul, adăugăm o notă de context."
        >
          Datele sunt greșite? Contestă
        </a>
      </div>

      {/* ── Four tiles ─────────────────────────────────── */}
      <section aria-label="Cum a votat">
        <h2 className="font-serif text-[22px] text-foreground border-b-2 border-sidebar pb-[5px] mb-3">
          Cum a votat, din {denom} {countNoun(denom, 'vot de plen', 'voturi de plen')}
        </h2>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-[2px]">
          {tiles.map(t => (
            <div key={t.label} className="p-4 sm:p-5" style={{ backgroundColor: t.bg, color: 'var(--ink)' }}>
              <div className="font-serif text-[44px] sm:text-[56px] leading-none tabular-nums">{t.value}</div>
              <div className="text-[16px] font-bold mt-2">{t.label}</div>
              <div className="text-[13px] mt-0.5">{pctOf(t.value)}% din voturi</div>
            </div>
          ))}
        </div>
        {(notVoted > 0 || stats.gov_role) && (
          <p className="mt-2 text-[13px] text-muted">
            {notVoted > 0 && <>În plus, la {notVoted} {countNoun(notVoted, 'vot', 'voturi')} a fost prezent în sală fără să voteze. </>}
            {stats.gov_role && <>Absențele unui membru al Guvernului vin din funcție, nu dintr-o alegere.</>}
          </p>
        )}
      </section>

      {/* ── Activity tiles + deviations ─────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px] gap-x-10 gap-y-10 items-start">
        <VoteHistory rows={history} />

        <aside className="space-y-10">
          <section>
            <h2 className="font-serif text-[22px] text-foreground border-b-2 border-sidebar pb-[5px]">Devieri de la partid</h2>
            {noLine ? (
              <p className="text-[14px] text-muted mt-3">
                {stats.party_abbr === 'MIN' ? 'Grupul minorităților naționale nu are' : 'Un parlamentar neafiliat nu are'} o
                linie de partid de la care să devieze, deci nu calculăm devieri.
              </p>
            ) : (<>
              <div className="flex items-baseline gap-3 mt-3">
                <span className={`font-serif text-[48px] leading-none tabular-nums ${isHighDev ? 'text-deviere' : 'text-foreground'}`}>{stats.deviations}</span>
                <span className="text-[15px] text-foreground">{countNoun(stats.deviations, 'deviere', 'devieri')}</span>
              </div>
              <p className="text-[14px] text-muted mt-2 leading-relaxed">
                Voturi în care a votat altfel decât majoritatea {stats.party_abbr}: {pct(stats.deviation_pct)} din voturile exprimate.
                {loyalty != null && <> Votează cu partidul la {loyalty}% din ele ({parts.withParty} din {parts.expressed}).</>}
              </p>
              <div className="mt-3">
                {deviations.length === 0 ? (
                  <p className="text-[14px] text-muted">Nicio deviere înregistrată.</p>
                ) : (
                  <DeviationList rows={deviations} total={stats.deviations} />
                )}
              </div>
            </>)}
          </section>

          {/* party switches (renders only for genuine switchers) */}
          {partyHistory && <PartyHistory history={partyHistory} currentParty={stats.party_abbr} />}
        </aside>
      </div>
    </div>
  )
}
