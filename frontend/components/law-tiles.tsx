import Link from 'next/link'
import { formatDate } from '@/lib/utils'

/** The solid tiles under the law title (owner pick «B», 2026-12-05): Senat,
 *  Cameră (result + score), Președinte, Inițiatori. Square, flat colour, white
 *  text only on fills dark enough for AA; amber and grey take ink. */

const GREEN = '#1F7A51', RED = '#B3452B', AMBER = '#E3A23C', BLUE = '#33639F', INK = '#171A1F', GREY = '#E7E9EC'

export interface ChamberTile {
  label: string
  voteId: string | null
  date: string | null
  outcome: 'adoptat' | 'respins' | null
  forCount: number | null
  againstCount: number | null
  rejection: boolean
  tacit: boolean
}

export type PresidentState = 'promulgat' | 'retrimis' | 'sesizat_ccr' | 'asteapta' | 'nu_ajunge' | 'inca_nu'

function Tile({ bg, href, children }: { bg: string; href?: string | null; children: React.ReactNode }) {
  const dark = bg !== AMBER && bg !== GREY
  const cls = `flex flex-col min-h-[150px] sm:min-h-[168px] p-4 sm:p-5 ${dark ? 'text-white' : 'text-foreground'}`
  return href
    ? <Link href={href} className={`${cls} hover:opacity-90 transition-opacity`} style={{ backgroundColor: bg }}>{children}</Link>
    : <div className={cls} style={{ backgroundColor: bg }}>{children}</div>
}

const day = (d: string) => formatDate(d).replace(/^0/, '')

function ChamberTileView({ c }: { c: ChamberTile }) {
  if (!c.voteId || c.outcome == null) {
    return (
      <Tile bg={c.tacit ? AMBER : GREY}>
        <span className="text-[13px] font-semibold">{c.label}</span>
        <span className="font-serif text-[30px] sm:text-[34px] leading-none mt-auto">{c.tacit ? 'Tacit' : 'Nevotată'}</span>
        <span className="text-[13px] font-semibold mt-2">{c.tacit ? 'adoptată fără vot, termenul a expirat' : 'camera nu a votat încă'}</span>
      </Tile>
    )
  }
  const adopted = c.outcome === 'adoptat'
  return (
    <Tile bg={adopted ? GREEN : RED} href={`/voturi/${c.voteId}`}>
      <span className="text-[13px] font-semibold">{c.label}{c.date ? ` · ${day(c.date)}` : ''}</span>
      <span className="font-serif text-[44px] sm:text-[56px] leading-none mt-auto tabular-nums">{`${c.forCount ?? 0}–${c.againstCount ?? 0}`}</span>
      <span className="text-[14px] mt-2">
        <span className="font-bold">{adopted ? 'Adoptată' : 'Respinsă'}</span>
        {c.rejection ? ' · vot pe respingere' : ' · pentru, împotrivă'}
      </span>
    </Tile>
  )
}

export function LawTiles({ chambers, president, initiators }: {
  chambers: ChamberTile[]
  president: { status: PresidentState; date: string | null }
  initiators: { type: string | null; count: number }
}) {
  const p = president
  const pres = p.status === 'promulgat' ? { bg: BLUE, big: 'Promulgată', small: p.date ? day(p.date) : 'semnată de Președinte' }
    : p.status === 'retrimis' ? { bg: RED, big: 'Retrimisă', small: 'înapoi la Parlament' }
    : p.status === 'sesizat_ccr' ? { bg: AMBER, big: 'La CCR', small: 'Președintele a sesizat Curtea' }
    : p.status === 'asteapta' ? { bg: AMBER, big: 'Așteaptă', small: 'a trecut de Parlament' }
    : p.status === 'nu_ajunge' ? { bg: GREY, big: 'Nu ajunge', small: 'legea a fost respinsă' }
    : { bg: GREY, big: 'Încă nu', small: 'după votul ambelor camere' }
  const ini = initiators.type === 'guvern' ? { big: 'Guvernul', small: 'proiect de lege' }
    : initiators.type === 'cetateni' ? { big: 'Cetățeni', small: 'inițiativă cetățenească' }
    : initiators.type === 'parlamentari' && initiators.count > 0 ? { big: String(initiators.count), small: initiators.count === 1 ? 'parlamentar' : 'parlamentari' }
    : null
  return (
    <div className={`grid grid-cols-2 ${ini ? 'lg:grid-cols-4' : 'lg:grid-cols-3'} gap-[2px]`}>
      {chambers.map(c => <ChamberTileView key={c.label} c={c} />)}
      <Tile bg={pres.bg}>
        <span className="text-[13px] font-semibold">Președinte</span>
        <span className="font-serif text-[30px] sm:text-[34px] leading-none mt-auto">{pres.big}</span>
        <span className="text-[13px] font-semibold mt-2">{pres.small}</span>
      </Tile>
      {ini && (
        <Tile bg={INK} href="#initiatori">
          <span className="text-[13px] font-semibold">Inițiatori</span>
          <span className={`font-serif ${ini.big.length > 4 ? 'text-[30px] sm:text-[34px]' : 'text-[44px] sm:text-[56px]'} leading-none mt-auto tabular-nums`}>{ini.big}</span>
          <span className="text-[13px] font-semibold mt-2">{ini.small}</span>
        </Tile>
      )}
    </div>
  )
}
