import type { ProContra } from '@/components/cards/args-card'

/** «Pentru și împotrivă» — the sponsors' argument next to the objection from an
 *  official opinion (scraper/law_procon.py, laws.pro_contra). Same content as
 *  slide 2 of the Instagram carousel. No objection document → only «Pentru»,
 *  never vote counts dressed up as an argument. With an explainer above, the
 *  «ce face» and «pe cine» lines are already said there and are skipped. */

const VERDICT: Record<string, string> = { favorabil: 'favorabil', negativ: 'negativ' }

export function LawProContra({ pc, withExplainer, code }: { pc: ProContra; withExplainer: boolean; code: string }) {
  const avize = (pc.avize ?? []).filter(a => VERDICT[a.verdict])
  const c = pc.comisii
  const reportHref =
    `mailto:siminiucdenis@gmail.com?subject=${encodeURIComponent(`Eroare pentru/împotrivă — ${code}`)}` +
    `&body=${encodeURIComponent('Ce e greșit / imprecis:\n')}`

  return (
    <section aria-labelledby="pro-contra" className="border-t border-rim py-5">
      <div className="flex items-center gap-2 mb-3 flex-wrap">
        <h2 id="pro-contra" className="text-[11px] font-semibold text-muted">Pentru și împotrivă</h2>
        <span
          className="text-[9px] font-semibold text-muted bg-raised border border-rim rounded px-1.5 py-px"
          title="Rezumat generat automat din expunerea de motive și avizele oficiale. Poate conține erori — verifică sursa."
        >
          generat automat · poate conține erori
        </span>
      </div>

      {!withExplainer && (
        <>
          <p className="font-serif text-[21px] leading-snug text-foreground text-balance">{pc.titlu}</p>
          <p className="mt-2.5 text-[16px] leading-relaxed text-foreground max-w-[65ch]">{pc.ce_face}</p>
        </>
      )}

      <div className={`${withExplainer ? '' : 'mt-5 '}grid gap-x-8 gap-y-5 ${pc.contra ? 'sm:grid-cols-2' : ''}`}>
        <div className="border-l-[3px] border-adoptat pl-4">
          <p className="text-[11px] font-semibold text-adoptat uppercase tracking-[0.08em]">Pentru · inițiatorii</p>
          <p className="mt-1.5 text-[15px] leading-relaxed text-foreground max-w-[65ch]">{pc.pentru}</p>
        </div>
        {pc.contra && (
          <div className="border-l-[3px] border-respins pl-4">
            <p className="text-[11px] font-semibold text-respins uppercase tracking-[0.08em]">
              {`Împotrivă${pc.contra_sursa ? ` · ${pc.contra_sursa}` : ''}`}
            </p>
            <p className="mt-1.5 text-[15px] leading-relaxed text-foreground max-w-[65ch]">{pc.contra}</p>
          </div>
        )}
      </div>

      {!withExplainer && pc.pe_cine && (
        <p className="mt-5 text-[13px] text-muted max-w-[65ch]">
          <span className="font-semibold text-foreground">Afectează:</span> {pc.pe_cine}
        </p>
      )}

      {(avize.length > 0 || (c && (c.favorabil || c.negativ))) && (
        <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-muted">
          {avize.map(a => (
            <span key={a.organ}>
              {a.organ}:{' '}
              <span className={a.verdict === 'negativ' ? 'text-respins font-semibold' : 'text-foreground'}>{`aviz ${a.verdict}`}</span>
            </span>
          ))}
          {c && (c.favorabil || c.negativ) ? (
            <span>
              Comisii:{' '}
              <span className="text-foreground">
                {[c.favorabil ? `${c.favorabil} ${c.favorabil === 1 ? 'raport favorabil' : 'rapoarte favorabile'}` : '', c.negativ ? `${c.negativ} ${c.negativ === 1 ? 'negativ' : 'negative'}` : ''].filter(Boolean).join(', ')}
              </span>
            </span>
          ) : null}
        </div>
      )}

      <div className="mt-4 pt-3 border-t border-rim flex items-center gap-x-4 gap-y-1.5 flex-wrap text-[11px] text-faint">
        <a href={reportHref} className="hover:text-foreground underline underline-offset-2">Raportează o eroare</a>
        {pc.surse && pc.surse.length > 0 && <span>{`Surse: ${pc.surse.join(', ')}`}</span>}
      </div>
    </section>
  )
}
