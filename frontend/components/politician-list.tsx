'use client'

import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'
import { needsDe, personSlug } from '@/lib/utils'
import type { PoliticianStats } from '@/lib/types'

interface Props {
  title: string
  basePath: string
  people: PoliticianStats[]
  /** ids of members who changed party in this mandate */
  switcherIds?: string[]
}

// «Pe partide» (owner pick, 2026-12-05): one column per party, a solid block in
// the party colour with its seat count, members below with what each number
// means written out («prezent la 97% din voturi»). Square, no chips.

const collator = new Intl.Collator('ro')

/** Ink or white on a solid colour, whichever reads better (AA). */
function fgOn(hex: string): string {
  const rgb = (hex.replace('#', '').match(/../g) ?? ['80', '80', '80']).map(h => parseInt(h, 16))
  const [r, g, b] = rgb.map(v => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4 })
  const L = 0.2126 * r + 0.7152 * g + 0.0722 * b
  return (L + 0.05) / 0.05 >= 1.05 / (L + 0.05) ? '#171A1F' : '#FFFFFF'
}

// presence bands, dark tones so the text holds 4.5:1 on white
const BAND = [
  { min: 90, color: 'var(--color-for-dark)', label: '90% sau mai mult' },
  { min: 75, color: 'var(--color-abstention-dark)', label: 'între 75% și 90%' },
  { min: 0, color: 'var(--color-against-dark)', label: 'sub 75%' },
]
const bandColor = (p: number) => (BAND.find(b => p >= b.min) ?? BAND[2]).color

// fairness guard: a rate off a handful of votes means nothing
const MIN_HELD = 5

type SortKey = 'name' | 'absence' | 'deviation'
const SORTS: [SortKey, string][] = [
  ['name', 'nume'],
  ['absence', 'cei mai absenți întâi'],
  ['deviation', 'cele mai multe devieri întâi'],
]

function cmp(sort: SortKey) {
  const name = (a: PoliticianStats, b: PoliticianStats) =>
    collator.compare(a.name ?? '', b.name ?? '') || collator.compare(a.first_name ?? '', b.first_name ?? '')
  if (sort === 'absence') {
    // Government members don't vote in plenary: their absence is structural, they go last
    return (a: PoliticianStats, b: PoliticianStats) =>
      (a.gov_role ? 1 : 0) - (b.gov_role ? 1 : 0) ||
      (a.presence_pct ?? 101) - (b.presence_pct ?? 101) || name(a, b)
  }
  if (sort === 'deviation') {
    return (a: PoliticianStats, b: PoliticianStats) => (b.deviation_pct ?? -1) - (a.deviation_pct ?? -1) || name(a, b)
  }
  return name
}

const SHOW = 10  // owner rule: never more than 10 visible

