import { ImageResponse } from 'next/og'
import { VoteStory, type VoteStoryData } from '@/components/cards/vote-story'
import { mapVoteToCard } from '@/lib/votecard'
import { getCardFonts } from '@/lib/og-fonts'
import { countNoun, isUuid, plainSummary } from '@/lib/utils'
import { activeSeats, activeSeatsByParty } from '@/lib/seats'
import { withEdgeCache } from '@/lib/og-edge-cache'
import { nextAfterVote } from '@/lib/next-step'
import { voteThreshold } from '@/lib/threshold'

// 1080×1920 native story for one final vote: /api/og/votestory?vote=<vote_id>.
// Designed for 9:16 (not a 4:5 card in the story frame), so auto_post posts it
// as-is. Headline = the short AI headline, else the final-text explainer's title.

const U = process.env.NEXT_PUBLIC_SUPABASE_URL!
const K = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
const SB = { apikey: K, Authorization: `Bearer ${K}` }

const get = (path: string) => fetch(`${U}/rest/v1/${path}`, { headers: SB }).then(r => r.json()).catch(() => null)

// A rejected bill with more «pentru» than «împotrivă» reads as a mistake: adoption
// needs a majority of those present (ordinary law) or of all members (organic law),
// so abstentions count against. Say which bar it missed.
function thresholdLine(
  vote: { outcome: string | null; for_count: number; against_count: number | null; present_count: number | null; chamber: string },
  rejection: boolean | undefined, seats: number,
): string | null {
  if (vote.outcome !== 'respins' || rejection || vote.against_count == null || vote.for_count <= vote.against_count) return null
  const who = (n: number) => `${n} ${vote.chamber === 'senate' ? countNoun(n, 'senator', 'senatori') : countNoun(n, 'deputat', 'deputați')}`
  const present = vote.present_count ?? 0
  const ordinary = Math.floor(present / 2) + 1
  if (present > 0 && vote.for_count < ordinary)
    return `Mai multe voturi pentru decât împotrivă, dar sub pragul de ${ordinary}: majoritatea celor ${who(present)} prezenți. Abținerile nu ajută la adoptare.`
  if (seats > 0)
    return `Mai multe voturi pentru decât împotrivă, dar e lege organică: trebuiau ${Math.floor(seats / 2) + 1} de voturi din ${who(seats)}.`
  return null
}

async function render(request: Request): Promise<Response> {
  const idParam = new URL(request.url).searchParams.get('vote')
  const id = isUuid(idParam) ? idParam : null
  if (!id) return new Response('vote id required', { status: 400 })
  const vote = (await get(`votes?id=eq.${id}&select=*,laws(*)&limit=1`))?.[0]
  if (!vote?.laws) return new Response('Not found', { status: 404 })

  const chamber = vote.chamber as 'senate' | 'deputies'
  const [breakdown, seats, seatsByParty, lawStatus, threshold] = await Promise.all([
    get(`party_vote_breakdown?vote_id=eq.${id}&select=party_abbr,vote_choice,count`),
    activeSeats(chamber),
    activeSeatsByParty(chamber),
    get(`law_status?law_id=eq.${vote.law_id}&select=presidential_status,senate_outcome,camera_outcome&limit=1`),
    activeSeatsByParty(chamber).then(sp => voteThreshold(vote.law_id, id, chamber === 'senate' ? 'senate' : 'camera', sp)),
  ])
  const card = mapVoteToCard(vote, breakdown ?? [], seats, seatsByParty)
  const law = vote.laws as { headline: string | null; summary: string | null; explainer: { titlu?: string; rezumat?: string } | null }
  const data: VoteStoryData = {
    chamberName: chamber === 'senate' ? 'Senat' : 'Camera Deputaților',
    dateLabel: card.dateLabel ?? '',
    lawCode: card.lawCode,
    headline: law.headline ?? law.explainer?.titlu ?? null,
    lawTitle: card.lawTitle,
    summary: law.explainer?.rezumat ?? (law.summary ? plainSummary(law.summary) : null),
    result: card.result,
    votesFor: card.votesFor,
    votesAgainst: card.votesAgainst,
    votesAbstain: card.votesAbstain,
    votesNotVoted: card.votesNotVoted,
    votesAbsent: card.votesAbsent,
    parties: card.parties,
    rejection: card.rejection,
    thresholdLine: thresholdLine(vote, card.rejection, seats),
    nextLine: nextAfterVote(vote, lawStatus?.[0] ?? null, card.lawCode),
    threshold,
  }

  const fonts = await getCardFonts()
  return new ImageResponse(
    (
      <div style={{ display: 'flex', width: 1080, height: 1920 }}>
        <VoteStory data={data} />
      </div>
    ),
    { width: 1080, height: 1920, fonts },
  )
}

export async function GET(request: Request) {
  return withEdgeCache(request, () => render(request))
}
