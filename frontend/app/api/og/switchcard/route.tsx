import { ImageResponse } from 'next/og'
import { getSwitchers } from '@/lib/switchers'
import { getCardFonts } from '@/lib/og-fonts'
import { inkOnWhite } from '@/lib/utils'
import { CardHeader, CardFooter } from '@/components/cards/kit'

// 1080×1350 "traseiști" card — genuine party switchers (lib/switchers rules)
// whose latest switch happened in ?month=YYYY-MM (default: current month).
// Light render, data derived server-side from real history — nothing to spoof.

const RO_MONTHS = ['ianuarie', 'februarie', 'martie', 'aprilie', 'mai', 'iunie',
                   'iulie', 'august', 'septembrie', 'octombrie', 'noiembrie', 'decembrie']

const C = { bg: '#FFFFFF', text: '#171A1F', ink: '#171A1F', accent: '#4E86D8', hair: '#E7E9EC', faint: '#4A505A' }
const SERIF = 'Plex Display'
const SANS = 'IBM Plex Sans'

const MON = ['ian.', 'feb.', 'mar.', 'apr.', 'mai', 'iun.', 'iul.', 'aug.', 'sep.', 'oct.', 'nov.', 'dec.']
const monthYear = (d: string | null | undefined) => {
  if (!d) return null
  const [yy, mm] = d.split('-').map(Number)
  return yy && mm ? `${MON[mm - 1]} ${yy}` : null
}

/** One party on the path: its name in its own colour (no box), the month it began below. */
function Step({ abbr, color, since }: { abbr: string; color: string | null; since: string | null }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
      <div style={{ display: 'flex', fontSize: 28, fontWeight: 700, color: inkOnWhite(color ?? '#6E7480') }}>{abbr}</div>
      <div style={{ display: 'flex', fontSize: 18, color: '#4A505A', marginTop: 2 }}>{since ?? ' '}</div>
    </div>
  )
}

const Arrow = () => (
  // inline SVG arrow — "→" is not in the Plex subset
  <svg width="26" height="16" viewBox="0 0 26 16" style={{ marginBottom: 20 }}><path d="M0 8h22M16 2l7 6-7 6" stroke="#4A505A" strokeWidth="2.2" fill="none" /></svg>
)

export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams
  const all = sp.get('all') === '1'  // cumulative "since the elections", not one month
  const monthParam = sp.get('month')
  const month = /^\d{4}-\d{2}$/.test(monthParam ?? '') ? monthParam! : new Date().toISOString().slice(0, 7)
  const [y, m] = month.split('-').map(Number)

  const everyone = await getSwitchers()
  const total = everyone.length
  const senateCount = everyone.filter(s => s.chamber === 'senate').length
  const chamberNoun = senateCount === 0 ? 'deputați' : 'parlamentari'

  // all-mode paginates (8/slide) so a carousel can cover everyone; sorted by
  // number of hops so the juiciest journeys lead.
  const PER = 6
  const page = Math.max(0, parseInt(sp.get('page') ?? '0', 10) || 0)
  const pages = Math.max(1, Math.ceil(total / PER))
  const from0 = page * PER
  const switchers = all
    ? [...everyone].sort((a, b) => b.segments.length - a.segments.length).slice(from0, from0 + PER)
    : everyone.filter(s => {
        const last = s.segments[s.segments.length - 1]
        return last && (last.from_date ?? '').startsWith(month)
      }).slice(0, PER)
  const isLastPage = page >= pages - 1

  const fonts = await getCardFonts()
  return new ImageResponse(
    (
      <div style={{ display: 'flex', width: 1080, height: 1350 }}>
        <div style={{ width: 1080, height: 1350, display: 'flex', flexDirection: 'column', background: C.bg, color: C.text, fontFamily: SANS }}>
          <CardHeader kicker={all ? 'Legislatura 2024–2028' : `${RO_MONTHS[m - 1]} ${y}`} />

          <div style={{ display: 'flex', flexDirection: 'column', flex: 1, padding: '36px 64px 20px' }}>
            <div style={{ display: 'flex', fontFamily: SERIF, fontSize: 50, lineHeight: 1.08, color: C.ink }}>
              {all ? `${total} ${chamberNoun} și-au schimbat partidul` : 'Cine a schimbat partidul'}
            </div>
            <div style={{ display: 'flex', fontSize: 24, color: C.faint, marginTop: 12, marginBottom: 26 }}>
              {all
                ? (pages > 1 ? `de la alegeri · ${from0 + 1}–${from0 + switchers.length} din ${total} (tot parcursul)` : 'de la alegeri, în această legislatură (tot parcursul)')
                : `parlamentari care au trecut la alt partid în ${RO_MONTHS[m - 1]} ${y}`}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column' }}>
              {switchers.length === 0 && (
                <div style={{ display: 'flex', fontSize: 26, opacity: 0.6 }}>Niciun traseist luna aceasta.</div>
              )}
              {switchers.map((s, i) => {
                // every party on the path, oldest first (owner, 2026-12-04: «toate schimbările»)
                const path = s.segments
                return (
                  <div key={s.politician_id} style={{
                    display: 'flex', alignItems: 'center', padding: '20px 0',
                    ...(i < switchers.length - 1 ? { borderBottom: `1px solid ${C.hair}` } : {}),
                  }}>
                    <div style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
                      <div style={{ display: 'flex', fontSize: 30, fontWeight: 700 }}>{`${s.first_name} ${s.name}`}</div>
                      <div style={{ display: 'flex', fontSize: 22, opacity: 0.5, marginTop: 2 }}>
                        {s.chamber === 'senate' ? 'SENAT' : 'CAMERĂ'}
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                      {path.flatMap((seg, k) => [
                        ...(k > 0 ? [<Arrow key={`a${k}`} />] : []),
                        <Step key={`s${k}`} abbr={seg.abbreviation} color={seg.color} since={k > 0 ? monthYear(seg.from_date) : null} />,
                      ])}
                    </div>
                  </div>
                )
              })}
            </div>

            {all && (
              <div style={{ display: 'flex', fontSize: 24, fontWeight: 700, color: C.accent, marginTop: 18 }}>
                {isLastPage ? 'Parcursul fiecăruia pe la-butoane.ro/schimbari-afiliere' : `…continuă (${total - (from0 + switchers.length)} rămași)`}
              </div>
            )}

            <div style={{ display: 'flex', flexGrow: 1 }} />
            <div style={{ display: 'flex', fontSize: 22, color: C.faint, marginTop: 20 }}>
              Doar schimbări confirmate de listele oficiale de membri, nu grupări de o zi din erori de vot.
            </div>
          </div>

          <CardFooter source={"surse: senat.ro · cdep.ro"} />
        </div>
      </div>
    ),
    { width: 1080, height: 1350, fonts },
  )
}
