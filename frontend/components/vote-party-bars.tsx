import { textOn } from '@/lib/on-color'
import { ShowMore } from '@/components/show-more'
import { HoverNames, type HoverPerson } from '@/components/hover-names'
import type { PartyVoteBreakdown } from '@/lib/types'

/** /voturi/[id] «Coperte pe categorii» (owner pick, 2026-12-05): each party as one
 *  solid bar. A party-colour label block, then green / coral / amber segments
 *  with the numbers inside, then the absents as plain text on the track.
 *  100% = everyone the party has in the chamber (absents included), so the bar
 *  lengths compare. The rows come in already rebuilt from the full roster (the
 *  page adds true absents per party, same rule as lib/votecard fillTrueAbsents). */

const SEG = { for: '#2EA871', against: '#EE7B5E', abstention: '#E3A23C', not_voted: '#9AA0AA' } as const

type Row = { abbr: string; color: string; for: number; against: number; abstention: number; not_voted: number; absent: number }

function aggregate(rows: PartyVoteBreakdown[]): Row[] {
  const by = new Map<string, Row>()
  for (const r of rows) {
    const abbr = r.party_abbr === 'P' || r.party_abbr === 'NEAFILIAT' ? 'IND' : r.party_abbr
    const p = by.get(abbr) ?? { abbr, color: r.party_color || '#6E7480', for: 0, against: 0, abstention: 0, not_voted: 0, absent: 0 }
    const k = r.vote_choice as keyof Omit<Row, 'abbr' | 'color'>
    if (k in p) p[k] += r.count
    by.set(abbr, p)
  }
  const size = (p: Row) => p.for + p.against + p.abstention + p.not_voted + p.absent
  return [...by.values()].filter(p => size(p) > 0).sort((a, b) => size(b) - size(a))
}

/** The word after a number only where the segment has room: wide segments
 *  everywhere, medium ones from the sm breakpoint up, narrow ones never. */
function label(share: number, word: string) {
  if (share > 0.32) return <span> {word}</span>
  if (share > 0.14) return <span className="hidden sm:inline"> {word}</span>
  return null
}

export function VotePartyBars({
  rows, voters, rejection,
}: {
  rows: PartyVoteBreakdown[]
  /** party → vote_choice → people, for the hover lists behind each number */
  voters: Record<string, Record<string, HoverPerson[]>>
  rejection: boolean
}) {
  const parties = aggregate(rows)
  if (!parties.length) return null
  const words = {
    for: rejection ? 'pentru respingere' : 'pentru',
    against: rejection ? 'împotriva respingerii' : 'împotrivă',
    abstention: 'abț.',
    not_voted: 'n-au votat',
  }
  return (
    <ShowMore className="space-y-[3px]">
      {parties.map(p => {
        const total = p.for + p.against + p.abstention + p.not_voted + p.absent
        const seg = (k: 'for' | 'against' | 'abstention' | 'not_voted') => {
          const n = p[k]
          if (!n) return null
          const bg = SEG[k]
          const people = voters[p.abbr]?.[k] ?? []
          return (
            <span
              key={k}
              className="flex items-center pl-2 text-[14px] font-bold whitespace-nowrap"
              style={{ width: `${(100 * n) / total}%`, backgroundColor: bg, color: textOn(bg) }}
              title={`${p.abbr}: ${n} ${words[k]}`}
            >
              <HoverNames people={people} title={`${p.abbr}, ${words[k]}`}>
                <span>{n}{label(n / total, words[k])}</span>
              </HoverNames>
            </span>
          )
        }
        return (
          <div key={p.abbr} className="flex items-stretch min-h-[40px]">
            <div
              className="w-[84px] sm:w-[110px] flex-shrink-0 flex items-center px-3 text-[14px] font-bold"
              style={{ backgroundColor: p.color, color: textOn(p.color) }}
            >
              {p.abbr}
            </div>
            <div className="flex-1 flex min-w-0 bg-[#F1F2F4]">
              {seg('for')}
              {seg('against')}
              {seg('abstention')}
              {seg('not_voted')}
              {p.absent > 0 && (
                <span
                  className="flex items-center pl-2 text-[13px] text-muted whitespace-nowrap"
                  style={{ width: `${(100 * p.absent) / total}%` }}
                  title={`${p.abbr}: ${p.absent} absenți`}
                >
                  <HoverNames people={voters[p.abbr]?.absent ?? []} title={`${p.abbr}, absenți`}>
                    <span>{p.absent}{label(p.absent / total, 'absenți')}</span>
                  </HoverNames>
                </span>
              )}
            </div>
          </div>
        )
      })}
    </ShowMore>
  )
}
