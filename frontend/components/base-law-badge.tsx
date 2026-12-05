import { detectBaseLaws } from '@/lib/base-laws'

export function BaseLawBadges({ title }: { title: string }) {
  const laws = detectBaseLaws(title)
  if (!laws.length) return null
  return (
    <>
      {laws.map(l => (
        <span
          key={l.code}
          title={l.name}
          className="text-xs font-semibold text-[var(--info-dark)] whitespace-nowrap"
        >
          {l.short}
        </span>
      ))}
    </>
  )
}
