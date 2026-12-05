import { getDB } from '@/lib/supabase'

/** A precomputed copy of a heavy view, written daily by scraper/absence_top.py
 *  with the service key (scrape_meta.<key>). The views time out from the Worker
 *  often enough that a deploy cached empty pages (/deputati, /partide, 2026-12-05). */
export async function getSnapshot<T>(key: string): Promise<T[] | null> {
  try {
    const { data } = await getDB().from('scrape_meta').select('value').eq('key', key).maybeSingle()
    const rows = data?.value ? (JSON.parse(data.value as string) as T[]) : null
    return rows && rows.length ? rows : null
  } catch {
    return null
  }
}

/** Empty data must never be cached as a page: throw so ISR keeps the last good
 *  render. At build time there is no last good page, so render empty there. */
export function failIfEmpty(what: string, n: number): void {
  if (n === 0 && process.env.NEXT_PHASE !== 'phase-production-build') throw new Error(`${what}: no rows`)
}
