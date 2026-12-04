// 1080×1350 (4:5) law carousel slide «Inițiată de»: who proposed the law. The
// Government, a citizens' initiative, or the MPs who signed it, by party (party
// names in their own colour, no boxes) and by name. Data: laws.initiator_type +
// law_initiators (the signature list from the cdep/senat fișă).

import { C, F, T, GUTTER, CardHeader, CardFooter } from './kit'
import { inkOnWhite } from '@/lib/utils'
import { coverColor } from '@/lib/category-colors'

export interface InitiatorCardData {
  lawCode: string
  category: string | null
  /** the big line: «27 de senatori USR», «Guvernul României», … */
  lead: string
  /** one sentence under it */
  sub: string | null
  parties: { name: string; color: string; count: number }[]
  names: string[]
}

const MAX_NAMES = 48

export function InitiatorCard({ data }: { data: InitiatorCardData }) {
  const top = Math.max(1, ...data.parties.map(p => p.count))
  const shown = data.names.slice(0, MAX_NAMES)
  const more = data.names.length - shown.length
  const leadSize = data.lead.length <= 22 ? 84 : data.lead.length <= 36 ? 68 : 56
  // bars only compare parties; a single party gets its name in colour, no bar
  const bars = data.parties.length >= 2
  const nameSize = shown.length > 30 ? 22 : shown.length > 12 ? 26 : 32
  return (
    <div style={{ display: 'flex', flexDirection: 'column', width: 1080, height: 1350, background: C.bg, fontFamily: F.sans }}>
      <CardHeader kicker={`${data.lawCode}${data.category ? ` · ${data.category}` : ''}`} right="inițiată de" />
      <div style={{ display: 'flex', flexDirection: 'column', flexGrow: 1, justifyContent: 'center', margin: `48px ${GUTTER}px`, paddingLeft: 34, borderLeftWidth: 8, borderLeftStyle: 'solid', borderLeftColor: coverColor(data.category) }}>
        <div style={{ display: 'flex', fontFamily: F.display, fontSize: leadSize, lineHeight: 1.05, letterSpacing: '-0.01em', color: C.ink }}>{data.lead}</div>
        {data.sub ? <div style={{ display: 'flex', fontSize: T.body, lineHeight: 1.3, color: C.muted, marginTop: 20 }}>{data.sub}</div> : null}

        {bars && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18, marginTop: 56 }}>
            {data.parties.slice(0, 8).map(p => (
              <div key={p.name} style={{ display: 'flex', alignItems: 'center' }}>
                <div style={{ display: 'flex', width: 130, flexShrink: 0, fontSize: 30, fontWeight: 700, color: inkOnWhite(p.color) }}>{p.name}</div>
                <div style={{ display: 'flex', width: 700, flexShrink: 0 }}>
                  <div style={{ display: 'flex', width: Math.max(12, Math.round((p.count / top) * 680)), height: 16, borderRadius: 2, background: p.color }} />
                </div>
                <div style={{ display: 'flex', fontSize: 30, fontWeight: 700, color: C.ink, marginLeft: 16 }}>{p.count}</div>
              </div>
            ))}
          </div>
        )}

        {shown.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 64, paddingTop: 26, borderTopWidth: 1, borderTopStyle: 'solid', borderTopColor: C.hair }}>
            <div style={{ display: 'flex', fontFamily: F.mono, fontSize: T.kicker, letterSpacing: 2, textTransform: 'uppercase', color: C.muted }}>Au semnat</div>
            <div style={{ display: 'flex', fontSize: nameSize, lineHeight: 1.4, color: C.ink }}>
              {shown.join(' · ') + (more > 0 ? ` · și încă ${more}` : '')}
            </div>
          </div>
        )}
      </div>
      <CardFooter />
    </div>
  )
}
