'use client'

import { useState } from 'react'
import Link from 'next/link'
import { formatDateShort, choiceLabel, countNoun, isRejectionVote } from '@/lib/utils'
import type { VoteHistoryRow } from '@/lib/types'
import { lawLabel } from '@/components/vote-history'

const INITIAL = 8  // ≤10 visible (owner rule)

const CHOICE_INK: Record<string, string> = {
  for: '#1F7A51', against: '#C25539', abstention: '#8A5F1C', not_voted: '#4A505A', absent: '#4A505A',
}

/** Deviations from the party line, with show-more. The card used to render a
 *  fixed slice with no hint that more existed ("4 of 15"). */
export function DeviationList({ rows, total }: { rows: VoteHistoryRow[]; total: number }) {
  const [expanded, setExpanded] = useState(false)
  const shown = expanded ? rows : rows.slice(0, INITIAL)

  return (
    <>
      <ul>
        {shown.map(row => (
          <li key={row.id} className="border-b border-rim">
            <Link href={`/voturi/${row.vote_id}`} className="block py-2.5 hover:bg-raised/60 transition-colors">
              <span className="flex items-baseline gap-2 text-[13px] text-muted tabular-nums">
                <span>{row.votes.laws?.code ?? 'vot'}</span>
                <span>{formatDateShort(row.votes.vote_date)}</span>
                {row.votes.vote_type && row.votes.vote_type !== 'vot final' && <span>{row.votes.vote_type}</span>}
                <span className="ml-auto font-bold" style={{ color: CHOICE_INK[row.vote_choice] ?? '#4A505A' }}>
                  {choiceLabel(row.vote_choice, isRejectionVote(row.votes.vote_type))}
                </span>
              </span>
              <span className="block text-[14px] text-foreground leading-snug mt-0.5" title={row.votes.laws?.title ?? undefined}>
                {lawLabel(row)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {rows.length > INITIAL && (
        <button
          onClick={() => setExpanded(v => !v)}
          className="mt-3 text-[13px] text-foreground underline underline-offset-4 hover:opacity-70"
        >
          {expanded ? 'Arată mai puțin' : `Toate cele ${rows.length} ${countNoun(rows.length, 'deviere', 'devieri')}`}
        </button>
      )}
      {total > rows.length && (
        <p className="mt-2 text-xs text-muted">Se afișează cele mai recente {rows.length} din {total}.</p>
      )}
    </>
  )
}
