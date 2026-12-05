import Link from 'next/link'
import { coverColor } from '@/lib/category-colors'
import { textOn } from '@/lib/on-color'

/** /voturi «Coperte pe categorii» (owner pick, 2026-12-05): one plenary vote as a
 *  flat tile in its law's category colour with the plain title in white, and a
 *  solid band at the bottom in the result colour with the score. Square, no
 *  shadow. Procedural votes without a law get the neutral cover grey. */

export const RESULT_BG = { adoptat: '#2EA871', respins: '#EE7B5E', none: '#D9DCE1' } as const

export interface VoteTileData {
  id: string
  code: string | null
  chamber: 'senate' | 'deputies'
  title: string
  category: string | null
  outcome: 'adoptat' | 'respins' | null
  forCount: number
  againstCount: number
  rejection: boolean
}

export function VoteTile({ v }: { v: VoteTileData }) {
  const bg = coverColor(v.category)
  const fg = textOn(bg)
  const band = v.outcome ? RESULT_BG[v.outcome] : RESULT_BG.none
  const bandFg = textOn(band)
  const word = v.outcome === 'adoptat' ? 'Adoptată' : v.outcome === 'respins' ? 'Respinsă' : 'Fără rezultat'
  const chamber = v.chamber === 'deputies' ? 'Camera' : 'Senat'
  return (
    <Link
      href={`/voturi/${v.id}`}
      className="flex flex-col min-h-[170px] sm:min-h-[230px] hover:opacity-90 transition-opacity"
      style={{ backgroundColor: bg, color: fg }}
    >
      <span className="px-4 pt-4 text-[13px] font-semibold tabular-nums">
        {[v.category, v.code ?? 'Vot de plen', chamber].filter(Boolean).join(' · ')}
      </span>
      <span className="px-4 pt-5 mt-auto font-serif text-[19px] sm:text-[20px] leading-[1.22] line-clamp-5">{v.title}</span>
      <span
        className="mt-4 px-4 py-2.5 flex items-baseline justify-between gap-3"
        style={{ backgroundColor: band, color: bandFg }}
      >
        <span className="text-[14px] font-bold">{word}</span>
        <span className="text-[17px] font-bold tabular-nums whitespace-nowrap" title={v.rejection ? 'Vot pe raportul de respingere: primul număr = pentru respingerea proiectului' : undefined}>
          {v.rejection && <span className="text-[12px] font-semibold mr-1.5">vot pe respingere</span>}
          {v.forCount}–{v.againstCount}
        </span>
      </span>
    </Link>
  )
}
