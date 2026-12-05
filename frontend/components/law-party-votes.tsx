import Link from 'next/link'
import { ShowMore } from '@/components/show-more'
import { formatDate, inkOnWhite } from '@/lib/utils'
import type { PartyVoteBreakdown } from '@/lib/types'

/** «Cum au votat partidele» on the law page (owner, 2026-12-05): every party as
 *  one row, its members split into pentru / împotrivă / abțineri / absenți as a
 *  solid stacked bar (100% = the party's seats) with the numbers next to it.
 *  Absents are true absents: party seats minus the votes it cast, because
 *  senat.ro breakdowns list only the voters (same rule as lib/votecard
 *  fillTrueAbsents). Joint sittings (more votes than seats) keep the recorded counts. */

const FOR = '#1F7A51', AGAINST = '#B3452B', ABST = '#B27A24'
const SEG = { for: '#2EA871', against: '#EE7B5E', abst: '#E3A23C', notVoted: '#9AA0AA', absent: '#E4E6E9' }

export interface ChamberVotes {
  label: string
  voteId: string
  date: string | null
  rejection: boolean
  breakdown: PartyVoteBreakdown[]
  seatsByParty: Record<string, number> | null
}

type Row = { abbr: string; color: string; for: number; against: number; abst: number; notVoted: number; absent: number }

function rows(c: ChamberVotes): Row[] {
  const by = new Map<string, Row>()
  for (const r of c.breakdown) {
    // senat.ro «P» (no group) and «NEAFILIAT» read as independents, like the rest of the site
    const abbr = r.party_abbr === 'P' || r.party_abbr === 'NEAFILIAT' ? 'IND' : r.party_abbr
    const p = by.get(abbr) ?? { abbr, color: r.party_color || '#6E7480', for: 0, against: 0, abst: 0, notVoted: 0, absent: 0 }
    if (r.vote_choice === 'for') p.for += r.count
    else if (r.vote_choice === 'against') p.against += r.count
    else if (r.vote_choice === 'abstention') p.abst += r.count
    else if (r.vote_choice === 'not_voted') p.notVoted += r.count
    else if (r.vote_choice === 'absent') p.absent += r.count
    by.set(abbr, p)
  }
  const out = [...by.values()]
  const seats = c.seatsByParty
  if (seats) {
    const total = Object.values(seats).reduce((a, b) => a + b, 0)
    const cast = out.reduce((s, p) => s + p.for + p.against + p.abst + p.notVoted, 0)
    if (cast <= total) {
      for (const p of out) {
        const n = seats[p.abbr]
        if (n) p.absent = Math.max(p.absent, n - (p.for + p.against + p.abst + p.notVoted))
      }
    }
  }
  const size = (p: Row) => p.for + p.against + p.abst + p.notVoted + p.absent
  return out.filter(p => size(p) > 0).sort((a, b) => size(b) - size(a))
}

function Num({ n, word, color }: { n: number; word: string; color: string }) {
  if (!n) return null
  return <span className="whitespace-nowrap"><span className="font-bold" style={{ color }}>{n}</span> <span className="text-muted">{word}</span></span>
}

function Chamber({ c }: { c: ChamberVotes }) {
  const list = rows(c)
  if (!list.length) return null
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 flex-wrap border-b border-foreground pb-1.5">
        <h3 className="font-serif text-[20px] text-foreground">{c.label}</h3>
        <span className="text-xs text-muted">
          {c.date ? formatDate(c.date) : null}
          {c.rejection ? ' · vot pe raportul de respingere' : ''}
        </span>
      </div>
      <ShowMore as="ul">
        {list.map(p => {
          const size = p.for + p.against + p.abst + p.notVoted + p.absent
          const seg = (n: number, bg: string) => n > 0 ? <span style={{ width: `${(100 * n) / size}%`, backgroundColor: bg }} /> : null
          return (
            <li key={p.abbr} className="py-2.5 border-b border-rim grid grid-cols-[64px_1fr] sm:grid-cols-[72px_minmax(0,1fr)_330px] items-center gap-x-3 gap-y-1.5">
              <span className="font-bold text-[14px]" style={{ color: inkOnWhite(p.color) }}>{p.abbr}</span>
              <span className="flex h-[18px] w-full" aria-hidden>
                {seg(p.for, SEG.for)}
                {seg(p.against, SEG.against)}
                {seg(p.abst, SEG.abst)}
                {seg(p.notVoted, SEG.notVoted)}
                {seg(p.absent, SEG.absent)}
              </span>
              <span className="col-start-2 sm:col-start-auto flex flex-wrap gap-x-3 gap-y-0.5 text-[13px] tabular-nums sm:justify-end">
                <Num n={p.for} word={c.rejection ? 'pentru respingere' : 'pentru'} color={FOR} />
                <Num n={p.against} word="împotrivă" color={AGAINST} />
                <Num n={p.abst} word={p.abst === 1 ? 'abținere' : 'abțineri'} color={ABST} />
                <Num n={p.notVoted} word="n-au votat" color="#4A505A" />
                <Num n={p.absent} word={p.absent === 1 ? 'absent' : 'absenți'} color="#4A505A" />
              </span>
            </li>
          )
        })}
      </ShowMore>
      <Link href={`/voturi/${c.voteId}`} className="mt-2 inline-flex text-xs text-muted hover:text-foreground underline underline-offset-2">
        Cine cum a votat, pe nume
      </Link>
    </div>
  )
}

export function LawPartyVotes({ chambers }: { chambers: ChamberVotes[] }) {
  const shown = chambers.filter(c => c.breakdown.length > 0)
  if (!shown.length) return null
  return (
    <section aria-labelledby="partide-vot" className="border-t-2 border-foreground pt-4">
      <div className="flex items-baseline justify-between gap-3 flex-wrap">
        <h2 id="partide-vot" className="font-serif text-[24px] text-foreground">Cum au votat partidele</h2>
        <span className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
          {([['pentru', SEG.for], ['împotrivă', SEG.against], ['abțineri', SEG.abst], ['absenți', SEG.absent]] as const).map(([w, c]) => (
            <span key={w} className="inline-flex items-center gap-1.5"><span className="inline-block w-3 h-3" style={{ backgroundColor: c }} />{w}</span>
          ))}
        </span>
      </div>
      <p className="mt-1 text-[13px] text-muted">Fiecare bară e un partid: toți membrii lui din cameră, împărțiți după cum au votat.</p>
      <div className="mt-5 grid gap-10">
        {shown.map(c => <Chamber key={c.voteId} c={c} />)}
      </div>
    </section>
  )
}
