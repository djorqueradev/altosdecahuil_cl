'use client'

import Link from 'next/link'
import { useMemo, useState } from 'react'
import { IconChevronLeft, IconChevronRight, IconLock } from '@/components/icons'
import { MercadoPagoLogo } from '@/components/mercadopago-logo'
import { PayPalMark } from '@/components/paypal-mark'
import {
  addDays,
  addMonths,
  daysInMonth,
  diffDays,
  formatDate,
  formatMonth,
  nightIsBusy,
  startOfMonth,
  weekdayMondayFirst,
  type Range,
} from '@/lib/dates'
import { GuestPicker } from '@/components/guest-picker'
import { MAX_PETS_PER_CABIN, partyParams, type Party } from '@/lib/guests'
import { formatCLP } from '@/lib/money'
import { nightPrice, quote, type Rate } from '@/lib/pricing'

type CabinInfo = {
  id: string
  slug: string
  name: string
  price_per_night: number
  cleaning_fee: number
  min_nights: number
  capacity: number
}

type Props = {
  cabin: CabinInfo
  today: string
  /** Noches ocupadas de la cabaña. */
  busy?: Range[]
  /** Modo "te asignamos una": las ocupadas de cada cabaña; una fecha sirve si alguna está libre. */
  busySets?: Range[][]
  rates?: Rate[]
  initialCheckIn?: string
  initialCheckOut?: string
  initialParty?: Party
  /** Modo automático: empezar con "las dos cabañas" seleccionado. */
  initialCount?: number
  before?: React.ReactNode
  after?: React.ReactNode
  /** Horarios para explicar las noches: llegada desde / salida hasta. */
  times?: { checkIn: string; checkOut: string }
  /** Client ID público de PayPal si está activo (para mostrar su marca oficial junto a Mercado Pago). */
  paypalClientId?: string | null
}

const WEEKDAYS = ['Lu', 'Ma', 'Mi', 'Ju', 'Vi', 'Sá', 'Do']
const MAX_MONTHS_AHEAD = 12

function rangeFree(from: string, to: string, busy: Range[]) {
  for (let d = from; d < to; d = addDays(d, 1)) if (nightIsBusy(d, busy)) return false
  return true
}

