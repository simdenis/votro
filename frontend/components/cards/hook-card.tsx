// 1080×1350 (4:5) carousel COVER (option C1, picked 2026-12-04): the whole card
// in the topic's cover colour, the short headline huge in white. Slide 1 of a
// law carousel; slide 2 (pro/contra or summary) explains. Only white text:
// status as plain words, never a red/green chip on a coloured ground.

import { coverColor, coverInk } from '@/lib/category-colors'
import { F, Glyph } from './kit'

export interface HookCardData {
  headline: string
  lawCode: string
  category: string | null
  statusLabel: string
  statusColor: string
  dateLine?: string | null
}


/** Giant cover headline, sized to fit 1080×~760 of vertical space. */
function hookFont(len: number): number {
  if (len <= 24) return 128
  if (len <= 40) return 108
  if (len <= 60) return 90
  if (len <= 84) return 74
  if (len <= 110) return 62
  return 52
}

export function HookCard({ data }: { data: HookCardData }) {
  const bg = coverColor(data.category)
  const status = data.dateLine || data.statusLabel
  return (
    <div style={{ width: 1080, height: 1350, display: 'flex', flexDirection: 'column', background: bg, color: coverInk(data.category), fontFamily: F.sans, padding: '64px 72px 56px' }}>
      <div style={{ display: 'flex', fontFamily: F.mono, fontSize: 24, letterSpacing: 3, textTransform: 'uppercase' }}>
        {data.category ? `${data.category} · ${data.lawCode}` : data.lawCode}
      </div>

      <div style={{ display: 'flex', flex: 1, alignItems: 'flex-end', paddingBottom: 40 }}>
        <div style={{ display: 'flex', fontFamily: F.display, fontSize: hookFont(data.headline.length), lineHeight: 1.02, letterSpacing: '-0.02em' }}>{data.headline}</div>
      </div>

      {status ? <div style={{ display: 'flex', fontSize: 34, lineHeight: 1.3, marginBottom: 56 }}>{status}</div> : null}

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <Glyph size={40} />
          <div style={{ display: 'flex', alignItems: 'baseline', fontSize: 32 }}>
            <span style={{ fontWeight: 400 }}>La</span><span style={{ fontWeight: 700 }}>Butoane</span>
          </div>
        </div>
        <div style={{ display: 'flex', fontSize: 28, fontWeight: 600 }}>Glisează →</div>
      </div>
    </div>
  )
}
