import { countNoun } from '@/lib/utils'
import { daysLeft } from '@/lib/deadline'

export { daysLeft }

export function DeadlineBadge({ deadline, size = 'sm' }: { deadline: string; size?: 'sm' | 'lg' }) {
  const d = daysLeft(deadline)
  // plain coloured text, no box (visual cleanup 2026-12-05)
  const cls = size === 'lg' ? 'inline-flex text-[17px] font-bold' : 'inline-flex text-[13px] font-bold'
  if (d < 0) {
    return <span className={`${cls} text-muted`}>termen depășit</span>
  }
  const urgent = d <= 10
  return (
    <span className={cls} style={{ color: urgent ? 'var(--color-against-dark)' : 'var(--text)' }}>
      {d === 0 ? 'azi' : `${d} ${countNoun(d, 'zi', 'zile')}`}
    </span>
  )
}
