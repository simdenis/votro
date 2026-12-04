import { ImageResponse } from 'next/og'
import { ShameCard, type ShameCardData, type ShameEntry } from '@/components/cards/shame-card'
import { getCardFonts } from '@/lib/og-fonts'
import { withEdgeCache } from '@/lib/og-edge-cache'

// 1080×1350 (4:5) Instagram shame-corner card — top absentees.
//   /api/og/shamecard                          → all-time (cumulative) ranking, from the stats views
//   /api/og/shamecard?d=<b64url>&label=…&exp=…&sig=…  → interval ranking, precomputed by the poster
//
// Interval mode renders ONLY passed data (no DB work → stays under the CPU cap),
// but the payload is HMAC-signed with CARD_SIGN_SECRET so this public route can't
// be used to mint arbitrary "X% absent" cards under the brand. No secret set →
// interval mode is disabled and it falls back to the all-time card.

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!
const SUPABASE_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
const SB = { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` }


// The MAC covers everything the card prints from the URL: the payload, the
// label (drawn twice on the card) and the expiry. v2 = "v2|d|label|exp"; the
// old d-only signature let anyone holding one real URL append any &label=.
// Must match instagram_poster._sign_card.
async function verifySig(d: string, sig: string | null, secret: string | undefined): Promise<boolean> {
  if (!secret || !sig) return false
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(d))
  const hex = Array.from(new Uint8Array(mac)).map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 32)
  // length-equal compare (sig is 32 hex chars); avoid early-exit timing leak
  if (sig.length !== hex.length) return false
  let diff = 0
  for (let i = 0; i < hex.length; i++) diff |= hex.charCodeAt(i) ^ sig.charCodeAt(i)
  return diff === 0
}

// All-time ranking from scrape_meta.absence_top (scraper/absence_top.py, daily):
// sorting the stats views live times out under the anon key (the 500s on this
// card). That row already applies the guards: active, no gov_role, no context_note.
async function fetchWorst(): Promise<ShameEntry[]> {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/scrape_meta?select=value&key=eq.absence_top`,
    { headers: SB, cache: 'no-store' })
  const rows = await r.json()
  if (!r.ok || !Array.isArray(rows) || !rows[0]) throw new Error('absence_top unavailable')
  const v = JSON.parse(rows[0].value) as Record<'senators' | 'deputies', any[]>
  const pick = (list: any[], chamber: ShameEntry['chamber']): ShameEntry[] => list.slice(0, 5).map(s => ({
    name: `${s.first_name} ${s.name}`,
    partyAbbr: s.party_abbr,
    partyColor: s.party_color || '#9e9e9e',
    chamber,
    absencePct: Math.round(100 - (s.presence_pct ?? 100)),
  }))
  return [...pick(v.senators, 'SENAT'), ...pick(v.deputies, 'CAMERĂ')]
}

export async function GET(req: Request) {
  return withEdgeCache(req, () => renderCard(req))
}

// Monthly ranking computed server-side from the matview (migration 036) — a
// short ?month=YYYY-MM URL, no giant signed payload (IG truncated the long
// signed URL and fell back to all-time). Same guardrails as the poster.
async function monthEntries(month: string): Promise<ShameEntry[]> {
  const r = await fetch(
    `${SUPABASE_URL}/rest/v1/politician_monthly_absences` +
      `?select=name,first_name,chamber,party_abbr,party_color,gov_role,context_note,mandate_start,held,absent` +
      `&month=eq.${month}&active=eq.true`,
    { headers: SB, cache: 'no-store' })
  const rows: any[] = (await r.json()) ?? []
  const heldByChamber = new Map<string, number>()
  for (const x of rows) heldByChamber.set(x.chamber, x.held)
  return rows
    .filter(x => !x.gov_role && !x.context_note
      && (x.mandate_start ?? '2000-01-01') <= `${month}-01`
      && (heldByChamber.get(x.chamber) ?? 0) >= 5)
    .sort((a, b) => (b.absent / b.held) - (a.absent / a.held))
    .slice(0, 10)
    .map(x => ({
      name: `${x.first_name} ${x.name}`,
      partyAbbr: x.party_abbr || 'IND',
      partyColor: x.party_color || '#9e9e9e',
      chamber: (x.chamber === 'senate' ? 'SENAT' : 'CAMERĂ') as ShameEntry['chamber'],
      absencePct: Math.round(x.absent / x.held * 100),
      absent: x.absent, held: x.held,
    }))
}

