import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { CheckoutForm } from '@/components/checkout-form'
import { IconCheck } from '@/components/icons'
import { getCabin, getCabins, getQuote, isRangeFree } from '@/lib/data'
import { diffDays, formatDate, isISODate, todayInChile } from '@/lib/dates'
import { MAX_PETS_PER_CABIN, partyFromParams, partyGuests } from '@/lib/guests'
import { formatCLP } from '@/lib/money'
import { site } from '@/lib/site'
import { paypalOffer } from '@/lib/payments'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Completa tu reserva', robots: { index: false } }

export default async function CheckoutPage(props: PageProps<'/reservar'>) {
  const sp = await props.searchParams
  const slug = typeof sp.cabana === 'string' ? sp.cabana : ''
  const llegada = typeof sp.llegada === 'string' ? sp.llegada : ''
  const salida = typeof sp.salida === 'string' ? sp.salida : ''
  const both = slug === 'both'
  const auto = slug === 'auto' || both
  const today = todayInChile()
  const validDates = isISODate(llegada) && isISODate(salida) && llegada >= today && salida > llegada
  const back = (s: string) => `/cabanas${s ? `/${s}` : ''}${validDates ? `?llegada=${llegada}&salida=${salida}&huespedes=${sp.huespedes ?? 2}${both ? '&cabanas=2' : ''}` : ''}`

  // Las dos cabañas: tienen que estar libres todas; el precio es la suma.
  let extraQuotes: Awaited<ReturnType<typeof getQuote>>[] = []
  let capacityAll = 0
  let cabin = null
  if (both) {
    if (!validDates) redirect('/cabanas?cabanas=2')
    const all = await getCabins()
    const frees = await Promise.all(all.map((c) => isRangeFree(c.id, llegada, salida)))
    if (all.length < 2 || frees.some((f) => !f)) redirect(back(''))
    cabin = await getCabin(all[0].slug)
    extraQuotes = await Promise.all(all.slice(1).map((c) => getQuote(c.id, llegada, salida)))
    capacityAll = all.reduce((n, c) => n + c.capacity, 0)
    if (!cabin) redirect('/cabanas')
  } else if (auto) {
    // Modo "te asignamos una": buscamos la primera cabaña libre para mostrar precio y resumen.
    if (!validDates) redirect('/cabanas')
    for (const c of await getCabins()) {
      if (await isRangeFree(c.id, llegada, salida)) {
        cabin = await getCabin(c.slug)
        break
      }
    }
    if (!cabin) redirect(back(''))
  } else {
    cabin = slug ? await getCabin(slug) : null
    if (!cabin) redirect('/cabanas')
    if (!validDates) redirect(`/cabanas/${cabin.slug}`)
  }

  const maxPeople = both ? capacityAll : cabin.capacity
  const party = partyFromParams(sp, maxPeople, MAX_PETS_PER_CABIN * (both ? Math.max(2, capacityAll / cabin.capacity) : 1))
  const guests = partyGuests(party)
  const nights = diffDays(llegada, salida)
  const [free, q] = await Promise.all([isRangeFree(cabin.id, llegada, salida), getQuote(cabin.id, llegada, salida)])
  if (!free || nights < q.min_nights || q.has_unpriced || extraQuotes.some((x) => x.has_unpriced || nights < x.min_nights)) {
    redirect(auto ? back('') : `/cabanas/${cabin.slug}?llegada=${llegada}&salida=${salida}&huespedes=${guests}`)
  }
  const subtotal = q.subtotal + extraQuotes.reduce((n, x) => n + x.subtotal, 0)
  const total = q.total + extraQuotes.reduce((n, x) => n + x.total, 0)
  const cleaning = q.cleaning_fee + extraQuotes.reduce((n, x) => n + x.cleaning_fee, 0)
  const units = 1 + extraQuotes.length

  return (
    <>
      <header className="border-b border-line">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-5 px-5 py-6 md:px-[5%]">
          <Link href="/" className="font-display text-[28px] font-semibold">{site.name}</Link>
          <ol aria-label="Pasos de la reserva" className="flex flex-wrap items-center gap-3 text-sm font-semibold">
            <li className="flex items-center gap-2 text-sub">
              <span aria-hidden="true" className="flex h-[26px] w-[26px] items-center justify-center rounded-full bg-[#3A332C] text-amber"><IconCheck size={12} strokeWidth={3} /></span>
              Fechas
            </li>
            <li aria-hidden="true" className="h-px w-8 bg-cream/25" />
            <li aria-current="step" className="flex items-center gap-2">
              <span aria-hidden="true" className="flex h-[26px] w-[26px] items-center justify-center rounded-full bg-amber text-[13px] text-amber-ink">2</span>
              Tus datos y pago
            </li>
            <li aria-hidden="true" className="h-px w-8 bg-cream/25" />
            <li className="flex items-center gap-2 text-muted">
              <span aria-hidden="true" className="flex h-[26px] w-[26px] items-center justify-center rounded-full border border-cream/30 text-[13px]">3</span>
              Confirmación
            </li>
          </ol>
        </div>
      </header>

      <main className="mx-auto flex max-w-[1240px] flex-wrap items-start gap-14 px-5 pb-32 pt-14 md:px-[5%]">
        <div className="fx-up min-w-0 flex-[999_1_560px]">
          <Link href={auto ? back('') : `/cabanas/${cabin.slug}?llegada=${llegada}&salida=${salida}&huespedes=${guests}`} className="fx-link text-sm text-amber">
            ← Volver a las fechas
          </Link>
          <h1 className="mb-10 mt-3.5 font-display text-[clamp(40px,4.4vw,60px)] font-medium leading-none">Completa tu reserva</h1>
          <CheckoutForm cabinSlug={both ? 'both' : auto ? 'auto' : cabin.slug} checkIn={llegada} checkOut={salida} initialParty={party} maxPeople={maxPeople} maxPets={MAX_PETS_PER_CABIN * (both ? Math.max(2, capacityAll / cabin.capacity) : 1)} total={total} paypal={both ? null : await paypalOffer()} />
        </div>

        <aside aria-label="Resumen de la reserva" className="fx-up fx-d2 min-w-0 flex-[1_1_360px] overflow-hidden rounded-2xl bg-surface md:sticky md:top-8">
          <div className="relative h-[220px]">
            <Image src={auto ? '/fotos/two_cabins.jpg' : cabin.cover_image} alt={auto ? 'Las cabañas de Altos de Cahuil' : cabin.name} fill sizes="400px" className="object-cover" />
          </div>
          <div className="flex flex-col gap-4 p-6">
            <div>
              <p className="font-display text-[32px] font-semibold">{both ? 'Las dos cabañas' : auto ? 'Una cabaña' : cabin.name}</p>
              {both ? (
                <p className="mt-1 text-sm text-sub">Reservas las dos cabañas para las mismas fechas, en un solo pago.</p>
              ) : auto ? (
                <p className="mt-1 text-sm text-sub">Las dos son iguales: te asignamos una al confirmar y te contamos cuál en el correo.</p>
              ) : null}
              <p className="mt-1 text-sm text-muted">{site.address}, {site.locality}</p>
            </div>
            <dl className="grid grid-cols-2 gap-3.5 border-y border-line py-4">
              {[
                ['Llegada', formatDate(llegada)],
                ['Salida', formatDate(salida)],
                ['Noches', String(nights)],
              ].map(([k, v]) => (
                <div key={k}>
                  <dt className="text-[11px] uppercase tracking-[2px] text-muted">{k}</dt>
                  <dd className="mt-1 text-[15px] font-semibold">{v}</dd>
                </div>
              ))}
            </dl>
            <div className="flex flex-col gap-2.5 text-[15px] text-sub">
              <div className="flex justify-between"><span>{units > 1 && `${units} cabañas · `}{nights} {nights === 1 ? 'noche' : 'noches'}{subtotal === cabin.price_per_night * nights * units ? ` × ${formatCLP(cabin.price_per_night)}` : ''}</span><span>{formatCLP(subtotal)}</span></div>
              {cleaning > 0 && <div className="flex justify-between"><span>Limpieza</span><span>{formatCLP(cleaning)}</span></div>}
              <div className="flex justify-between border-t border-line pt-2.5 text-lg font-bold text-cream"><span>Total (CLP)</span><span>{formatCLP(total)}</span></div>
            </div>
          </div>
        </aside>
      </main>
    </>
  )
}
