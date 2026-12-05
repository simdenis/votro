// KEEP IN SYNC with scraper/instagram_poster.py hashtags(). Instagram allows 5
// hashtags a post: two fixed plus three on the law's topic (owner OK'd 5 tags,
// 2026-12-04).
const TOPIC_TAGS: Record<string, string[]> = {
  'Sănătate': ['#sanatate', '#pacienti', '#medici'],
  'Educație': ['#educatie', '#scoala', '#elevi'],
  'Justiție': ['#justitie', '#instanta', '#drepturi'],
  'Economie': ['#economie', '#taxe', '#bani'],
  'Social': ['#social', '#pensii', '#familie'],
  'Mediu': ['#mediu', '#natura', '#reciclare'],
  'Energie': ['#energie', '#carburanti', '#facturi'],
  'Agricultură': ['#agricultura', '#fermieri', '#alimente'],
  'Administrație': ['#administratie', '#primarii', '#romania'],
  'Infrastructură': ['#infrastructura', '#autostrazi', '#constructii'],
  'Transport': ['#transport', '#drumuri', '#soferi'],
  'Tehnologie': ['#tehnologie', '#digital', '#online'],
  'Apărare': ['#aparare', '#armata', '#securitate'],
  'Electoral': ['#alegeri', '#vot', '#democratie'],
}
const GENERAL_TAGS = ['#romania', '#politica', '#legi']

export function hashtags(category?: string | null): string {
  return ['#laButoane', '#parlament', ...(TOPIC_TAGS[category ?? ''] ?? GENERAL_TAGS)].join(' ')
}
