import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { BookingWidget } from '@/components/booking-widget'
import { AmenityIcon } from '@/components/icons'
import { RatingBadges } from '@/components/listings'
import { Reveal } from '@/components/reveal'
import { SiteHeader } from '@/components/site-header'
import { getBusyRanges, getCabin, getCabins, getRates } from '@/lib/data'
import { addMonths, isISODate, todayInChile } from '@/lib/dates'
import { MAX_PETS_PER_CABIN, partyFromParams } from '@/lib/guests'
import { getSettings, orConsult } from '@/lib/settings'
import { checkInText } from '@/lib/settings-format'
import { paypalClientId } from '@/lib/payments'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = {
  title: 'Reservar',
  description: 'Dos cabañas iguales en Cáhuil, Pichilemu. Elige tus fechas y te asignamos una.',
}

// Las dos cabañas son iguales: el huésped elige fechas y le asignamos una libre al pagar.
export default async function ReservePage(props: PageProps<'/cabanas'>) {
  const sp = await props.searchParams
  const today = todayInChile()
  const list = await getCabins()
  const cabins = (await Promise.all(list.map((c) => getCabin(c.slug)))).filter((c) => !!c)
  const main = cabins[0]
  const [busySets, rates, settings, ppClient] = await Promise.all([
    Promise.all(cabins.map((c) => getBusyRanges(c.id, today, addMonths(today, 13)).then((r) => r.map(({ start, end }) => ({ start, end }))))),
    getRates({ cabinId: main.id, from: today }),
    getSettings(),
    paypalClientId().catch(() => null),
  ])
  const llegada = typeof sp.llegada === 'string' && isISODate(sp.llegada) ? sp.llegada : undefined
  const salida = typeof sp.salida === 'string' && isISODate(sp.salida) ? sp.salida : undefined
  const dos = sp.cabanas === '2'
  const bothHref = `/cabanas?${new URLSearchParams({ ...(llegada ? { llegada } : {}), ...(salida ? { salida } : {}), ...Object.fromEntries(['huespedes', 'adultos', 'ninos', 'mascotas'].flatMap((k) => (typeof sp[k] === 'string' ? [[k, sp[k] as string]] : []))), cabanas: '2' })}#disponibilidad`

  const photos = [...new Set(['/fotos/two_cabins.jpg', ...cabins.flatMap((c) => (c.gallery.length ? c.gallery : [c.cover_image]))])]
  const [hero, ...rest] = photos
  const count = cabins.length

  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-[1440px] px-5 pb-32 pt-9 md:px-[5%]">
        <div className="mb-7 flex flex-wrap items-end justify-between gap-5">
          <div>
            <h1 className="fx-up font-display text-[clamp(48px,5vw,76px)] font-medium leading-none">Reserva tu cabaña</h1>
            <p className="fx-up fx-d1 mt-3 max-w-[640px] text-base text-sub">
              Tenemos {count === 2 ? 'dos cabañas iguales' : `${count} cabañas iguales`}: hasta {main.capacity} huéspedes cada una · {main.bedrooms_summary} · terraza privada.
              Tú eliges las fechas y te asignamos una.
            </p>
            <RatingBadges className="fx-up fx-d2 mt-4" />
          </div>
        </div>

        <div className="fx-up fx-d1 grid auto-rows-[160px] grid-cols-2 gap-3 md:auto-rows-[250px] md:grid-cols-4">
          <div className="relative col-span-2 row-span-2 overflow-hidden rounded-[10px] md:rounded-r-none">
            <Image src={hero} alt="Las cabañas de Altos de Cahuil" fill priority sizes="(max-width: 768px) 100vw, 50vw" className="fx-pop object-cover" />
          </div>
          {rest.slice(0, 4).map((src, i) => (
            <div
              key={src}
              className={`relative overflow-hidden ${i === 1 ? 'md:rounded-tr-[10px]' : ''} ${i === 3 ? 'md:rounded-br-[10px]' : ''} rounded-md md:rounded-none`}
            >
              <Image src={src} alt={`Altos de Cahuil: foto ${i + 2}`} fill sizes="(max-width: 768px) 50vw, 25vw" className="fx-pop object-cover" />
            </div>
          ))}
        </div>

        <div className="mt-16">
          <BookingWidget
            times={{ checkIn: settings.check_in_from || '14:00', checkOut: settings.check_out_until || '12:00' }}
            paypalClientId={ppClient}
            key={dos ? 'dos' : 'una'}
            initialCount={dos ? 2 : 1}
            rates={rates}
            cabin={{
              id: main.id,
              slug: main.slug,
              name: main.name,
              price_per_night: main.price_per_night,
              cleaning_fee: main.cleaning_fee,
              min_nights: main.min_nights,
              capacity: main.capacity,
            }}
            today={today}
            busySets={busySets}
            initialCheckIn={llegada}
            initialCheckOut={salida}
            initialParty={partyFromParams(sp, main.capacity * (dos ? count : 1), MAX_PETS_PER_CABIN * (dos ? count : 1))}
            before={
              <>
                <Reveal as="section">
                  <h2 className="mb-4 font-display text-[42px] font-medium">Sobre las cabañas</h2>
                  <p className="max-w-[680px] whitespace-pre-line text-[17px] leading-[1.75] text-sub">{main.description}</p>
                  <div className="mt-5 flex max-w-[680px] flex-col gap-4 rounded-xl border border-line bg-surface px-5 py-4 text-[15px] leading-relaxed text-sub sm:flex-row sm:items-center sm:justify-between">
                    <p>
                      Las {count === 2 ? 'dos' : count} cabañas son independientes e iguales en todo, así que no tienes que elegir: te asignamos una al confirmar.
                      ¿Vienen más de {main.capacity}? Reserva las dos, hasta {main.capacity * count} personas.
                    </p>
                    <Link href={bothHref} className="fx-btn flex min-h-12 shrink-0 items-center justify-center rounded-full bg-amber px-6 font-bold text-amber-ink">
                      Reservar las dos cabañas
                    </Link>
                  </div>
                </Reveal>
                {main.amenities.length > 0 && (
                  <Reveal as="section">
                    <h2 className="mb-6 font-display text-[42px] font-medium">Qué ofrecen</h2>
                    <ul className="grid grid-cols-1 gap-x-10 gap-y-5 text-base sm:grid-cols-2">
                      {main.amenities.map((a) => (
                        <li key={a} className="flex items-center gap-3.5">
                          <AmenityIcon label={a} className="shrink-0 text-amber" />
                          {a}
                        </li>
                      ))}
                    </ul>
                  </Reveal>
                )}
              </>
            }
            after={
              <Reveal as="section">
                <h2 className="mb-5 font-display text-[42px] font-medium">Bueno saber</h2>
                <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,200px),1fr))] gap-4">
                  {[
                    ['Check-in', checkInText(settings) || 'Consúltanos'],
                    ['Check-out', settings.check_out_until ? `Hasta las ${settings.check_out_until}` : 'Consúltanos'],
                    ['Cancelación', 'Gratis hasta 24 horas antes del check-in. Detalles en las condiciones de reserva.'],
                    ['Mascotas', orConsult(settings.pets_policy)],
                  ].map(([k, v]) => (
                    <div key={k} className="fx-tile rounded-[10px] bg-surface p-5">
                      <p className="text-xs uppercase tracking-[2px] text-muted">{k}</p>
                      <p className="mt-2 whitespace-pre-line text-lg font-semibold">{v}</p>
                    </div>
                  ))}
                </div>
              </Reveal>
            }
          />
        </div>
      </main>
    </>
  )
}
