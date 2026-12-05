import Link from 'next/link'
import { inkOnWhite } from '@/lib/utils'

interface Props {
  abbreviation: string
  color?: string | null
  size?: 'sm' | 'md'
  noLink?: boolean
}

export function PartyBadge({ abbreviation, color, size = 'sm', noLink }: Props) {
  // the party in its own colour as text, no box (visual cleanup 2026-12-05)
  const fg = inkOnWhite(color ?? '#6E7480')
  const cls = `inline-flex items-center font-bold ${size === 'sm' ? 'text-xs' : 'text-sm'}`
  if (noLink) {
    return (
      <span className={cls} style={{ color: fg }}>
        {abbreviation}
      </span>
    )
  }
  return (
    <Link
      href={`/partide/${abbreviation}`}
      className={`${cls} hover:opacity-75 transition-opacity`}
      style={{ color: fg }}
    >
      {abbreviation}
    </Link>
  )
}
