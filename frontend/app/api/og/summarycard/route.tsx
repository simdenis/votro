import { ImageResponse } from 'next/og'
import { SummaryCard, type SummaryCardData } from '@/components/cards/summary-card'
import { ArgsCard, type ProContra } from '@/components/cards/args-card'
import { mapLawToCard } from '@/lib/votecard'
import { fetchLawStage } from '@/lib/law-stage'
import { getCardFonts } from '@/lib/og-fonts'
import { isUuid, plainSummary } from '@/lib/utils'
import type { LawStatus } from '@/lib/types'
import { withEdgeCache } from '@/lib/og-edge-cache'
import { initiatorLineFromRows } from '@/lib/ig-carousel'

// 1080×1350 (4:5) "Pe scurt" card — /api/og/summarycard?id=<law_id>
// The plain-language AI summary as the hero; IG post format.


const U = process.env.NEXT_PUBLIC_SUPABASE_URL!
const K = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
const SB = { apikey: K, Authorization: `Bearer ${K}` }

const SAMPLE: SummaryCardData = {
  lawCode: 'L 99/2026', lawTitle: 'Propunere legislativă pentru modificarea Legii nr.360/2023 privind sistemul public de pensii',
  category: 'Social', year: 2026,
  summary: 'Acest proiect de lege vrea să se asigure că, atunci când oamenii au lucrat și au contribuit la pensie în mai multe sisteme, toate aceste perioade să fie luate în considerare pentru reducerea vârstei de pensionare.',
  statusLabel: 'RESPINSĂ', statusColor: '#7f1d1d', dateLine: 'Respinsă de Senat · 23 martie 2026',
}

/** Compact "Inițiativă: …" line from initiator_type + the nominal list. */
async function initiatorLine(lawId: string): Promise<string | null> {
  const [lawRes, listRes] = await Promise.all([
    fetch(`${U}/rest/v1/laws?id=eq.${lawId}&select=initiator_type`, { headers: SB }),
    fetch(`${U}/rest/v1/law_initiators?law_id=eq.${lawId}&select=role_raw,party_raw`, { headers: SB }),
  ])
  const itype = ((await lawRes.json())?.[0] ?? {}).initiator_type as string | null
  return initiatorLineFromRows(itype, ((await listRes.json()) ?? []))
}

export async function GET(request: Request) {
  return withEdgeCache(request, () => renderCard(request))
}

async function renderCard(request: Request): Promise<Response> {
  const sp = new URL(request.url).searchParams
  const idParam = sp.get('id')
  const id = isUuid(idParam) ? idParam : null
  // nohl=1 → don't repeat the headline (a hook cover slide already carries it)
  const noHeadline = sp.get('nohl') === '1'

  const law = id
    ? ((await (await fetch(`${U}/rest/v1/law_status?law_id=eq.${id}&select=*&limit=1`, { headers: SB })).json())?.[0] as LawStatus | undefined)
    : undefined

  // A real id must NEVER fall through to SAMPLE (it's a different law — one
  // such card got published to Instagram). Unknown id → loud 404; SAMPLE is
  // only the no-id design preview.
  if (id && !law) return new Response('Not found', { status: 404 })

  // Slide 2 is the pro/contra card whenever scraper/law_procon.py has written
  // one (laws.pro_contra); the summary below stays the fallback. Same slide
  // address, so the Python and TS carousel manifests need no change.
  if (law) {
    const pcRow = await fetch(`${U}/rest/v1/laws?id=eq.${law.law_id}&select=pro_contra`, { headers: SB })
      .then(r => r.ok ? r.json() : null).then(rows => rows?.[0]?.pro_contra as ProContra | null | undefined).catch(() => null)
    if (pcRow?.titlu && pcRow.ce_face && pcRow.pentru && pcRow.pe_cine) {
      const fonts = await getCardFonts()
      const code = mapLawToCard(law, [], null, null, null).lawCode
      return new ImageResponse(
        (
          <div style={{ display: 'flex', width: 1080, height: 1350 }}>
            <ArgsCard data={{ lawCode: code, category: law.law_category, pc: pcRow }} />
          </div>
        ),
        { width: 1080, height: 1350, fonts },
      )
    }
  }

  let data = SAMPLE
  if (law) {
    // headline lives on laws, not the law_status view — fetch it alongside
    const [stage, initiator, headlineRow] = await Promise.all([
      fetchLawStage(law.law_id),
      initiatorLine(law.law_id),
      fetch(`${U}/rest/v1/laws?id=eq.${law.law_id}&select=headline,explainer`, { headers: SB })
        .then(r => r.json()).then(rows => rows?.[0] as { headline: string | null; explainer: { titlu?: string; rezumat?: string } | null } | undefined)
        .catch(() => undefined),
    ])
    // the final-text explainer (law_explainer.py) beats the draft-based headline/summary
    const ex = headlineRow?.explainer ?? null
    const exSummary = ex?.rezumat?.trim() || null
    const mapped = mapLawToCard(law, [], null, null, stage)
    data = {
      lawCode: mapped.lawCode,
      lawTitle: law.title,
      category: law.law_category,
      year: mapped.year,
      // no AI summary yet → the official title as hero, never another law's card
      summary: exSummary ?? (law.summary ? plainSummary(law.summary) : law.title),
      headline: noHeadline ? null : (ex?.titlu ?? headlineRow?.headline ?? null),
      statusLabel: mapped.statusLabel,
      statusColor: mapped.statusColor,
      dateLine: mapped.dateLine,
      initiatorLine: initiator,
      // the footer names what the summary was read from — and nothing when
      // the hero is just the official title (PHCD64/2026 claimed an EM it never had)
      sourceLine: exSummary ? 'rezumat AI · sursă: textul final al legii'
        : !law.summary ? null
        : law.summary_source === 'text' ? 'rezumat AI · sursă: textul proiectului'
        : law.summary_source === 'title' ? 'rezumat AI pe baza titlului oficial'
        : undefined,
    }
  }

  const fonts = await getCardFonts()
  // Render at 2× (2160px) — a 1080px PNG looks soft on hi-dpi screens.
  return new ImageResponse(
    (
      <div style={{ display: 'flex', width: 1080, height: 1350 }}>
        <SummaryCard data={data} />
      </div>
    ),
    { width: 1080, height: 1350, fonts },
  )
}
