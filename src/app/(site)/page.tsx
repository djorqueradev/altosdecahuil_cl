import Image from 'next/image'
import { ReviewsSection } from '@/components/listings'
import Link from 'next/link'
import { CabinPrice } from '@/components/cabin-price'
import { HeroVideo } from '@/components/hero-video'
import { IconCar, IconDeck, IconFire, IconKitchen } from '@/components/icons'
import { Reveal } from '@/components/reveal'
import { SearchBar } from '@/components/search-bar'
import { SiteHeader } from '@/components/site-header'
import { getCabins } from '@/lib/data'
import { todayInChile } from '@/lib/dates'
import { site } from '@/lib/site'
import { getSettings } from '@/lib/settings'
import { jsonLdHtml, lodgingJsonLd } from '@/lib/seo'

export const dynamic = 'force-dynamic'

const eyebrow = 'mb-5 text-[13px] font-semibold uppercase tracking-[5px] text-amber'
const h2 = 'font-display text-[44px] font-medium leading-[1.02] md:text-[64px]'

export default async function HomePage() {
  const [cabins, settings] = await Promise.all([getCabins(), getSettings()])
  const maxGuests = Math.max(2, ...cabins.map((c) => c.capacity))
  const pets = /^\s*(s[ií]|se aceptan|yes)/i.test(settings.pets_policy) ? true : /^\s*no\b/i.test(settings.pets_policy) ? false : null

  return (
    <main>
      <script type="application/ld+json" dangerouslySetInnerHTML={jsonLdHtml(lodgingJsonLd(cabins, { checkIn: settings.check_in_from, checkOut: settings.check_out_until, petsAllowed: pets }))} />
      {/* HERO */}
      <section className="relative flex min-h-[760px] flex-col overflow-hidden md:min-h-[900px]">
        <div className="fx-hero-img absolute inset-0">
          <Image
            src="/fotos/punta_de_lobos.jpg"
            alt="Los roqueríos de Punta de Lobos entre cactus y olas"
            fill
            priority
            sizes="(max-width: 640px) 240vw, (max-width: 1440px) 140vw, 100vw"
            className="object-cover object-[46%_50%] sm:object-[35%_50%] lg:object-left"
          />
          <HeroVideo src="/video/punta_de_lobos.mp4" mobileSrc="/video/punta_de_lobos_movil.mp4" className="object-cover object-[46%_50%] sm:object-[35%_50%] lg:object-left" />
        </div>
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-[linear-gradient(180deg,rgba(18,16,14,.55)_0%,rgba(18,16,14,.2)_35%,rgba(18,16,14,.35)_60%,rgba(18,16,14,.92)_100%)]"
        />
        <SiteHeader overlay />
        <div className="relative mx-auto mt-auto flex w-full max-w-[1440px] flex-col gap-10 px-5 pb-14 pt-40 md:px-[5%]">
          <div className="max-w-[860px]">
            <p className={`fx-up fx-d1 ${eyebrow} mb-[18px]`}>Cáhuil · pasado Punta de Lobos</p>
            <h1 className="fx-up fx-d2 font-display text-[clamp(54px,7.2vw,104px)] font-medium leading-[0.95] tracking-[-1px]">
              Donde el día
              <br />
              <em className="text-[#F5D2A8]">se despide</em> en el mar.
            </h1>
            <p className="fx-up fx-d3 mt-7 max-w-[560px] text-[19px] leading-relaxed text-sand">
              Dos cabañas de madera en lo alto de la costa de Cáhuil. Terraza, fogón y el Pacífico a pocos minutos.
            </p>
          </div>
          <SearchBar
            className="fx-up fx-d4"
            cabins={cabins.map((c) => ({ slug: c.slug, name: c.name }))}
            today={todayInChile()}
            maxGuests={maxGuests}
          />
        </div>
      </section>

      {/* EXPERIENCIA */}
      <section id="experiencia" className="mx-auto flex max-w-[1440px] scroll-mt-8 flex-wrap items-center gap-16 px-5 pb-28 pt-28 md:px-[5%] md:pt-36">
        <Reveal className="min-w-0 flex-[1_1_420px]">
          <p className={eyebrow}>La experiencia</p>
          <h2 className={h2}>Café en la terraza, fuego al atardecer y silencio de campo costero.</h2>
          <p className="mt-7 max-w-[520px] text-[17px] leading-[1.75] text-sub">
            Cada cabaña tiene cocina equipada, living, dormitorio y su propia terraza elevada. Afuera te espera el fogón con
            parrilla para las noches de verano.
          </p>
          <ul className="mt-12 grid max-w-[520px] grid-cols-2 gap-x-10 gap-y-7 text-[15px]">
            <li className="flex items-center gap-3.5"><IconFire className="text-amber" size={26} />Fogón y parrilla</li>
            <li className="flex items-center gap-3.5"><IconDeck className="text-amber" size={26} />Terraza privada</li>
            <li className="flex items-center gap-3.5"><IconKitchen className="text-amber" size={26} />Cocina equipada</li>
            <li className="flex items-center gap-3.5"><IconCar className="text-amber" size={26} />Estacionamiento</li>
          </ul>
        </Reveal>
        <Reveal delay={150} className="grid min-w-0 flex-[1_1_480px] grid-cols-2 gap-4">
          <div className="relative h-[380px] overflow-hidden rounded-md md:h-[520px]">
            <Image src="/fotos/fire.jpg" alt="Fogón encendido con parrilla" fill sizes="(max-width: 768px) 50vw, 25vw" className="fx-pop object-cover" />
          </div>
          <div className="flex flex-col gap-4 pt-10 md:pt-20">
            <div className="relative h-[200px] overflow-hidden rounded-md md:h-[300px]">
              <Image src="/fotos/breakfast.jpg" alt="Desayuno servido en mesa de madera al aire libre" fill sizes="(max-width: 768px) 50vw, 25vw" className="fx-pop object-cover" />
            </div>
            <div className="relative h-[150px] overflow-hidden rounded-md md:h-[220px]">
              <Image src="/fotos/coffee.jpg" alt="Taza de café en la terraza por la mañana" fill sizes="(max-width: 768px) 50vw, 25vw" className="fx-pop object-cover" />
            </div>
          </div>
        </Reveal>
      </section>

      {/* CABAÑAS */}
      <section id="cabanas" className="mx-auto max-w-[1440px] scroll-mt-8 px-5 pb-36 pt-10 md:px-[5%]">
        <Reveal className="mb-12 flex flex-wrap items-end justify-between gap-6">
          <h2 className={h2}>Nuestras cabañas</h2>
          <p className="max-w-[380px] text-[15px] text-muted">
            Dos cabañas independientes e iguales en todo. Tú eliges las fechas y te asignamos una.
          </p>
        </Reveal>
        <Reveal>
          <Link href="/cabanas" className="fx-card grid overflow-hidden rounded-[10px] bg-surface md:grid-cols-[1.35fr_1fr]">
            <div className="relative h-[320px] overflow-hidden md:h-[460px]">
              <Image src="/fotos/two_cabins.jpg" alt="Las dos cabañas de Altos de Cahuil" fill sizes="(max-width: 768px) 100vw, 60vw" className="fx-zoom object-cover" />
            </div>
            <div className="flex flex-col justify-center gap-4 p-8 md:p-12">
              <h3 className="font-display text-[clamp(34px,3.4vw,46px)] font-semibold leading-none">Dos cabañas, iguales</h3>
              {cabins[0] && <CabinPrice price={cabins[0].price_per_night} className="text-[16px] text-sub" />}
              {cabins[0] && (
                <p className="text-[15px] leading-relaxed text-muted">
                  Hasta {cabins[0].capacity} huéspedes cada una · {cabins[0].bedrooms_summary} · terraza privada
                </p>
              )}
              <span className="fx-btn mt-2 self-start rounded-full bg-amber px-7 py-3.5 font-bold text-amber-ink">Ver disponibilidad y reservar</span>
            </div>
          </Link>
        </Reveal>
      </section>

      {/* GALERÍA */}
      <section id="galeria" className="mx-auto max-w-[1440px] scroll-mt-8 px-5 pb-36 md:px-[5%]">
        <Reveal as="h2" className={`${h2} mb-10`}>Por dentro</Reveal>
        <Reveal className="grid auto-rows-[180px] grid-cols-2 gap-3.5 md:auto-rows-[260px] md:grid-cols-4">
          {[
            { src: '/fotos/living.jpg', alt: 'Living con sillón y TV', cls: 'col-span-2 row-span-2' },
            { src: '/fotos/bedroom.jpg', alt: 'Dormitorio matrimonial', cls: 'row-span-2' },
            { src: '/fotos/kitchen.jpg', alt: 'Cocina y comedor', cls: '' },
            { src: '/fotos/living2.jpg', alt: 'Living con sillones', cls: '' },
          ].map((p) => (
            <div key={p.src} className={`relative overflow-hidden rounded-md ${p.cls}`}>
              <Image src={p.src} alt={p.alt} fill sizes="(max-width: 768px) 50vw, 25vw" className="fx-pop object-cover" />
            </div>
          ))}
        </Reveal>
      </section>

      {/* RESEÑAS / OTRAS PLATAFORMAS */}
      <ReviewsSection />

      {/* UBICACIÓN */}
      <section id="ubicacion" className="relative flex min-h-[560px] items-center overflow-hidden md:min-h-[640px]">
        <Image src="/fotos/dusk_sea.jpg" alt="Costa de Cáhuil al anochecer" fill sizes="100vw" className="object-cover" />
        <div aria-hidden="true" className="absolute inset-0 bg-ink/55" />
        <Reveal className="relative mx-auto w-full max-w-[1440px] px-5 md:px-[5%]">
          <div className="max-w-[640px]">
            <p className={eyebrow}>Ubicación</p>
            <h2 className="font-display text-[44px] font-medium leading-[1.02] md:text-[60px]">
              {site.address}, Cáhuil
            </h2>
            <p className="mt-6 text-[17px] leading-[1.7] text-sand">
              Pasado Punta de Lobos, a unos 6 km de la ola más famosa de Chile. Cerca de la laguna y las salinas de Cáhuil.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <a href={site.mapsHref} target="_blank" rel="noreferrer" className="fx-ghost inline-block rounded-full border border-cream px-[26px] py-3.5 font-semibold text-cream">
                Abrir en Google Maps
              </a>
              <a href={site.wazeHref} target="_blank" rel="noreferrer" className="fx-ghost inline-block rounded-full border border-cream/50 px-[26px] py-3.5 font-semibold text-cream">
                Waze
              </a>
            </div>
          </div>
        </Reveal>
      </section>
    </main>
  )
}
