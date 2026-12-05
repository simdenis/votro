import type { Metadata } from 'next'
import { pageMeta } from '@/lib/og-preview'
import { SectionNav, DESPRE_SECTIONS } from '@/components/section-nav'
import { Feedback } from '@/components/feedback'

export const metadata: Metadata = {
  title: 'Contribuie',
  description: 'Susține LaButoane și ajută-ne să menținem transparența parlamentară din România.',
  ...pageMeta('contribuie', 'Contribuie | LaButoane', 'Susține LaButoane și ajută-ne să menținem transparența parlamentară din România.'),
}

export default function ContribuiePage() {
  return (
    <div className="max-w-2xl space-y-10">
      <SectionNav items={DESPRE_SECTIONS} />
      <h1 className="font-serif text-[30px] sm:text-[40px] font-normal tracking-[-0.01em] leading-[1.05] text-foreground">Contribuie</h1>

      <section className="space-y-4">
        <p className="text-foreground leading-relaxed">
          LaButoane este un proiect independent, fără publicitate și fără finanțare instituțională.
          Dacă îți este util, poți susține dezvoltarea lui continuă.
        </p>
        <a
          href="https://www.patreon.com/c/labutoane"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 rounded-md bg-white px-4 py-2 text-sm font-semibold text-black border border-rim transition-opacity hover:opacity-90"
        >
          Susține pe Patreon
        </a>
      </section>

      <section className="space-y-3">
        <h2 className="font-serif text-[20px] font-normal text-foreground border-b-2 border-sidebar pb-[5px]">Propune funcționalități</h2>
        <p className="text-foreground leading-relaxed text-sm">
          Ai o idee sau un feedback? Spune-ne. Cele mai cerute ajung în roadmap.
        </p>
        <Feedback variant="button" label="Trimite o sugestie" />
      </section>

      <section className="space-y-3 border-t border-rim pt-6">
        <h2 className="font-serif text-[20px] font-normal text-foreground border-b-2 border-sidebar pb-[5px]">Susținători</h2>
        <p className="text-sm text-muted">
          Primii susținători vor apărea aici.
        </p>
      </section>
    </div>
  )
}
