import type { Config } from 'tailwindcss'

const config: Config = {
  content: [
    './app/**/*.{ts,tsx}',
    './components/**/*.{ts,tsx}',
  ],
  theme: {
    extend: {
      colors: {
        page:       'var(--bg)',
        surface:    'var(--surface)',
        raised:     'var(--raised)',
        rim:        'var(--rim)',
        foreground: 'var(--text)',
        muted:      'var(--muted)',
        faint:      'var(--faint)',
        sidebar:    'var(--sidebar-bg)',
        // Semantic vote colors — one token per meaning
        adoptat:    'var(--color-for)',
        respins:    'var(--color-against)',
        abstention: 'var(--color-abstention)',
        deviere:    'var(--color-deviation)',
        info:       'var(--info)',
        ink:        'var(--ink)',
      },
      fontFamily: {
        sans:  ['var(--font-sans)',  'system-ui', 'sans-serif'],
        serif: ['var(--font-serif)', 'Georgia', 'serif'],
        // codes/numbers: body sans with tabular figures (globals.css), no mono look
        mono:  ['var(--font-sans)', 'system-ui', 'sans-serif'],
      },
    },
    // square everywhere: no rounded corners, no pills (owner, 2026-12-05)
    borderRadius: { none: '0', sm: '0', DEFAULT: '0', md: '0', lg: '0', xl: '0', '2xl': '0', '3xl': '0', full: '0' },
  },
  plugins: [],
}

export default config
