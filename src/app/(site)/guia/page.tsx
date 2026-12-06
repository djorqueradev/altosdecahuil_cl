import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { IconExternal } from '@/components/icons'
import { SiteHeader } from '@/components/site-header'
import { guide, mapsUrl } from '@/lib/guide'

export const metadata: Metadata = {
  title: 'Guía del lugar',
  description: 'Qué hacer y dónde comer cerca de Altos de Cahuil: salinas, laguna de Cáhuil, Punta de Lobos y más.',
}

export default function GuidePage() {
  return (
    <>
      <section className="relative flex min-h-[520px] flex-col overflow-hidden md:min-h-[620px]">
        <Image src="/fotos/hero_lobos.jpg" alt="" aria-hidden fill priority sizes="100vw" className="object-cover" />
        <div aria-hidden="true" className="absolute inset-0 bg-[linear-gradient(180deg,rgba(18,16,14,.55)_0%,rgba(18,16,14,.25)_45%,rgba(18,16,14,.92)_100%)]" />
        <SiteHeader overlay />
        <div className="relative mx-auto mt-auto w-full max-w-[1440px] px-5 pb-14 pt-40 md:px-[5%]">
          <p className="fx-up fx-d1 mb-[18px] text-[13px] font-semibold uppercase tracking-[5px] text-amber">Cáhuil · Pichilemu</p>
          <h1 className="fx-up fx-d2 font-display text-[clamp(50px,6.4vw,92px)] font-medium leading-[0.95]">Guía del lugar</h1>
          <p className="fx-up fx-d3 mt-6 max-w-[580px] text-[18px] leading-relaxed text-sand">
            Lo que nos gusta recomendar a quienes se quedan con nosotros: qué hacer y dónde comer cerca de las cabañas.
          </p>
          <nav aria-label="Secciones de la guía" className="fx-up fx-d3 mt-8 flex flex-wrap gap-3">
            {guide.map((s) => (
              <a key={s.id} href={`#${s.id}`} className="fx-ghost rounded-full border border-cream/35 bg-ink/30 px-5 py-2.5 text-sm font-semibold backdrop-blur">
                {s.title}
              </a>
            ))}
          </nav>
        </div>
      </section>

      <main className="mx-auto flex max-w-[1440px] flex-col gap-20 px-5 pb-28 pt-16 md:px-[5%]">
        {guide.map((s) => (
          <section key={s.id} id={s.id} aria-labelledby={`${s.id}-t`} className="scroll-mt-8">
            <div className="mb-8 flex flex-wrap items-end justify-between gap-4 border-b border-line pb-6">
              <h2 id={`${s.id}-t`} className="font-display text-[clamp(38px,4vw,54px)] font-medium leading-none">{s.title}</h2>
              <p className="max-w-[520px] text-[16px] leading-relaxed text-sub">{s.intro}</p>
            </div>
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,320px),1fr))] gap-5">
              {s.places.map((p) => (
                <li key={p.name} className="fx-tile flex flex-col rounded-2xl border border-line bg-surface p-6">
                  <p className="text-[11px] font-bold uppercase tracking-[2.5px] text-amber">{p.tag}</p>
                  <h3 className="mt-2 font-display text-[28px] font-medium leading-tight">{p.name}</h3>
                  <p className="mt-3 flex-1 text-[15px] leading-relaxed text-sub">{p.text}</p>
                  {p.hours && <p className="mt-3 text-[13px] text-muted">{p.hours}</p>}
                  <a
                    href={mapsUrl(p)}
                    target="_blank"
                    rel="noreferrer"
                    className="fx-link mt-5 inline-flex items-center gap-2 self-start text-sm font-semibold text-amber"
                  >
                    Cómo llegar <IconExternal size={14} />
                    <span className="sr-only">(se abre Google Maps)</span>
                  </a>
                </li>
              ))}
            </ul>
          </section>
        ))}

        <section className="flex flex-col items-center gap-5 rounded-[22px] border border-line bg-surface px-6 py-12 text-center">
          <h2 className="font-display text-[clamp(32px,3.6vw,46px)] font-medium leading-tight">¿Te quedas con nosotros?</h2>
          <p className="max-w-[520px] text-[16px] leading-relaxed text-sub">Dos cabañas en lo alto de Cáhuil, a minutos de todo lo de esta guía.</p>
          <Link href="/cabanas" className="fx-btn rounded-full bg-amber px-8 py-4 font-bold text-amber-ink">Ver disponibilidad</Link>
        </section>
      </main>
    </>
  )
}