export function BookingWidget({ cabin, today, busy = [], busySets, rates = [], initialCheckIn, initialCheckOut, initialParty, initialCount, before, after, times = { checkIn: '14:00', checkOut: '12:00' }, paypalClientId }: Props) {
  const auto = !!busySets
  const sets = busySets ?? [busy]
  const canBoth = auto && sets.length >= 2
  const [count, setCount] = useState(canBoth && initialCount === 2 ? 2 : 1)
  const both = count === 2
  // Una cabaña: sirve si alguna está libre. Las dos: tienen que estar libres todas.
  const nightBusy = (d: string) => (both ? sets.some((s) => nightIsBusy(d, s)) : sets.every((s) => nightIsBusy(d, s)))
  const free = (from: string, to: string) => (both ? sets.every((s) => rangeFree(from, to, s)) : sets.some((s) => rangeFree(from, to, s)))
  const maxGuests = cabin.capacity * (both ? sets.length : 1)
  const maxPets = MAX_PETS_PER_CABIN * (both ? sets.length : 1)
  const cabinsLeft = (from: string, to: string) => sets.filter((s) => rangeFree(from, to, s)).length

  const validInitial =
    initialCheckIn &&
    initialCheckOut &&
    initialCheckIn >= today &&
    initialCheckOut > initialCheckIn &&
    free(initialCheckIn, initialCheckOut)

  const [checkIn, setCheckIn] = useState<string | null>(validInitial ? initialCheckIn! : null)
  const [checkOut, setCheckOut] = useState<string | null>(validInitial ? initialCheckOut! : null)
  const [party, setParty] = useState<Party>(initialParty ?? { adults: 2, children: 0, pets: 0 })
  // Aviso "primero elige tus fechas" (si toca huéspedes o Reservar sin haber elegido fechas).
  const [nudge, setNudge] = useState(false)
  const needDates = !checkIn || !checkOut
  const onParty = (p: Party) => {
    setParty(p)
    if (needDates) setNudge(true)
  }
  const [offset, setOffset] = useState(() =>
    validInitial ? Math.max(0, diffMonths(today, initialCheckIn!)) : 0,
  )
  const [hover, setHover] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(
    initialCheckIn && !validInitial ? auto ? 'Las fechas que buscabas ya no están disponibles. Elige otras en el calendario.' : 'Las fechas que buscabas no están disponibles en esta cabaña. Elige otras en el calendario.' : null,
  )

  const nights = checkIn && checkOut ? diffDays(checkIn, checkOut) : 0
  const left = auto && !both && checkIn && checkOut ? cabinsLeft(checkIn, checkOut) : 0
  const q = checkIn && checkOut ? quote(cabin, checkIn, checkOut, rates) : null
  const mult = both ? sets.length : 1
  const subtotal = (q?.subtotal ?? 0) * mult
  const total = (q?.total ?? 0) * mult
  const priceSet = q ? !q.unpriced : cabin.price_per_night > 0 || rates.length > 0
  const fromPrice = Math.min(...[cabin.price_per_night, ...rates.map((r) => r.price_per_night)].filter((p) => p > 0))

  const months = useMemo(() => {
    const first = addMonths(today, offset)
    return [first, addMonths(first, 1)]
  }, [today, offset])

  function pick(d: string) {
    setMessage(null)
    if (!checkIn || (checkIn && checkOut)) {
      if (nightBusy(d)) {
        if (checkoutOnly(d)) setMessage(`El ${formatDate(d)} solo sirve como día de salida: ese día llega otro huésped a las ${times.checkIn}. Elige primero tu llegada.`)
        return
      }
      setCheckIn(d)
      setCheckOut(null)
      return
    }
    if (d <= checkIn) {
      if (nightBusy(d)) return
      setCheckIn(d)
      return
    }
    if (!free(checkIn, d)) {
      if (nightBusy(d)) {
        setMessage('Hay noches ocupadas entre esas fechas.')
        return
      }
      setCheckIn(d)
      setMessage('Hay noches ocupadas entre esas fechas. Empecemos de nuevo desde aquí.')
      return
    }
    const minN = quote(cabin, checkIn, d, rates).minNights
    if (diffDays(checkIn, d) < minN) {
      setMessage(`Para esas fechas la estadía mínima es de ${minN} noches.`)
      return
    }
    setCheckOut(d)
  }

  /** Ese día llega otro huésped (su noche está ocupada) pero la noche anterior está libre: sirve para salir. */
  function checkoutOnly(d: string) {
    return d > today && nightBusy(d) && !nightBusy(addDays(d, -1))
  }

  function dayState(d: string) {
    const past = d < today
    const busyNight = nightBusy(d)
    const selectingOut = !!checkIn && !checkOut
    const canBeCheckout = selectingOut && d > checkIn! && free(checkIn!, d)
    const outOnly = busyNight && !canBeCheckout && checkoutOnly(d)
    const disabled = past || (busyNight && !canBeCheckout && !outOnly)
    const end = checkOut ?? (selectingOut && hover && hover > checkIn! && free(checkIn!, hover) ? hover : null)
    const isStart = d === checkIn
    const isEnd = !!end && d === end
    const inRange = !!checkIn && !!end && d > checkIn && d < end
    return { past, busyNight, disabled, isStart, isEnd, inRange, outOnly }
  }

  // Lleva al calendario (los cuadros de fecha de la tarjeta y la barra de abajo en celular).
  function toCalendar() {
    const el = document.getElementById('disponibilidad')
    if (!el) return
    const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    el.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' })
    const day = el.querySelector<HTMLButtonElement>('button[data-day]:not(:disabled)')
    day?.focus({ preventScroll: true })
  }

  const reserveHref =
    checkIn && checkOut
      ? `/reservar?${new URLSearchParams({ cabana: both ? 'both' : auto ? 'auto' : cabin.slug, llegada: checkIn, salida: checkOut, ...partyParams(party) })}`
      : null

  return (
    <div className="flex flex-wrap items-start gap-16">
      <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-14">
      {before}
      <section aria-labelledby="disp-title" id="disponibilidad" className="scroll-mt-8">
        {canBoth && (
          <div role="radiogroup" aria-label="¿Cuántas cabañas?" className="mb-6 inline-flex rounded-full border border-cream/20 bg-surface p-1">
            {[
              { n: 1, label: 'Una cabaña', sub: `hasta ${cabin.capacity} personas` },
              { n: 2, label: 'Las dos cabañas', sub: `hasta ${cabin.capacity * sets.length} personas` },
            ].map((o) => (
              <button
                key={o.n}
                type="button"
                role="radio"
                aria-checked={count === o.n}
                onClick={() => {
                  setCount(o.n)
                  setCheckIn(null)
                  setCheckOut(null)
                  setMessage(null)
                  if (o.n === 1)
                    setParty((p) => {
                      const adults = Math.min(p.adults, cabin.capacity)
                      return { adults, children: Math.min(p.children, cabin.capacity - adults), pets: Math.min(p.pets, MAX_PETS_PER_CABIN) }
                    })
                }}
                className={`flex min-h-11 flex-col items-center justify-center rounded-full px-5 py-1.5 text-sm font-semibold leading-tight transition-colors ${count === o.n ? 'bg-amber text-amber-ink' : 'text-sub hover:text-cream'}`}
              >
                {o.label}
                <span className={`text-[11px] font-normal ${count === o.n ? 'text-amber-ink/80' : 'text-muted'}`}>{o.sub}</span>
              </button>
            ))}
          </div>
        )}
        <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
          <h2 id="disp-title" className="font-display text-[42px] font-medium">Disponibilidad</h2>
          <div className="flex gap-2">
            <button
              type="button"
              aria-label="Meses anteriores"
              disabled={offset === 0}
              onClick={() => setOffset((o) => Math.max(0, o - 1))}
              className="fx-ghost flex h-11 w-11 items-center justify-center rounded-full border border-cream/25 disabled:opacity-30"
            >
              <IconChevronLeft size={16} strokeWidth={2.4} />
            </button>
            <button
              type="button"
              aria-label="Meses siguientes"
              disabled={offset >= MAX_MONTHS_AHEAD - 2}
              onClick={() => setOffset((o) => Math.min(MAX_MONTHS_AHEAD - 2, o + 1))}
              className="fx-ghost flex h-11 w-11 items-center justify-center rounded-full border border-cream/25 disabled:opacity-30"
            >
              <IconChevronRight size={16} strokeWidth={2.4} />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,300px),1fr))] gap-10" onMouseLeave={() => setHover(null)}>
          {months.map((m) => {
            const lead = weekdayMondayFirst(startOfMonth(m))
            const count = daysInMonth(m)
            return (
              <div key={m}>
                <p className="mb-3.5 text-center text-base font-bold">{formatMonth(m)}</p>
                <div className="grid grid-cols-7 gap-1 text-center" role="grid" aria-label={formatMonth(m)}>
                  {WEEKDAYS.map((w) => (
                    <span key={w} className="py-1.5 text-xs font-semibold text-muted">{w}</span>
                  ))}
                  {Array.from({ length: lead }).map((_, i) => <span key={`e${i}`} />)}
                  {Array.from({ length: count }).map((_, i) => {
                    const d = startOfMonth(m).slice(0, 8) + String(i + 1).padStart(2, '0')
                    const s = dayState(d)
                    let cls = 'text-cream'
                    if (s.past) cls = 'text-muted/40'
                    else if (s.outOnly) cls = 'text-sub ring-1 ring-inset ring-cream/25'
                    else if (s.busyNight && s.disabled) cls = 'bg-surface-2 text-[#9E9386] line-through'
                    if (s.inRange) cls = 'bg-amber/20 text-cream'
                    if (s.isStart || s.isEnd) cls = 'bg-amber text-amber-ink'
                    return (
                      <button
                        key={d}
                        type="button"
                        data-day={d}
                        disabled={s.disabled}
                        onClick={() => pick(d)}
                        // Solo con mouse: en iPhone, cambiar la vista al "pasar por encima" hace que Safari se coma el primer toque.
                        onPointerEnter={(e) => e.pointerType === 'mouse' && setHover(d)}
                        aria-pressed={s.isStart || s.isEnd}
                        aria-label={`${formatDate(d)}${s.outOnly ? ', solo salida' : s.disabled && !s.past ? ', no disponible' : ''}`}
                        title={s.outOnly ? `Solo salida (llega otro huésped a las ${times.checkIn})` : undefined}
                        className={`fx-day rounded-full py-2.5 text-sm font-semibold disabled:cursor-not-allowed ${cls}`}
                      >
                        {i + 1}
                      </button>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </div>
        <div className="mt-5 flex flex-wrap gap-5 text-[13px] text-sub">
          <span className="flex items-center gap-2"><span aria-hidden="true" className="h-3.5 w-3.5 rounded-full bg-amber" />Tus fechas</span>
          <span className="flex items-center gap-2"><span aria-hidden="true" className="h-3.5 w-3.5 rounded-full bg-surface-2" />No disponible</span>
          <span className="flex items-center gap-2"><span aria-hidden="true" className="h-3.5 w-3.5 rounded-full ring-1 ring-inset ring-cream/40" />Solo salida</span>
        </div>
        <p className="mt-3 text-[13px] leading-relaxed text-muted">
          El precio es por noche. Llegas desde las {times.checkIn} y te vas hasta las {times.checkOut}: por ejemplo, del 12 al 15 son 3 noches.
        </p>
        {message && <p role="status" className="fx-up mt-4 text-sm text-amber-light">{message}</p>}
      </section>
      {after}
      </div>

      {/* Tarjeta de reserva: flota abajo en celular */}
      <aside
        aria-label={both ? 'Reservar las dos cabañas' : auto ? 'Reservar una cabaña' : `Reservar ${cabin.name}`}
        className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface/95 p-4 backdrop-blur md:sticky md:top-8 md:z-auto md:min-w-0 md:flex-[1_1_360px] md:rounded-2xl md:border md:p-7"
      >
        <div className="hidden md:block">
          {priceSet ? (
            <p className="text-[15px] text-sub">
              {fromPrice !== cabin.price_per_night && 'desde '}
              <strong className="font-display text-[40px] font-semibold text-cream">{formatCLP(Number.isFinite(fromPrice) ? fromPrice : cabin.price_per_night)}</strong> / noche{both && " por cabaña"}
            </p>
          ) : (
            <p className="text-[15px] text-sub">Precio por confirmar</p>
          )}
          <div className={`mt-5 grid grid-cols-2 overflow-hidden rounded-xl border transition-colors ${nudge && needDates ? 'border-amber' : 'border-cream/20'}`}>
            <button type="button" onClick={toCalendar} className="flex flex-col gap-1 border-r border-cream/20 px-3.5 py-3 text-left">
              <span className="text-[11px] uppercase tracking-[2px] text-muted">Llegada</span>
              <span className={`flex items-center justify-between gap-1.5 whitespace-nowrap text-[15px] ${checkIn ? 'text-cream' : 'text-sand'}`}>
                {checkIn ? formatDate(checkIn) : 'Agregar fecha'}
                <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-muted"><path d="m6 9 6 6 6-6" /></svg>
              </span>
              <span className="text-[12px] text-muted">desde las {times.checkIn}</span>
            </button>
            <button type="button" onClick={toCalendar} className="flex flex-col gap-1 px-3.5 py-3 text-left">
              <span className="text-[11px] uppercase tracking-[2px] text-muted">Salida</span>
              <span className={`flex items-center justify-between gap-1.5 whitespace-nowrap text-[15px] ${checkOut ? 'text-cream' : 'text-sand'}`}>
                {checkOut ? formatDate(checkOut) : 'Agregar fecha'}
                <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-muted"><path d="m6 9 6 6 6-6" /></svg>
              </span>
              <span className="text-[12px] text-muted">hasta las {times.checkOut}</span>
            </button>
            <div className="col-span-2 flex flex-col gap-1 border-t border-cream/20 px-3.5 py-3">
              <span aria-hidden="true" className="text-[11px] uppercase tracking-[2px] text-muted">Huéspedes</span>
              <GuestPicker variant="expand" aria-label="Huéspedes" value={party} onChange={onParty} maxPeople={maxGuests} maxPets={maxPets} className="rounded-md p-0 text-base text-cream focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-amber" />
            </div>
          </div>
          {nudge && needDates && (
            <p role="status" className="fx-up mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber/40 bg-amber/10 px-3.5 py-2.5 text-[14px] text-amber-light">
              {checkIn ? 'Ahora elige la fecha de salida.' : 'Primero elige tus fechas.'}
              <button type="button" onClick={toCalendar} className="font-semibold text-amber underline underline-offset-4">Ir al calendario</button>
            </p>
          )}
        </div>

        {auto && left > 0 && (
          <p className="mb-3 text-center text-[13px] font-semibold text-amber md:mb-0 md:mt-4">
            {left === 1 ? '¡Queda 1 cabaña para estas fechas!' : `Quedan ${left} cabañas para estas fechas`}
          </p>
        )}
        <div className="flex items-center justify-between gap-3 md:mt-5 md:block">
          <div className="md:hidden">
            {nights ? (
              <>
                <p className="font-bold">{priceSet ? formatCLP(total) + ' total' : 'Precio por confirmar'}</p>
                <p className="text-[13px] text-sub">{formatDate(checkIn!)} → {formatDate(checkOut!)} · {nights} {nights === 1 ? 'noche' : 'noches'}</p>
              </>
            ) : (
              <button type="button" onClick={toCalendar} className="text-left text-sm font-semibold text-amber underline underline-offset-4">
                {checkIn ? 'Elige la fecha de salida' : 'Elige tus fechas'}
              </button>
            )}
          </div>
          {reserveHref && priceSet ? (
            <Link href={reserveHref} className="fx-btn flex min-h-[52px] items-center justify-center rounded-full bg-amber px-7 font-bold text-amber-ink md:w-full md:rounded-xl">
              Reservar
            </Link>
          ) : needDates ? (
            <button
              type="button"
              onClick={() => {
                setNudge(true)
                toCalendar()
              }}
              className="fx-btn flex min-h-[52px] items-center justify-center rounded-full bg-amber px-7 font-bold text-amber-ink md:w-full md:rounded-xl"
            >
              Elige tus fechas
            </button>
          ) : (
            <button type="button" disabled className="fx-btn flex min-h-[52px] items-center justify-center rounded-full bg-amber px-7 font-bold text-amber-ink md:w-full md:rounded-xl">
              {priceSet ? 'Reservar' : 'Pronto disponible'}
            </button>
          )}
        </div>

        {nights > 0 && priceSet && (
          <div className="fx-up mt-5 hidden flex-col gap-2.5 text-[15px] text-sub md:flex">
            <div className="flex justify-between">
              <span>
                {both && `${mult} cabañas · `}
                {nights} {nights === 1 ? 'noche' : 'noches'}
                {checkIn && subtotal !== nightPrice(cabin, checkIn, rates) * nights * mult ? ' (precio según temporada)' : ` × ${formatCLP(nightPrice(cabin, checkIn!, rates))}`}
              </span>
              <span>{formatCLP(subtotal)}</span>
            </div>
            {cabin.cleaning_fee > 0 && (
              <div className="flex justify-between"><span>Limpieza</span><span>{formatCLP(cabin.cleaning_fee * mult)}</span></div>
            )}
            <div className="flex justify-between border-t border-line pt-3 text-[17px] font-bold text-cream"><span>Total</span><span>{formatCLP(total)}</span></div>
          </div>
        )}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-x-2 text-[13px] text-muted">
          <p className="flex items-center gap-2.5">
            <IconLock size={18} className="shrink-0 text-amber" />
            Precio directo, sin comisión de plataformas.
          </p>
          <span className="flex items-center gap-3">
            <MercadoPagoLogo />
            {paypalClientId && (
              <>
                <span aria-hidden="true" className="h-8 w-px bg-line" />
                <PayPalMark clientId={paypalClientId} lazy className="ml-2" />
              </>
            )}
          </span>
        </div>
      </aside>
    </div>
  )
}

function diffMonths(a: string, b: string) {
  return (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + (Number(b.slice(5, 7)) - Number(a.slice(5, 7)))
}
