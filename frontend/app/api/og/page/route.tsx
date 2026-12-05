import { withEdgeCache } from '@/lib/og-edge-cache'
import { todayRo } from '@/lib/utils'
import { getSwitchers } from '@/lib/switchers'
import { C } from '@/components/cards/kit'
import { preview, sbCount, snapshot, deN, Stat, Title } from '@/components/cards/link-preview'

// Link preview for the list / static pages: a logo colour (or ink) full bleed,
// the page's own title and one cheap live number. Unknown keys get the home
// card, so the layout default can point here too.
// /api/og/page?t=<key>&v=<CARD_V>

const BLUE = '#4E86D8', GREEN = '#2EA871', CORAL = '#EE7B5E', AMBER = C.abstain, INK = C.ink

type Num = () => Promise<string | null>
const n = (path: string, one: string, many: string): Num => async () => {
  const k = await sbCount(path)
  return k ? deN(k, one, many) : null
}
const LAWS = n('law_status?select=law_id', 'lege urmărită', 'legi urmărite')
const VOTES = n('votes?select=id', 'vot de plen', 'voturi de plen')

const PAGES: Record<string, { bg: string; kicker?: string; title: string; num?: Num }> = {
  home: { bg: INK, title: 'Cum votează deputații și senatorii', num: LAWS },
  legi: { bg: BLUE, kicker: 'Legi', title: 'Unde a ajuns fiecare lege, prin Senat și Cameră', num: LAWS },
  voturi: { bg: GREEN, kicker: 'Voturi', title: 'Fiecare vot din plenul Senatului și al Camerei', num: VOTES },
  senatori: { bg: CORAL, kicker: 'Senatori', title: 'Cum votează fiecare senator', num: n('politicians?select=id&active=eq.true&chamber=eq.senate', 'senator în funcție', 'senatori în funcție') },
  deputati: { bg: CORAL, kicker: 'Deputați', title: 'Cum votează fiecare deputat', num: n('politicians?select=id&active=eq.true&chamber=eq.deputies', 'deputat în funcție', 'deputați în funcție') },
  partide: { bg: INK, kicker: 'Partide', title: 'Câte locuri are fiecare partid și cât de unit votează', num: async () => {
    const c = await snapshot<unknown[]>('snap_party_cohesion')
    return c?.length ? deN(c.length, 'partid sau grup', 'partide și grupuri') : null
  } },
  tacite: { bg: AMBER, kicker: 'Termene tacite', title: 'Proiecte care trec de Cameră fără vot dacă nu sunt votate la timp', num: async () => {
    const k = await sbCount(`pending_bills?select=id&tacit_deadline=gte.${todayRo()}`)
    return k == null ? null : k === 1 ? '1 proiect poate trece fără vot' : `${deN(k, 'proiect', 'proiecte')} pot trece fără vot`
  } },
  initiative: { bg: BLUE, kicker: 'Inițiative legislative', title: 'Toate proiectele depuse în Parlament și unde au ajuns', num: n('initiatives?select=id', 'inițiativă urmărită', 'inițiative urmărite') },
  analize: { bg: INK, kicker: 'Analize', title: 'Cine votează cu cine, cele mai strânse voturi, prezența', num: VOTES },
  guvern: { bg: GREEN, kicker: 'Guvernul', title: 'Ce propune Guvernul și cine din Guvern e și parlamentar', num: async () => {
    const c = await snapshot<{ members?: unknown[] }>('cabinet')
    return c?.members?.length ? deN(c.members.length, 'membru al Guvernului', 'membri ai Guvernului') : null
  } },
  'schimbari-afiliere': { bg: AMBER, kicker: 'Schimbări de afiliere', title: 'Parlamentarii care au schimbat partidul în acest mandat', num: async () => {
    const s = await getSwitchers().catch(() => [])
    return s.length ? `${deN(s.length, 'parlamentar a', 'parlamentari au')} schimbat partidul` : null
  } },
  fosti: { bg: INK, kicker: 'Foști parlamentari', title: 'Cei care au plecat din Parlament în acest mandat', num: n('politicians?select=id&active=eq.false', 'fost parlamentar', 'foști parlamentari') },
  cautare: { bg: INK, kicker: 'Căutare', title: 'Caută o lege, un vot sau un parlamentar', num: LAWS },
  'cine-propune': { bg: BLUE, kicker: 'Cine propune legile', title: 'Guvern, parlamentari sau cetățeni: cine scrie legile', num: n('initiatives?select=id', 'inițiativă', 'inițiative') },
  'parlamentarul-tau': { bg: GREEN, kicker: 'Parlamentarul tău', title: 'Află cine te reprezintă în Parlament', num: n('politicians?select=id&active=eq.true', 'parlamentar în funcție', 'parlamentari în funcție') },
  'cum-functioneaza': { bg: BLUE, kicker: 'Cum funcționează Parlamentul', title: 'De la proiect la lege, pas cu pas' },
  date: { bg: INK, kicker: 'Date deschise', title: 'Toate voturile Parlamentului, ca API și CSV', num: VOTES },
  despre: { bg: INK, kicker: 'Despre', title: 'Cum votează deputații și senatorii, din datele oficiale', num: VOTES },
  contribuie: { bg: GREEN, kicker: 'Contribuie', title: 'Ajută LaButoane să urmărească fiecare vot' },
}

async function render(req: Request) {
  const key = new URL(req.url).searchParams.get('t') ?? 'home'
  const p = PAGES[key] ?? PAGES.home
  const num = p.num ? await p.num().catch(() => null) : null
  const t = p.title
  const m = num?.match(/^(\d+) (.*)$/) ?? null
  return preview({
    bg: p.bg,
    kicker: p.kicker,
    children: (
      <div style={{ display: 'flex', flexDirection: 'column' }}>
        <Title text={t} size={t.length <= 36 ? 72 : t.length <= 56 ? 62 : 54} />
        {m && <div style={{ display: 'flex', marginTop: 44 }}><Stat n={m[1]} label={m[2]} size={104} /></div>}
      </div>
    ),
  })
}

export async function GET(req: Request) {
  return withEdgeCache(req, () => render(req))
}
