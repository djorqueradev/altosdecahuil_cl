import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { IconExternal } from '@/components/icons'
import { SiteHeader } from '@/components/site-header'
import { guide, mapsUrl, type GuidePlace } from '@/lib/guide'

export const metadata: Metadata = {
  title: 'Guía del lugar',
  description: 'Qué hacer y dónde comer cerca de Altos de Cahuil: salinas, laguna de Cáhuil, Punta de Lobos y más.',
}

// Bloques de color de la marca (madera, mar, crepúsculo) para los lugares sin foto propia.
const BLOCKS = ['#A55F2E', '#2F4A60', '#5E5A86']

function Tag({ children }: { children: string }) {
  return (
    <span className="rounded-full bg-ink/75 px-3 py-1.5 text-[11px] font-bold uppercase tracking-[2px] text-amber backdrop-blur">{children}</span>
  )
}

function Credit({ p }: { p: GuidePlace }) {
  if (!p.credit) return null
  return (
    <a
      href={p.credit.url}
      target="_blank"
      rel="noreferrer"
      className="absolute bottom-2 right-2 rounded-md bg-ink/60 px-2 py-1 text-[10px] leading-none text-cream/80 backdrop-blur hover:text-cream"
    >
      Foto: {p.credit.author} · {p.credit.license}
    </a>
  )
}

function MapsButton({ p, label = 'Cómo llegar' }: { p: GuidePlace; label?: string }) {
  return (
    <a
      href={mapsUrl(p)}
      target="_blank"
      rel="noreferrer"
      className="fx-ghost inline-flex min-h-11 items-center gap-2 self-start rounded-full border border-amber/50 px-5 text-sm font-semibold text-amber"
    >
      {label} <IconExternal size={14} />
      <span className="sr-only">(se abre Google Maps)</span>
    </a>
  )
}

function Photo({ p, sizes, className }: { p: GuidePlace; sizes: string; className: string }) {
  return (
    <div className={`relative overflow-hidden ${className}`}>
      <Image src={p.photo!} alt={p.name} fill sizes={sizes} className="object-cover transition-transform duration-700 group-hover:scale-[1.04]" />
      <div className="absolute left-3 top-3"><Tag>{p.tag}</Tag></div>
      <Credit p={p} />
    </div>
  )
}

function FeatureCard({ p }: { p: GuidePlace }) {
  return (
    <article className="group grid overflow-hidden rounded-[22px] border border-line bg-surface md:grid-cols-[1.45fr_1fr]">
      <Photo p={p} sizes="(min-width: 768px) 60vw, 100vw" className="h-[260px] md:h-[420px]" />
      <div className="flex flex-col justify-center gap-4 p-7 md:p-10">
        <h4 className="font-display text-[clamp(34px,3.4vw,46px)] font-medium leading-none">{p.name}</h4>
        <p className="text-[16px] leading-relaxed text-sub">{p.text}</p>
        <MapsButton p={p} />
      </div>
    </article>
  )
}

function PhotoCard({ p }: { p: GuidePlace }) {
  return (
    <article className="group flex flex-col overflow-hidden rounded-[20px] border border-line bg-surface">
      <Photo p={p} sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw" className="aspect-[4/3]" />
      <div className="flex flex-1 flex-col gap-3 p-6">
        <h4 className="font-display text-[28px] font-medium leading-tight">{p.name}</h4>
        <p className="flex-1 text-[15px] leading-relaxed text-sub">{p.text}</p>
        <MapsButton p={p} />
      </div>
    </article>
  )
}

function FoodCard({ p, i }: { p: GuidePlace; i: number }) {
  return (
    <article className="flex flex-col overflow-hidden rounded-[20px] border border-line bg-surface">
      <div className="flex min-h-[170px] flex-col justify-between p-6" style={{ background: BLOCKS[i % BLOCKS.length] }}>
        <span className="self-start rounded-full bg-ink/25 px-3 py-1.5 text-[11px] font-bold uppercase tracking-[2px] text-cream">{p.tag}</span>
        <h4 className="font-display text-[32px] font-medium leading-none text-cream">{p.name}</h4>
      </div>
      <div className="flex flex-1 flex-col gap-3 p-6">
        <p className="flex-1 text-[15px] leading-relaxed text-sub">{p.text}</p>
        {p.hours && <p className="rounded-xl bg-ink px-4 py-3 text-[13px] text-sand">{p.hours}</p>}
        <MapsButton p={p} label="Ver en Google Maps" />
      </div>
    </article>
  )
}

