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
  // every category has its own colour since 2026-12-05; #525252 is only for laws with no category
  'Administrație': '#0369A1',
  'Infrastructură': '#A16207',
  'Transport': '#1E3A8A',
  'Tehnologie': '#4338CA',
  'Apărare': '#3F6212',
  'Electoral': '#9F1239',
}

export function categoryColor(category: string | null | undefined): string | null {
  return category ? CATEGORY_COLORS[category] ?? null : null
}

// Full-bleed carousel covers (og/hookcard) use the same palette; a law with
// no category gets COVER_DEFAULT.
export const COVER_COLORS: Record<string, string> = CATEGORY_COLORS
export const COVER_DEFAULT = '#525252'

export function coverColor(category: string | null | undefined): string {
  return (category && COVER_COLORS[category]) || COVER_DEFAULT
}
