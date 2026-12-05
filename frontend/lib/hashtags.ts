// KEEP IN SYNC with scraper/instagram_poster.py hashtags(). Instagram allows 5
// hashtags a post: three popular plus two on the law's topic (owner OK'd 5 tags,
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
// Every post carries the three broad Romanian tags, then two on the topic.
const POPULAR_TAGS = ['#romania', '#politica', '#stiri']
const GENERAL_TAGS = ['#parlament', '#legi']

export function hashtags(category?: string | null): string {
  return [...POPULAR_TAGS, ...(TOPIC_TAGS[category ?? ''] ?? GENERAL_TAGS).slice(0, 2)].join(' ')
}
