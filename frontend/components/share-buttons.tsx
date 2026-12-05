'use client'

import { useEffect, useRef, useState } from 'react'

interface ShareButtonsProps {
  url: string
  /** the sentence that goes with the link, ending with the url (X, WhatsApp, the share sheet) */
  tweet: string
  title?: string
}

const BTN = 'text-xs text-muted border border-rim rounded px-3 py-1.5 hover:text-foreground hover:border-foreground transition-colors'

/** Standard share: the OS share sheet where the browser has one (phones: WhatsApp,
 *  Instagram, Messenger… whatever is installed), otherwise copy link + the usual
 *  networks. The link's og image travels with it as the preview. */
export function ShareButtons({ url, tweet, title }: ShareButtonsProps) {
  const [copied, setCopied] = useState(false)
  const [native, setNative] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => { setNative(typeof navigator !== 'undefined' && typeof navigator.share === 'function') }, [])

  function copy() {
    navigator.clipboard.writeText(url).then(() => {
      setCopied(true)
      clearTimeout(timer.current)
      timer.current = setTimeout(() => setCopied(false), 2000)
    }).catch(() => {})
  }

  function share() {
    // the sheet appends the url itself: drop it from the text so it isn't there twice
    navigator.share({ title, text: tweet.replace(url, '').trim(), url }).catch(() => {})
  }

  const enc = encodeURIComponent
  const links = [
    ['WhatsApp', `https://wa.me/?text=${enc(tweet.includes(url) ? tweet : `${tweet} ${url}`)}`],
    ['Facebook', `https://www.facebook.com/sharer/sharer.php?u=${enc(url)}`],
    ['X', `https://twitter.com/intent/tweet?text=${enc(tweet.includes(url) ? tweet : `${tweet} ${url}`)}`],
  ] as const

  return (
    <div className="flex items-center gap-3 flex-wrap">
      {native && (
        <button onClick={share} className="text-xs font-semibold text-foreground border border-foreground rounded px-3 py-1.5 hover:opacity-70 transition-opacity">
          Distribuie
        </button>
      )}
      <button onClick={copy} className={BTN}>{copied ? 'Copiat ✓' : 'Copiază link'}</button>
      {!native && links.map(([label, href]) => (
        <a key={label} href={href} target="_blank" rel="noopener noreferrer" className={BTN}>{label}</a>
      ))}
    </div>
  )
}
