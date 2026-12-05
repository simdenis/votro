'use client'

import { useEffect, useRef, useState } from 'react'

interface ShareButtonsProps {
  url: string
  /** the sentence that goes with the link, ending with the url (X, WhatsApp, the share sheet) */
  tweet: string
  title?: string
  /** a ready-made card image (same-origin og route) people can post themselves */
  card?: { src: string; filename: string }
  /** several cards to pick from (law page): «Distribuie cardul» opens a picker with previews */
  cards?: { src: string; filename: string; label: string }[]
  /** header use: only the card button and «Copiază link» */
  compact?: boolean
}

const BTN = 'text-xs text-muted border border-rim rounded px-3 py-1.5 hover:text-foreground hover:border-foreground transition-colors'
const MAIN = 'text-xs font-semibold text-foreground border border-foreground rounded px-3 py-1.5 hover:opacity-70 transition-opacity disabled:opacity-50'

/** Standard share. Phones: the OS share sheet — with the card image attached when
 *  the browser can share files, so it goes straight to an Instagram/Facebook story,
 *  WhatsApp, Messenger… Desktop: download the card, copy the link, the usual networks. */
export function ShareButtons({ url, tweet, card: single, cards, compact = false }: ShareButtonsProps) {
  const [open, setOpen] = useState(false)
  const card = single ?? cards?.[0]
  const [copied, setCopied] = useState(false)
  const [native, setNative] = useState(false)
  const [busy, setBusy] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const text = tweet.replace(url, '').trim()

  useEffect(() => { setNative(typeof navigator !== 'undefined' && typeof navigator.share === 'function') }, [])

  function copy() {
    navigator.clipboard.writeText(url).then(() => {
      setCopied(true)
      clearTimeout(timer.current)
      timer.current = setTimeout(() => setCopied(false), 2000)
    }).catch(() => {})
  }

  function download(blob: Blob, filename: string) {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = filename
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
  }

  async function shareCard(c = card) {
    if (!c) return
    const card = c
    setBusy(true)
    try {
      const blob = await fetch(card.src).then(r => { if (!r.ok) throw new Error(String(r.status)); return r.blob() })
      const file = new File([blob], card.filename, { type: blob.type || 'image/png' })
      if (native && navigator.canShare?.({ files: [file] })) {
        // the link rides in the text: some apps drop files when `url` is set.
        // No `title`: many apps paste title and text one after the other (double text)
        await navigator.share({ files: [file], text: `${text} ${url}` }).catch(() => {})
      } else {
        download(blob, card.filename)
      }
    } catch {
      window.open(card.src, '_blank', 'noopener')
    } finally {
      setBusy(false)
    }
  }

  const enc = encodeURIComponent
  const withUrl = tweet.includes(url) ? tweet : `${tweet} ${url}`
  const links = [
    ['WhatsApp', `https://wa.me/?text=${enc(withUrl)}`],
    ['Facebook', `https://www.facebook.com/sharer/sharer.php?u=${enc(url)}`],
    ['X', `https://twitter.com/intent/tweet?text=${enc(withUrl)}`],
  ] as const

  const many = (cards?.length ?? 0) > 1
  return (
    <div className="flex items-center gap-3 flex-wrap">
      {card && (
        <button onClick={() => (many ? setOpen(o => !o) : shareCard())} disabled={busy} className={MAIN} aria-expanded={many ? open : undefined}>
          {busy ? 'Se pregătește…' : native ? 'Distribuie cardul' : 'Descarcă cardul'}
        </button>
      )}
      {many && open && (
        <div className="basis-full flex gap-3 flex-wrap mt-1">
          {cards!.map(c => (
            <button key={c.src} onClick={() => shareCard(c)} disabled={busy} className="flex flex-col items-start gap-1.5 text-left group disabled:opacity-50">
              {/* previews load only once the picker is open: og renders are costly */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={c.src} alt={c.label} width={132} height={165} loading="lazy" className="w-[132px] h-[165px] object-cover border border-rim group-hover:border-foreground transition-colors bg-raised" />
              <span className="text-xs font-semibold text-foreground">{c.label}</span>
            </button>
          ))}
        </div>
      )}
      {native && !compact && (
        <button onClick={() => navigator.share({ text, url }).catch(() => {})} className={card ? BTN : MAIN}>
          Distribuie link
        </button>
      )}
      <button onClick={copy} className={BTN}>{copied ? 'Copiat ✓' : 'Copiază link'}</button>
      {!native && !compact && links.map(([label, href]) => (
        <a key={label} href={href} target="_blank" rel="noopener noreferrer" className={BTN}>{label}</a>
      ))}
    </div>
  )
}
