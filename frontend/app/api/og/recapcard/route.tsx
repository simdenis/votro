import { shortLawTitle } from '@/lib/utils'
import { ArgsCard, type ProContra } from '@/components/cards/args-card'
import { ImageResponse } from 'next/og'
import { RecapCard, type RecapCardData } from '@/components/cards/recap-card'
import { getCardFonts } from '@/lib/og-fonts'
import { isUuid, plainSummary, capFirst, isRejectionVote } from '@/lib/utils'
import { withEdgeCache } from '@/lib/og-edge-cache'
import { nextAfterVote, nextAfterParliament } from '@/lib/next-step'
import type { Tone } from '@/components/cards/kit'

// One law inside a multi-law carousel (1080×1350):
//   /api/og/recapcard?id=<law>&kind=votate&pos=3/8&vote=<vote uuid>
//   /api/og/recapcard?id=<law>&kind=parlament&pos=3/8
// kind=votate: the event is the week's final vote — auto_post passes its id and
// chamber/outcome/tally/date are read from the DB, never from the URL (a public
// route must not print caller-supplied results under the brand); without
// ?vote the law's latest final vote is used. kind=parlament: the event is where the law stands with
// the President. Text = the final-text explainer when there is one.

const U = process.env.NEXT_PUBLIC_SUPABASE_URL!
const K = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
const SB = { apikey: K, Authorization: `Bearer ${K}` }
const get = (path: string) => fetch(`${U}/rest/v1/${path}`, { headers: SB }).then(r => r.json()).catch(() => null)
const MONTHS = ['ian', 'feb', 'mar', 'apr', 'mai', 'iun', 'iul', 'aug', 'sep', 'oct', 'noi', 'dec']
const shortDate = (iso: string | null) => {
  const m = iso && /^(\d{4})-(\d{2})-(\d{2})/.exec(iso)
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]}` : null
}

async function render(request: Request): Promise<Response> {
  const sp = new URL(request.url).searchParams
  const id = isUuid(sp.get('id')) ? sp.get('id')! : null
  if (!id) return new Response('law id required', { status: 400 })
  // votate/respinse: the event is a vote (ch/out/t/d); parlament/presedinte: where the law stands with the President
  const k = sp.get('kind') ?? 'votate'
  const kind = k === 'parlament' || k === 'presedinte' ? 'parlament' : 'votate'
  const KICKER: Record<string, string> = {
    votate: 'Săptămâna trecută', parlament: 'Trecute de Parlament', presedinte: 'Cotroceni', respinse: 'Respinse definitiv',
  }
  const pos = (sp.get('pos') ?? '').replace(/[^0-9/]/g, '').replace('/', ' / ')

  const [lawRows, statusRows] = await Promise.all([
    get(`laws?id=eq.${id}&select=code,title,law_category,headline,summary,summary_source,explainer,presidential_status,presidential_date&limit=1`),
    get(`law_status?law_id=eq.${id}&select=presidential_status,senate_outcome,camera_outcome&limit=1`),
  ])
  const law = lawRows?.[0]
  if (!law) return new Response('Not found', { status: 404 })
  const ex = law.explainer as { titlu?: string; rezumat?: string; de_cand?: string | null } | null

  let event: RecapCardData['event']
  let next: string | null
  if (kind === 'votate') {
    const voteId = isUuid(sp.get('vote')) ? sp.get('vote') : null
    const sel = 'select=chamber,outcome,vote_type,for_count,against_count,vote_date'
    const vRows = await get(voteId
      ? `votes?id=eq.${voteId}&law_id=eq.${id}&${sel}&limit=1`
      : `votes?law_id=eq.${id}&vote_type=like.vot%20final*&outcome=in.(adoptat,respins)&${sel}&order=vote_date.desc&limit=1`)
    const v = vRows?.[0]
    if (!v) return new Response('vote not found', { status: 404 })
    const ch = v.chamber === 'senate' ? 'senate' : 'deputies'
    const out = v.outcome === 'respins' ? 'respins' : 'adoptat'
    const where = ch === 'senate' ? 'Senat' : 'Cameră'
    event = {
      label: `${out === 'adoptat' ? 'Adoptată' : 'Respinsă'} de ${where}`,
      tone: (out === 'adoptat' ? 'for' : 'against') as Tone,
      tally: v.for_count != null && v.against_count != null ? `${v.for_count}–${v.against_count}` : null,
      date: shortDate(v.vote_date),
      // «Pentru» on a rejection report = for rejecting: say so, or "72–31 ·
      // Respins" reads as 72 votes for the law (L262/2026)
      note: isRejectionVote(v.vote_type) && v.for_count != null
        ? `Vot pe raportul de respingere: ${v.for_count} pentru respingere, ${v.against_count ?? 0} împotrivă.`
        : null,
    }
    next = nextAfterVote({ chamber: ch, outcome: out }, statusRows?.[0] ?? null, law.code)
  } else {
    const ps = law.presidential_status as string | null
    event = ps === 'promulgat' ? { label: 'Promulgată', tone: 'for', date: shortDate(law.presidential_date) }
      : ps === 'retrimis' ? { label: 'Retrimisă', tone: 'against', date: shortDate(law.presidential_date) }
      : ps === 'sesizat_ccr' ? { label: 'La CCR', tone: 'neutral', date: shortDate(law.presidential_date) }
      : { label: 'La Președinte', tone: 'neutral' }
    next = nextAfterParliament(ps, ex?.de_cand)
  }

  // The law's pro/contra (laws.pro_contra) replaces the summary slide when it
  // exists; the week's event moves to the header (4-07 = slide 2, 2026-12-04).
  const pc = await fetch(`${U}/rest/v1/laws?id=eq.${id}&select=pro_contra`, { headers: SB })
    .then(r => r.ok ? r.json() : null).then(rows => rows?.[0]?.pro_contra as ProContra | null).catch(() => null)
  if (pc?.titlu && pc.ce_face && pc.pentru && pc.pe_cine) {
    const ev = [event.label, event.tally, event.date].filter(Boolean).join(' · ')
    const fonts = await getCardFonts()
    return new ImageResponse(
      (
        <div style={{ display: 'flex', width: 1080, height: 1350 }}>
          <ArgsCard data={{ lawCode: String(law.code), category: law.law_category, pc, right: ev, prefix: pos || null }} />
        </div>
      ),
      { width: 1080, height: 1350, fonts },
    )
  }

  const summary = ex?.rezumat?.trim() || (law.summary ? plainSummary(law.summary) : null)
  const data: RecapCardData = {
    kicker: KICKER[k] ?? KICKER.votate,
    position: pos,
    lawCode: String(law.code).replace(/^([A-Z]+)/, '$1 '),
    category: law.law_category,
    headline: ex?.titlu ?? law.headline ?? null,
    lawTitle: capFirst(shortLawTitle(law)),
    summary,
    event,
    nextLine: next,
    source: ex?.rezumat ? 'rezumat AI · sursă: textul final al legii'
      : law.summary ? (law.summary_source === 'title' ? 'rezumat AI pe baza titlului oficial' : 'rezumat AI · sursă: proiectul inițial')
      : 'surse: senat.ro · cdep.ro',
  }

  const fonts = await getCardFonts()
  return new ImageResponse(
    (
      <div style={{ display: 'flex', width: 1080, height: 1350 }}>
        <RecapCard data={data} />
      </div>
    ),
    { width: 1080, height: 1350, fonts },
  )
}

export async function GET(request: Request) {
  return withEdgeCache(request, () => render(request))
}
