'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { formatDate, choiceLabel, capFirst, isRejectionVote, compressOfficialTitle } from '@/lib/utils'
import { coverColor } from '@/lib/category-colors'
import type { VoteHistoryRow } from '@/lib/types'

/** Plain explainer title when the law has one, else the headline, the official
 *  title, the vote subject. The AI headlines lean clickbait, so they come later. */
export function lawLabel(row: VoteHistoryRow): string {
  const l = row.votes.laws
  return capFirst(l?.titlu || l?.pc_titlu || l?.headline || compressOfficialTitle(l?.title) || row.votes.description || '') || 'Vot procedural (fără lege identificată)'
}

const PAGE = 9  // owner rule: never more than 10 visible; 9 fills the 3-column grid

// the MP's choice as dark text on the white block (AA on white)
const CHOICE_INK: Record<string, string> = {
  for: '#1F7A51', against: '#C25539', abstention: '#8A5F1C', not_voted: '#4A505A', absent: '#4A505A',
}

/**
 * MP vote history with category filter + show-more. «Patru cifre» profile
 * (owner pick 2026-12-05): each vote is a tile in its law's category colour,
 * the MP's choice in a white block, deviations marked with an amber band.
 */
export function VoteHistory({ rows }: { rows: VoteHistoryRow[] }) {
  const [category, setCategory] = useState('')
  const [onlyDeviations, setOnlyDeviations] = useState(false)
  const [limit, setLimit] = useState(PAGE)

  const categories = useMemo(() => {
    const set = new Set<string>()
    for (const r of rows) if (r.votes.laws?.law_category) set.add(r.votes.laws.law_category)
    return [...set].sort()
  }, [rows])

  const filtered = useMemo(
    () =>
      rows.filter(r => {
        if (category && r.votes.laws?.law_category !== category) return false
        if (onlyDeviations && !r.party_line_deviation) return false
        return true
      }),
    [rows, category, onlyDeviations],
  )

  const shown = filtered.slice(0, limit)

  return (
    <div>
      <div className="flex items-end justify-between gap-3 mb-4 flex-wrap border-b-2 border-sidebar pb-[5px]">
        <h2 className="font-serif text-[22px] text-foreground">Activitate recentă</h2>
        {rows.length > 0 && (
          <div className="flex items-center gap-3 flex-wrap pb-1">
            {categories.length > 0 && (
              <select
                aria-label="Categorie"
                className="border border-foreground text-[13px] px-2.5 py-1.5 bg-white text-foreground"
                value={category}
                onChange={e => { setCategory(e.target.value); setLimit(PAGE) }}
              >
                <option value="">Toate categoriile</option>
                {categories.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            )}
            <button
              onClick={() => { setOnlyDeviations(v => !v); setLimit(PAGE) }}
              aria-pressed={onlyDeviations}
              className={`text-[13px] px-2.5 py-1.5 border border-foreground transition-colors ${onlyDeviations ? 'bg-foreground text-white' : 'text-foreground hover:bg-raised'}`}
            >
              Doar devieri
            </button>
          </div>
        )}
      </div>

      {!rows.length ? (
        <p className="text-sm text-muted">Nu există voturi înregistrate.</p>
      ) : !filtered.length ? (
        <p className="text-sm text-muted">Niciun vot pentru filtrul ales.</p>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-[2px]">
            {shown.map(row => {
              const cat = row.votes.laws?.law_category ?? null
              const rejection = isRejectionVote(row.votes.vote_type)
              const outcome = row.votes.outcome === 'adoptat' ? 'adoptată' : row.votes.outcome === 'respins' ? 'respinsă' : null
              return (
                <Link
                  key={row.id}
                  href={`/voturi/${row.vote_id}`}
                  className="flex flex-col min-h-[170px] sm:min-h-[190px] p-3 sm:p-4 text-white hover:opacity-90 transition-opacity"
                  style={{ backgroundColor: coverColor(cat) }}
                >
                  <span className="text-[13px] font-semibold tabular-nums">
                    {cat ?? 'Vot'}{row.votes.laws?.code ? ` · ${row.votes.laws.code}` : ''}
                  </span>
                  <span className="text-[13px] opacity-90">{formatDate(row.votes.vote_date)}{row.votes.vote_type && row.votes.vote_type !== 'vot final' ? ` · ${row.votes.vote_type}` : ''}</span>
                  <span className="font-serif text-[15px] sm:text-[18px] leading-[1.25] mt-auto pt-3 sm:pt-4 line-clamp-5" title={row.votes.laws?.title ?? undefined}>
                    {lawLabel(row)}
                  </span>
                  <span className="flex items-center gap-3 mt-3 flex-wrap">
                    <span className="bg-white px-2 py-1 text-[13px] font-bold" style={{ color: CHOICE_INK[row.vote_choice] ?? '#4A505A' }}>
                      {choiceLabel(row.vote_choice, rejection)}
                    </span>
                    {outcome && <span className="text-[13px]">legea {outcome}</span>}
                  </span>
                  {row.party_line_deviation && (
                    <span className="mt-3 -mx-3 -mb-3 sm:-mx-4 sm:-mb-4 px-3 sm:px-4 py-1.5 text-[13px] font-bold" style={{ backgroundColor: 'var(--color-abstention)', color: 'var(--ink)' }}>
                      deviere: a votat altfel decât partidul
                    </span>
                  )}
                </Link>
              )
            })}
          </div>

          {limit < filtered.length && (
            <button
              onClick={() => setLimit(l => l + PAGE * 3)}
              className="mt-4 text-sm text-foreground underline underline-offset-4 hover:opacity-70"
            >
              Arată mai multe ({filtered.length - limit} rămase)
            </button>
          )}
        </>
      )}
    </div>
  )
}