export function PoliticianList({ title, basePath, people, switcherIds }: Props) {
  const [sort, setSort] = useState<SortKey>('name')
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<Set<string>>(new Set())
  const noun = title.toLowerCase()
  const one = noun === 'senatori' ? 'senator' : 'deputat'

  // ?sort=absence|deviation from a shared link (the page itself is static)
  useEffect(() => {
    const s = new URLSearchParams(window.location.search).get('sort')
    if (s === 'absence' || s === 'deviation' || s === 'name') setSort(s)
  }, [])

  function pickSort(s: SortKey) {
    setSort(s)
    window.history.replaceState(null, '', s === 'name' ? basePath : `${basePath}?sort=${s}`)
  }

  const switchers = useMemo(() => new Set(switcherIds ?? []), [switcherIds])

  const groups = useMemo(() => {
    const needle = q.trim().toLocaleLowerCase('ro')
    const by = new Map<string, { abbr: string; color: string; seats: number; members: PoliticianStats[] }>()
    for (const p of people) {
      const abbr = p.party_abbr || 'IND'
      const g = by.get(abbr) ?? { abbr, color: p.party_color || '#6E7480', seats: 0, members: [] }
      g.seats++
      if (!needle || `${p.first_name} ${p.name}`.toLocaleLowerCase('ro').includes(needle)) g.members.push(p)
      by.set(abbr, g)
    }
    const order = cmp(sort)
    // biggest group first; independents and minorities after the parties
    const tail = (a: string) => (a === 'IND' || a === 'MIN' ? 1 : 0)
    return [...by.values()]
      .map(g => ({ ...g, members: g.members.sort(order) }))
      .filter(g => g.members.length > 0)
      .sort((a, b) => tail(a.abbr) - tail(b.abbr) || b.seats - a.seats)
  }, [people, q, sort])

  const presence = (s: PoliticianStats) => {
    if (s.gov_role) {
      return <span className="text-muted">în Guvern ({s.gov_role}): nu votează în plen, prezența nu se calculează</span>
    }
    if (s.presence_pct == null || (s.chamber_votes ?? 0) < MIN_HELD) {
      return <span className="text-muted">prea puține voturi pentru o prezență</span>
    }
    const p = Math.round(s.presence_pct)
    return (
      <span>
        <span className="font-semibold tabular-nums" style={{ color: bandColor(p) }}>prezent la {p}%</span>
        <span className="text-muted"> din voturi</span>
      </span>
    )
  }

  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-baseline justify-between gap-4">
          <h1 className="font-serif text-[30px] sm:text-[40px] leading-[1.05] text-foreground">{title}</h1>
          <span className="text-[13px] text-muted tabular-nums">{people.length}{needsDe(people.length) ? ' de' : ''} {noun} activi</span>
        </div>
        <p className="mt-3 text-[15px] leading-relaxed text-muted max-w-[72ch]">
          Prezența e partea din voturile din plen la care a votat fiecare {one}, de la validarea mandatului.
          Devierile sunt voturile în care a votat altfel decât majoritatea partidului său.
          Membrii Guvernului nu votează în plen cât timp sunt în funcție.
        </p>
      </div>

      <div className="flex flex-wrap items-end gap-x-8 gap-y-3 border-b-2 border-sidebar pb-4">
        <label className="flex flex-col gap-1 text-xs text-muted">
          Caută după nume
          <input
            value={q}
            onChange={e => setQ(e.target.value)}
            placeholder={`Numele ${one === 'senator' ? 'senatorului' : 'deputatului'}`}
            className="w-64 max-w-full border border-foreground bg-white px-3 py-2 text-[15px] text-foreground placeholder:text-faint"
          />
        </label>
        <div className="flex flex-col gap-1 text-xs text-muted">
          Ordinea în fiecare partid
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-[14px]">
            {SORTS.map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => pickSort(k)}
                aria-pressed={sort === k}
                className={`py-1.5 underline-offset-[6px] ${sort === k ? 'text-foreground font-semibold underline decoration-2' : 'text-muted hover:text-foreground'}`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted sm:ml-auto">
          <span>Prezență:</span>
          {BAND.map(b => (
            <span key={b.min} className="font-semibold" style={{ color: b.color }}>{b.label}</span>
          ))}
        </div>
      </div>

      {!people.length ? (
        <p className="text-[15px] text-muted">Nu există date.</p>
      ) : groups.length === 0 ? (
        <p className="text-[15px] text-muted">Niciun {one} cu numele ăsta.</p>
      ) : (
        <div className="grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 items-start">
          {groups.map(g => {
            const fg = fgOn(g.color)
            const all = open.has(g.abbr) || q.trim() !== ''
            const shown = all ? g.members : g.members.slice(0, SHOW)
            return (
              <section key={g.abbr} aria-label={g.abbr}>
                <div className="flex items-baseline justify-between px-4 py-3" style={{ backgroundColor: g.color, color: fg }}>
                  <span className="text-[20px] font-bold">{g.abbr}</span>
                  <span className="text-right">
                    <span className="block font-serif text-[34px] leading-none tabular-nums">{g.seats}</span>
                    <span className="block text-xs mt-1">{g.seats === 1 ? `${one}` : `${needsDe(g.seats) ? 'de ' : ''}${noun}`}</span>
                  </span>
                </div>
                <ul>
                  {shown.map(s => {
                    const dev = s.deviation_pct
                    const noLine = s.party_abbr === 'IND' || s.party_abbr === 'MIN'
                    return (
                      <li key={s.politician_id} className="border-b border-rim">
                        <Link href={`${basePath}/${personSlug(s.first_name, s.name)}`} className="block py-2.5 hover:bg-raised/60 transition-colors">
                          <span className="block text-[15px] font-medium text-foreground leading-snug">{s.first_name} {s.name}</span>
                          <span className="block text-[13px] leading-snug mt-0.5">{presence(s)}</span>
                          {!noLine && dev != null && dev >= 5 && (
                            <span className="block text-[13px] leading-snug text-deviere">
                              a votat altfel decât partidul la {Math.round(dev)}% din voturi
                            </span>
                          )}
                          {s.context_note && (
                            <span className="block text-[13px] leading-snug text-muted">{s.context_note}</span>
                          )}
                          {switchers.has(s.politician_id) && (
                            <span className="block text-[13px] leading-snug text-muted">a schimbat partidul în acest mandat</span>
                          )}
                        </Link>
                      </li>
                    )
                  })}
                </ul>
                {g.members.length > SHOW && !all && (
                  <button
                    type="button"
                    onClick={() => setOpen(o => new Set(o).add(g.abbr))}
                    className="mt-2 text-[14px] text-foreground underline underline-offset-4 hover:opacity-70"
                  >
                    Arată toți cei {g.members.length}
                  </button>
                )}
              </section>
            )
          })}
        </div>
      )}
    </div>
  )
}
