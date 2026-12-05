import { withEdgeCache } from '@/lib/og-edge-cache'
import { daysLeft } from '@/lib/deadline'
import { capFirst, compressOfficialTitle, formatDate, isUuid } from '@/lib/utils'
import { C, F, clip } from '@/components/cards/kit'
import { preview, fallback, sbGet, snapshot, Title } from '@/components/cards/link-preview'

// Link preview for /tacite/[id]: amber full bleed, the days left before the
// bill passes the Chamber without a vote, its short title.
// /api/og/tacitpreview?id=<pending_bill id>&v=<CARD_V>

type Bill = { code: string; title: string | null; tacit_deadline: string | null }

async function render(req: Request) {
  const id = new URL(req.url).searchParams.get('id')
  if (!isUuid(id)) return fallback()
  const [rows, heads] = await Promise.all([
    sbGet<Bill[]>(`pending_bills?id=eq.${id}&select=code,title,tacit_deadline&limit=1`),
    snapshot<Record<string, string>>('tacit_headlines'),
  ])
  const b = rows?.[0]
  if (!b) return fallback()
  const title = clip(capFirst(heads?.[b.code] || compressOfficialTitle(b.title)) || b.code, 100)
  const d = b.tacit_deadline ? daysLeft(b.tacit_deadline) : null
  const date = b.tacit_deadline ? formatDate(b.tacit_deadline).replace(/^0/, '') : null
  const [big, label] = d == null ? ['', 'Fără termen publicat']
    : d > 1 ? [String(d), `${d >= 20 ? 'de ' : ''}zile până trece de Cameră fără vot, pe ${date}`]
    : d === 1 ? ['1', `zi până trece de Cameră fără vot, pe ${date}`]
    : d === 0 ? ['Azi', 'trece de Cameră fără vot dacă nu se votează']
    : ['', `Termenul a expirat pe ${date}`]
  return preview({
    bg: C.abstain,
    kicker: `${b.code} · Camera Deputaților`,
    children: (
      <div style={{ display: 'flex', flexDirection: 'column' }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 28 }}>
          {big && <div style={{ display: 'flex', fontFamily: F.display, fontSize: 150, lineHeight: 1 }}>{big}</div>}
          <div style={{ display: 'flex', fontSize: 32, fontWeight: 600, maxWidth: big ? 760 : 1000, lineHeight: 1.25 }}>{label}</div>
        </div>
        <div style={{ display: 'flex', marginTop: 40 }}>
          <Title text={title} size={title.length <= 50 ? 52 : title.length <= 80 ? 46 : 40} />
        </div>
      </div>
    ),
  })
}

export async function GET(req: Request) {
  return withEdgeCache(req, () => render(req))
}
