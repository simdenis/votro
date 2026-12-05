// 1080×1350 (4:5) tacit-adoption card, design 11-A (owner pick 2026-12-04):
// the short title, then in big amber words what happened: the law got past a
// chamber without a vote. Amber = the brand's tacit/abstain hue. No boxes,
// no gray arc.

import { C, F, CardHeader, CardFooter, clip } from './kit'
import { capFirst } from '@/lib/utils'

export interface TacitCardData {
  lawCode: string
  lawTitle: string
  chamber: 'SENAT' | 'CAMERA DEPUTAȚILOR'
  year: number
  /** chamber seat count — how many people didn't vote */
  seats: number
  /** e.g. "mai departe la Cameră · 12 mai 2026" or null */
  dateLine: string | null
}

function titleFont(len: number): number {
  if (len <= 50) return 76
  if (len <= 80) return 66
  if (len <= 120) return 56
  return 46
}

export function TacitCard({ data }: { data: TacitCardData }) {
  const senate = data.chamber === 'SENAT'
  const title = clip(data.lawTitle, 160)

  return (
    <div style={{ width: 1080, height: 1350, display: 'flex', flexDirection: 'column', background: C.bg, color: C.ink, fontFamily: F.sans }}>
      <CardHeader kicker={`Fără vot · ${senate ? 'Senat' : 'Camera Deputaților'}`} right={`${data.year}`} />

      <div style={{ display: 'flex', flexDirection: 'column', flex: 1, padding: '56px 64px 40px' }}>
        <div style={{ display: 'flex', fontFamily: F.mono, fontSize: 28, color: C.ink, flexShrink: 0 }}>{data.lawCode}</div>
        <div style={{ fontFamily: F.display, fontSize: titleFont(title.length), lineHeight: 1.06, color: C.ink, marginTop: 20, flexShrink: 0 }}>{title}</div>

        <div style={{ display: 'flex', flexGrow: 1, minHeight: 40 }} />

        <div style={{ fontFamily: F.display, fontSize: 112, lineHeight: 0.98, letterSpacing: '-1px', color: C.abstainDark, flexShrink: 0 }}>
          {`A trecut de ${senate ? 'Senat' : 'Cameră'} fără vot`}
        </div>
        <div style={{ fontSize: 34, lineHeight: 1.35, color: C.ink, marginTop: 30, flexShrink: 0 }}>
          {`Termenul constituțional a expirat fără vot în plen, așa că proiectul se consideră adoptat de ${senate ? 'Senat' : 'Cameră'} (art. 75).`}
        </div>
        {data.dateLine ? <div style={{ display: 'flex', fontSize: 30, color: C.ink, marginTop: 18, flexShrink: 0 }}>{capFirst(data.dateLine)}</div> : null}
      </div>

      <CardFooter />
    </div>
  )
}
