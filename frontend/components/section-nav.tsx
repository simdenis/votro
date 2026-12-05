'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

export interface SectionItem {
  href: string
  label: string
}

// Section groupings behind the 5 top-level tabs.
export const LEGI_SECTIONS: SectionItem[] = [
  { href: '/legi', label: 'Legi' },
  { href: '/voturi', label: 'Voturi' },
  { href: '/tacite', label: 'Legi tacite' },
  { href: '/initiative', label: 'Inițiative' },
  { href: '/cine-propune', label: 'Cine propune' },
  { href: '/cum-functioneaza', label: 'Cum funcționează' },
]

export const PARLAMENTARI_SECTIONS: SectionItem[] = [
  { href: '/senatori', label: 'Senatori' },
  { href: '/deputati', label: 'Deputați' },
  { href: '/schimbari-afiliere', label: 'Schimbări de afiliere' },
  { href: '/fosti', label: 'Foști parlamentari' },
  { href: '/parlamentarul-tau', label: 'Parlamentarul tău' },
]

export const DESPRE_SECTIONS: SectionItem[] = [
  { href: '/despre', label: 'Despre' },
  { href: '/date', label: 'Date deschise' },
  { href: '/contribuie', label: 'Contribuie' },
]

/** Sub-nav inside a top-level section: plain text links, the active one in ink and
 *  underlined (visual cleanup 2026-12-05: no pills). */
export function SectionNav({ items }: { items: SectionItem[] }) {
  const path = usePathname()
  return (
    <div className="flex gap-x-5 gap-y-1 flex-wrap mb-6 text-sm">
      {items.map(({ href, label }) => {
        const active = path === href || path.startsWith(`${href}/`)
        return (
          <Link
            key={href}
            href={href}
            className={`py-1 transition-colors ${
              active
                ? 'text-foreground font-semibold underline underline-offset-[6px] decoration-2'
                : 'text-muted hover:text-foreground'
            }`}
          >
            {label}
          </Link>
        )
      })}
    </div>
  )
}
