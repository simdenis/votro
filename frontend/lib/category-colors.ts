import { textOn } from './on-color'

// One hue per law category, on the site and the cards (labels, accents).
// Functional colour: the hue MEANS the topic.
export const CATEGORY_COLORS: Record<string, string> = {
  // owner's palette, 2026-12-04 — same as the carousel covers (COVER_COLORS)
  'Sănătate': '#0E7C7B',
  'Educație': '#C2410C',
  'Justiție': '#000000',
  'Economie': '#173FAB',
  'Social': '#BC387F',
  'Mediu': '#15803D',
  'Energie': '#9521B5',
  'Agricultură': '#5F3A17',
  // owner's picks from the colour picker, 2026-12-05 (Transport and Tehnologie merged into Infrastructură)
  'Administrație': '#334155',
  'Infrastructură': '#8B0909',
  'Apărare': '#A16207',
  // eggshell, owner's try 2026-12-05: the one light cover, so its text is ink (see coverStyle)
  'Electoral': '#F0EAD6',
}

// Category colour used as TEXT or an accent line on white. A light cover
// (eggshell) would vanish there, so those get a dark stand-in.
const ON_WHITE: Record<string, string> = { 'Electoral': '#6B5D3A' }

export function categoryColor(category: string | null | undefined): string | null {
  return category ? ON_WHITE[category] ?? CATEGORY_COLORS[category] ?? null : null
}

// Full-bleed carousel covers (og/hookcard) use the same palette; a law with
// no category gets COVER_DEFAULT.
export const COVER_COLORS: Record<string, string> = CATEGORY_COLORS
export const COVER_DEFAULT = '#525252'

export function coverColor(category: string | null | undefined): string {
  return (category && COVER_COLORS[category]) || COVER_DEFAULT
}

/** Text colour on a category cover: white, or ink on a light one (eggshell). */
export function coverInk(category: string | null | undefined): string {
  return textOn(coverColor(category))
}

/** Inline style for a full-bleed category tile on the site: background, text,
 *  a --rule colour for divider lines, and a hairline outline on a light cover
 *  so it doesn't melt into the white page. */
export function coverStyle(category: string | null | undefined): Record<string, string> {
  const bg = coverColor(category)
  const fg = textOn(bg)
  const light = fg !== '#FFFFFF'
  return {
    backgroundColor: bg,
    color: fg,
    '--rule': light ? 'rgba(23,26,31,.3)' : 'rgba(255,255,255,.4)',
    ...(light ? { outline: '1px solid #D6CDB2', outlineOffset: '-1px' } : {}),
  }
}
