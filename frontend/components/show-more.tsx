'use client'

import { Children, useState, type ReactNode } from 'react'

/** Owner rule (2026-12-05): no list shows more than 10 items at once.
 *  Every item stays in the HTML (crawlable links); past `limit` they're hidden by
 *  CSS (globals.css, [data-collapsed]) until «Arată toate». Works for lists,
 *  grids and tables: with as="table" the rows of its tbody are counted. */
export function ShowMore({
  as: Tag = 'div',
  className,
  limit = 10,
  count,
  label = 'Arată toate',
  children,
}: {
  as?: 'div' | 'ul' | 'ol' | 'table' | 'section'
  className?: string
  limit?: 8 | 9 | 10
  /** item count when children aren't the items themselves (tables) */
  count?: number
  label?: string
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const n = count ?? Children.count(children)
  const collapsible = n > limit
  return (
    <>
      <Tag className={className} data-collapsed={collapsible && !open ? String(limit) : undefined}>
        {children}
      </Tag>
      {collapsible && (
        <button
          type="button"
          onClick={() => setOpen(o => !o)}
          aria-expanded={open}
          className="mt-3 text-[14px] text-foreground underline underline-offset-4 hover:opacity-70"
        >
          {open ? 'Arată mai puțin' : `${label} (${n})`}
        </button>
      )}
    </>
  )
}