const RO_MONTHS = ['ianuarie', 'februarie', 'martie', 'aprilie', 'mai', 'iunie',
                   'iulie', 'august', 'septembrie', 'octombrie', 'noiembrie', 'decembrie']

async function renderCard(req: Request): Promise<Response> {
  const sp = new URL(req.url).searchParams
  const d = sp.get('d')
  const month = sp.get('month')
  let data: ShameCardData

  const thisMonth = new Date().toISOString().slice(0, 7)
  if (month && !(/^\d{4}-(0[1-9]|1[0-2])$/.test(month) && month >= '2024-12' && month <= thisMonth)) {
    return new Response('bad month', { status: 400 })
  }
  if (month &&/^\d{4}-(0[1-9]|1[0-2])$/.test(month) && month >= '2024-12' && month <= thisMonth) {
    const [y, m] = month.split('-').map(Number)
    const label = `${RO_MONTHS[m - 1]} ${y}`
    data = {
      dateLabel: label,
      subtitle: `absențe la voturile din plen · ${label} · Senat + Cameră`,
      entries: await monthEntries(month),
    }
  } else if (d && !(await verifySig(`v2|${d}|${sp.get('label') ?? ''}|${sp.get('exp') ?? ''}`, sp.get('sig'), process.env.CARD_SIGN_SECRET))) {
    // A payload with a bad/missing signature must FAIL, never fall back to the
    // all-time card: the story frame once mangled a signed URL and the fallback
    // (a brand-new deputy at 100% of 14 votes) went out as a story (2026-10-07).
    return new Response('bad signature', { status: 403 })
  } else if (d && !(Number(sp.get('exp')) > Date.now() / 1000)) {
    // signed URLs live 30 days (approval email → publish); after that a leaked
    // URL can't keep re-rendering an old ranking
    return new Response('expired', { status: 410 })
  } else if (d) {
    // interval mode: render the poster's precomputed, signed ranking. `d` is
    // base64url (NOT percent-encoded JSON): URL normalization decodes %23 → '#'
    // en route, which turns the rest of the query into a fragment and drops
    // &sig. The HMAC is over the encoded string. Coerce/clamp every field
    // defensively even though the signature already vouches for it.
    const raw = JSON.parse(Buffer.from(d, 'base64url').toString('utf8')) as { n: string; p: string; c: string; ch: string; a: number; x?: number; h?: number }[]
    const entries: ShameEntry[] = raw.slice(0, 10).map(e => {
      const held = Number.isFinite(e.h) ? Math.max(0, Math.round(Number(e.h))) : undefined
      const absent = Number.isFinite(e.x) ? Math.max(0, Math.round(Number(e.x))) : undefined
      return {
        name: String(e.n).slice(0, 48),
        partyAbbr: String(e.p).slice(0, 8),
        partyColor: /^#[0-9a-fA-F]{6}$/.test(e.c) ? e.c : '#9e9e9e',
        chamber: e.ch === 'SENAT' ? 'SENAT' : 'CAMERĂ',
        absencePct: Math.max(0, Math.min(100, Math.round(Number(e.a) || 0))),
        ...(held != null ? { held } : {}),
        ...(absent != null ? { absent } : {}),
      }
    })
    const label = (sp.get('label') ?? '').slice(0, 40)
    data = {
      dateLabel: label.toLowerCase(),
      subtitle: `absențe la voturile din plen · ${label} · Senat + Cameră`,
      entries,
    }
  } else {
    const worst = await fetchWorst()
    // cumulative since mandate start — NOT the current month (that read as
    // "this month's absences" when it's the whole mandate)
    data = {
      dateLabel: 'dec. 2024 – prezent',
      entries: worst.sort((a, b) => b.absencePct - a.absencePct).slice(0, 5),
    }
  }

  const fonts = await getCardFonts()
  return new ImageResponse(
    (
      <div style={{ display: 'flex', width: 1080, height: 1350 }}>
        <ShameCard data={data} />
      </div>
    ),
    { width: 1080, height: 1350, fonts },
  )
}
