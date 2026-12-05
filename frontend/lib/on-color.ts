/** Text colour for a solid colour block: ink or white, whichever contrasts more
 *  (WCAG relative luminance). Used by the party tiles, party covers and the
 *  analize tiles. */
const INK = '#171A1F'

function lum(hex: string): number {
  const c = (hex.replace('#', '').match(/../g) ?? ['80', '80', '80']).map(h => parseInt(h, 16) / 255)
  const [r, g, b] = c.map(x => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

const ratio = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)

export function textOn(bg: string | null | undefined): string {
  const L = lum(bg || '#6E7480')
  return ratio(L, lum(INK)) >= ratio(L, 1) ? INK : '#FFFFFF'
}

/** A colour mixed toward white: k = 1 → the colour itself, k = 0 → white. */
export function tint(hex: string, k: number): string {
  const c = (hex.replace('#', '').match(/../g) ?? ['80', '80', '80']).map(h => parseInt(h, 16))
  return '#' + c.map(v => Math.round(255 + (v - 255) * k).toString(16).padStart(2, '0')).join('')
}
