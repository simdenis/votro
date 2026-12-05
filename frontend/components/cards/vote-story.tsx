import { computeArcDots, type PartyVote } from './vote-card'
import { C, F, Lockup, clip, seat, voteLabel } from './kit'

// 1080×1920 story for one final vote, design 08-A (owner pick 2026-12-04):
// the feed vote slide's language on a white story. Short title, a large
// hemicycle, the outcome with all three counts, then the adoption threshold
// as a bar (votes for vs the base, black mark at the threshold).

export interface VoteStoryData {
  /** «Senat» / «Camera Deputaților» */
  chamberName: string
  dateLabel: string            // "5 octombrie 2026"
  lawCode: string
  /** laws.headline — falls back to the official title */
  headline: string | null
  lawTitle: string
  /** what the law does, 2–3 sentences (the explainer's rezumat, else the AI summary) */
  summary?: string | null
  result: 'ADOPTAT' | 'RESPINS'
  votesFor: number
  votesAgainst: number
  votesAbstain: number
  votesNotVoted: number
  votesAbsent: number
  parties: PartyVote[]
  /** vote on a rejection report: «pentru» = for rejecting the bill */
  rejection?: boolean
  /** rejected with more «pentru» than «împotrivă»: why it still failed */
  thresholdLine?: string | null
  /** one plain sentence: «Urmează Camera Deputaților.» / «Merge la Președinte pentru promulgare.» */
  nextLine?: string | null
  /** «Prag: 68 de voturi din 134 de senatori · lege organică» + its bar; null when law_kind is unknown */
  threshold?: { text: string; bar: { need: number; base: number; votesFor: number } } | null
}

function headlineSize(len: number): number {
  if (len <= 40) return 92
  if (len <= 64) return 80
  if (len <= 90) return 68
  return 58
}

export function VoteStory({ data }: { data: VoteStoryData }) {
  const adopted = data.result === 'ADOPTAT'
  const headline = data.headline?.trim() || clip(data.lawTitle, 90)
  const dots = computeArcDots(data.votesFor, data.votesAgainst, data.votesAbstain, data.votesNotVoted, data.votesAbsent)
  const tally = [
    { n: data.votesFor, label: data.rejection ? 'pentru respingere' : 'pentru', color: C.forDark },
    { n: data.votesAgainst, label: data.rejection ? 'împotriva respingerii' : 'împotrivă', color: C.againstDark },
    { n: data.votesAbstain, label: voteLabel('abstain', data.votesAbstain), color: C.abstainDark },
    // the rest of the chamber too (owner, 2026-12-05): who didn't vote and who wasn't there
    ...(data.votesNotVoted > 0 ? [{ n: data.votesNotVoted, label: voteLabel('notVoted', data.votesNotVoted), color: C.ink }] : []),
    { n: data.votesAbsent, label: voteLabel('absent', data.votesAbsent), color: C.ink },
  ]
  const big = tally.length <= 4 ? 76 : 64
  // a vote on a rejection report inverts «pentru»: no adoption bar there
  const th = data.rejection ? null : data.threshold ?? null
  const W = 936

  return (
    <div style={{ width: 1080, height: 1920, display: 'flex', flexDirection: 'column', background: C.bg, color: C.ink, fontFamily: F.sans, padding: '96px 72px 90px' }}>
      <div style={{ display: 'flex', justifyContent: 'center', flexShrink: 0 }}><Lockup size={44} /></div>

      <div style={{ display: 'flex', fontFamily: F.mono, fontSize: 30, color: C.ink, marginTop: 110 }}>
        {`${data.lawCode} · ${data.chamberName} · ${data.dateLabel}`}
      </div>
      <div style={{ fontFamily: F.display, fontSize: headlineSize(headline.length), lineHeight: 1.06, color: C.ink, marginTop: 24, flexShrink: 0 }}>{headline}</div>

      <div style={{ display: 'flex', flexGrow: 1, minHeight: 40 }} />

      <div style={{ display: 'flex', justifyContent: 'center', flexShrink: 0 }}>
        <svg width={W} height={Math.round(W * 308 / 952)} viewBox="0 0 952 308">
          {dots.map((d, i) => seat(d, 6.5, i))}
        </svg>
      </div>

      <div style={{ display: 'flex', fontFamily: F.display, fontSize: 120, lineHeight: 0.95, color: adopted ? C.forDark : C.againstDark, marginTop: 56, flexShrink: 0 }}>
        {adopted ? 'Adoptată' : 'Respinsă'}
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 34, flexShrink: 0 }}>
        {tally.map(t => (
          <div key={t.label} style={{ display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', fontFamily: F.display, fontSize: big, lineHeight: 1, color: t.color }}>{`${t.n}`}</div>
            <div style={{ display: 'flex', fontSize: 28, color: C.ink, marginTop: 8, maxWidth: 220 }}>{t.label}</div>
          </div>
        ))}
      </div>

      {th ? (() => {
        const { need, base, votesFor } = th.bar
        const IN = W - 6 // inside the 3px border
        const fx = Math.min(IN, Math.round((votesFor / base) * IN))
        const nx = Math.min(W - 4, Math.round((need / base) * W))
        return (
          <div style={{ display: 'flex', flexDirection: 'column', marginTop: 56, flexShrink: 0 }}>
            <div style={{ display: 'flex', position: 'relative', width: W, height: 34, borderWidth: 3, borderStyle: 'solid', borderColor: C.ink }}>
              <div style={{ display: 'flex', width: fx, height: 28, background: votesFor >= need ? C.for : C.against }} />
              <div style={{ display: 'flex', position: 'absolute', left: nx, top: -18, width: 6, height: 64, background: C.ink }} />
            </div>
            <div style={{ display: 'flex', fontSize: 32, color: C.ink, marginTop: 26 }}>{th.text}</div>
          </div>
        )
      })() : null}

      {data.thresholdLine ? (
        <div style={{ display: 'flex', fontSize: 30, lineHeight: 1.35, color: C.ink, marginTop: 18, flexShrink: 0 }}>{data.thresholdLine}</div>
      ) : null}

      <div style={{ display: 'flex', flexGrow: 1, minHeight: 40 }} />

      {data.nextLine ? (
        <div style={{ display: 'flex', fontSize: 34, lineHeight: 1.3, color: C.ink, flexShrink: 0 }}>{data.nextLine}</div>
      ) : null}

      <div style={{ display: 'flex', justifyContent: 'center', fontFamily: F.mono, fontSize: 28, color: C.ink, marginTop: 44, flexShrink: 0 }}>
        la-butoane.ro
      </div>
    </div>
  )
}