export default function GuidePage() {
  return (
    <>
      <section className="relative flex min-h-[540px] flex-col overflow-hidden md:min-h-[640px]">
        <Image src="/fotos/dusk_sea.jpg" alt="" aria-hidden fill priority sizes="100vw" className="object-cover" />
        <div aria-hidden="true" className="absolute inset-0 bg-[linear-gradient(180deg,rgba(18,16,14,.55)_0%,rgba(18,16,14,.2)_45%,rgba(18,16,14,.95)_100%)]" />
        <SiteHeader overlay />
        <div className="relative mx-auto mt-auto w-full max-w-[1440px] px-5 pb-14 pt-40 md:px-[5%]">
          <p className="fx-up fx-d1 mb-[18px] text-[13px] font-semibold uppercase tracking-[5px] text-amber">Cáhuil · Pichilemu</p>
          <h1 className="fx-up fx-d2 font-display text-[clamp(52px,6.6vw,96px)] font-medium leading-[0.95]">Guía del lugar</h1>
          <p className="fx-up fx-d3 mt-6 max-w-[580px] text-[18px] leading-relaxed text-sand">
            Lo que nos gusta recomendar a quienes se quedan con nosotros: qué hacer y dónde comer cerca de las cabañas.
          </p>
          <nav aria-label="Secciones de la guía" className="fx-up fx-d3 mt-8 flex flex-wrap gap-3">
            {guide.map((s) => (
              <a key={s.id} href={`#${s.id}`} className="fx-ghost inline-flex min-h-11 items-center gap-2.5 rounded-full border border-cream/35 bg-ink/40 px-5 text-sm font-semibold backdrop-blur">
                {s.title}
                <span className="rounded-full bg-amber px-2 py-0.5 text-[11px] font-bold text-amber-ink">{s.groups.reduce((n, g) => n + g.places.length, 0)}</span>
              </a>
            ))}
          </nav>
        </div>
      </section>

      <main className="mx-auto flex max-w-[1440px] flex-col gap-24 px-5 pb-28 pt-16 md:px-[5%]">
        {guide.map((s, si) => (
          <section key={s.id} id={s.id} aria-labelledby={`${s.id}-t`} className="scroll-mt-8">
            <header className="mb-10 grid gap-4 border-b border-line pb-8 md:grid-cols-[auto_1fr_auto] md:items-end md:gap-8">
              <span aria-hidden="true" className="font-display text-[64px] leading-none text-amber/80">0{si + 1}</span>
              <h2 id={`${s.id}-t`} className="font-display text-[clamp(40px,4.4vw,60px)] font-medium leading-none">{s.title}</h2>
              <p className="max-w-[440px] text-[16px] leading-relaxed text-sub">{s.intro}</p>
            </header>

            <div className="flex flex-col gap-14">
              {s.groups.map((g) => {
                const food = s.id === 'donde-comer'
                const [first, ...rest] = g.places
                const cols = rest.length % 3 === 0 ? 'lg:grid-cols-3' : 'lg:grid-cols-2'
                return (
                  <div key={g.title} className="flex flex-col gap-6">
                    <h3 className="flex items-center gap-4 text-[13px] font-semibold uppercase tracking-[4px] text-muted">
                      {g.title}
                      <span aria-hidden="true" className="h-px flex-1 bg-line" />
                    </h3>
                    {food ? (
                      <div className="grid gap-6 md:grid-cols-3">
                        {g.places.map((p, i) => <FoodCard key={p.name} p={p} i={i} />)}
                      </div>
                    ) : (
                      <>
                        {first.photo ? <FeatureCard p={first} /> : <PhotoCard p={first} />}
                        <div className={`grid gap-6 sm:grid-cols-2 ${cols}`}>
                          {rest.map((p) => (p.photo ? <PhotoCard key={p.name} p={p} /> : null))}
                        </div>
                      </>
                    )}
                  </div>
                )
              })}
            </div>
          </section>
        ))}

        <section className="relative overflow-hidden rounded-[24px] border border-line">
          <Image src="/fotos/two_cabins.jpg" alt="Las dos cabañas de Altos de Cahuil" fill sizes="100vw" className="object-cover" />
          <div aria-hidden="true" className="absolute inset-0 bg-ink/70" />
          <div className="relative flex flex-col items-center gap-5 px-6 py-16 text-center">
            <h2 className="font-display text-[clamp(34px,3.8vw,50px)] font-medium leading-tight">¿Te quedas con nosotros?</h2>
            <p className="max-w-[520px] text-[17px] leading-relaxed text-sand">Dos cabañas en lo alto de Cáhuil, a minutos de todo lo de esta guía.</p>
            <Link href="/cabanas" className="fx-btn rounded-full bg-amber px-8 py-4 font-bold text-amber-ink">Ver disponibilidad</Link>
          </div>
        </section>

        <p className="-mt-16 text-center text-xs text-muted">
          Algunas fotos son de Wikimedia Commons; su autor y licencia aparecen sobre cada una.
        </p>
      </main>
    </>
  )
}
