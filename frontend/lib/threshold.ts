import { needsDe } from '@/lib/utils'

const U = process.env.NEXT_PUBLIC_SUPABASE_URL!
const K = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
const SB = { apikey: K, Authorization: `Bearer ${K}` }

export interface Threshold { text: string; bar: { need: number; base: number; votesFor: number } }

/** The adoption bar for one chamber vote. Ordinary law: majority of those
 *  present; organic law: majority of all members (art. 76 of the Constitution).
 *  Needs laws.law_kind (migration 063, scraper/law_kind.py); unknown kind → null.
 *  Shared by the feed vote slide (og/lawcard) and the vote story (og/votestory). */
export async function voteThreshold(lawId: string, voteId: string, chamber: 'camera' | 'senate', seatsByParty: Record<string, number> | null): Promise<Threshold | null> {
  const [k, v] = await Promise.all([
    fetch(`${U}/rest/v1/laws?id=eq.${lawId}&select=law_kind`, { headers: SB }).then(r => r.ok ? r.json() : null).catch(() => null),
    fetch(`${U}/rest/v1/votes?id=eq.${voteId}&select=present_count,for_count`, { headers: SB }).then(r => r.ok ? r.json() : null).catch(() => null),
  ])
  const kind = k?.[0]?.law_kind as string | undefined
  const present = v?.[0]?.present_count as number | null | undefined
  const votesFor = (v?.[0]?.for_count as number | null | undefined) ?? 0
  const de = (n: number) => needsDe(n) ? 'de ' : ''
  if (kind === 'ordinara' && present) {
    const need = Math.floor(present / 2) + 1
    return { text: `Prag: ${need} ${de(need)}voturi din ${present} ${de(present)}prezenți · lege ordinară`, bar: { need, base: present, votesFor } }
  }
  if (kind === 'organica' && seatsByParty) {
    const seats = Object.values(seatsByParty).reduce((a, b) => a + b, 0)
    const need = Math.floor(seats / 2) + 1
    const who = chamber === 'senate' ? 'senatori' : 'deputați'
    return { text: `Prag: ${need} ${de(need)}voturi din ${seats} ${de(seats)}${who} · lege organică`, bar: { need, base: seats, votesFor } }
  }
  return null
}
