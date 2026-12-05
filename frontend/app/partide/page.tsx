import Link from 'next/link'
import { ShowMore } from '@/components/show-more'
import type { Metadata } from 'next'
import { pageMeta } from '@/lib/og-preview'
import { getSnapshot, failIfEmpty } from '@/lib/snapshot'
import { getDB } from '@/lib/supabase'
import { dec1, hasPartyLine } from '@/lib/utils'
import { textOn } from '@/lib/on-color'
import type { PartyCohesion, PartyAbsence } from '@/lib/types'

export const revalidate = 3600
export const metadata: Metadata = { title: 'Partide', description: 'Câte locuri are fiecare partid în Parlamentul României, cât de unit votează și cât lipsesc parlamentarii lui.', ...pageMeta('partide', 'Partide | LaButoane', 'Câte locuri are fiecare partid în Parlamentul României, cât de unit votează și cât lipsesc parlamentarii lui.') }

// Option A (owner pick 2026-12-05): each party is a solid tile in its own
// colour, text in ink or white by contrast. Every number says what it is.
export default async function PartiesPage() {
  const db = getDB()
  const [snapC, snapA] = await Promise.all([getSnapshot<PartyCohesion>('snap_party_cohesion'), getSnapshot<PartyAbsence>('snap_party_absence')])
  const [r0, r1, r2] = await Promise.all([
    snapC ? Promise.resolve({ data: snapC.filter(p => (p.votes_participated ?? 0) > 0) }) :
    db.from('party_cohesion')
      .select('*')
      .gt('votes_participated', 0)
      .order('votes_participated', { ascending: false }),
    snapA ? Promise.resolve({ data: snapA }) : db.from('party_absence').select('*'),
    db.from('politicians').select('party_id, chamber').eq('active', true).limit(1000),
  ])
  const data = r0.data as PartyCohesion[] | null
  failIfEmpty('party_cohesion', data?.length ?? 0)
  failIfEmpty('politicians', r2.data?.length ?? 0)
  // IND/MIN are catch-all labels, not parties: «votează unit» means nothing there
  const parties = data?.filter(p => hasPartyLine(p.abbreviation))
  const absenceByParty: Record<string, number | null> = {}
  for (const a of (r1.data ?? []) as PartyAbsence[]) absenceByParty[a.party_id] = a.absence_pct
  const seats: Record<string, { s: number; d: number }> = {}
  for (const row of (r2.data ?? []) as { party_id: string; chamber: string }[]) {
    const x = (seats[row.party_id] ??= { s: 0, d: 0 })
    if (row.chamber === 'senate') x.s++
    else x.d++
  }

  // biggest party first; a party with no sitting members (PACE after its
  // senators went independent) has history but nothing to show here
  const shown = (parties ?? [])
    .filter(p => seats[p.party_id])
    .sort((a, b) => (seats[b.party_id].s + seats[b.party_id].d) - (seats[a.party_id].s + seats[a.party_id].d))

  return (
    <div>
      <h1 className="font-serif text-[30px] sm:text-[40px] font-normal leading-[1.05] text-foreground">Partide</h1>
      <p className="text-[15px] text-muted mt-2 max-w-[70ch]">
        Câte locuri are fiecare partid și cât de unit votează. «Votează unit» e partea din voturi în care
        parlamentarii partidului au votat la fel ca majoritatea lui. Toate cifrele sunt pe afilierea de azi.
      </p>
      {!shown.length ? (
        <p className="text-sm text-muted mt-6">Nu există date.</p>
      ) : (
        <ShowMore className="mt-8 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-[2px]">
          {shown.map(p => {
            const bg = p.color || '#6E7480'
            const st = seats[p.party_id]
            const abs = absenceByParty[p.party_id]
            return (
              <Link
                key={p.party_id}
                href={`/partide/${p.abbreviation}`}
                className="flex flex-col p-4 min-h-[260px] hover:opacity-90 transition-opacity"
                style={{ backgroundColor: bg, color: textOn(bg) }}
              >
                <span className="text-[22px] font-bold leading-none">{p.abbreviation}</span>
                <span className="text-[13px] mt-1.5 leading-snug line-clamp-2 min-h-[34px]">{p.name}</span>
                <span className="font-serif text-[48px] leading-none tabular-nums mt-auto pt-5">{st.s + st.d}</span>
                <span className="text-[13px] mt-1 leading-snug">
                  parlamentari: {st.s} {st.s === 1 ? 'senator' : 'senatori'}, {st.d} {st.d === 1 ? 'deputat' : 'deputați'}
                </span>
                <span className="text-[15px] font-bold mt-3 tabular-nums">
                  {p.cohesion_pct != null ? `${dec1(p.cohesion_pct)}%` : '–'} votează unit
                </span>
                {abs != null && <span className="text-[13px] mt-0.5 tabular-nums">{dec1(abs)}% absență medie</span>}
              </Link>
            )
          })}
        </ShowMore>
      )}
    </div>
  )
}
