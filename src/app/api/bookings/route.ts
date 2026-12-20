import { NextResponse } from 'next/server'
import { z } from 'zod'
import { getBusyRanges, getCabin, getCabins } from '@/lib/data'
import { addDays, nightIsBusy } from '@/lib/dates'
import { isISODate } from '@/lib/dates'
import { createOrder } from '@/lib/mercadopago'
import { startLinkPayment } from '@/lib/payments'
import { getSettings } from '@/lib/settings'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { syncChannels } from '@/lib/sync'
import { MAX_PETS_PER_CABIN, partyGuests, splitParty, type Party } from '@/lib/guests'
import type { Booking } from '@/lib/types'
import { logError } from '@/lib/errors'

const Body = z.object({
  /** Slug de la cabaña, o "auto" para que asignemos una libre (las dos son iguales). */
  cabin: z.string().min(1).max(60),
  checkIn: z.string().refine(isISODate, 'Fecha inválida'),
  checkOut: z.string().refine(isISODate, 'Fecha inválida'),
  guests: z.number().int().min(1).max(20),
  adults: z.number().int().min(1).max(20).optional(),
  children: z.number().int().min(0).max(20).optional(),
  pets: z.number().int().min(0).max(10).optional(),
  firstName: z.string().trim().min(1, 'Ingresa tu nombre').max(80),
  lastName: z.string().trim().min(1, 'Ingresa tu apellido').max(80),
  email: z.string().trim().email('Correo inválido').max(160),
  phone: z.string().trim().min(8, 'Teléfono inválido').max(30),
  document: z.string().trim().max(30).optional().nullable(),
  arrivalWindow: z.string().trim().max(60).optional().nullable(),
  notes: z.string().trim().max(1000).optional().nullable(),
  /** Medio de pago: Mercado Pago (pesos) o PayPal (dólares, solo una cabaña). */
  method: z.enum(['mercadopago', 'paypal']).optional(),
})

const ERRORS: Record<string, string> = {
  CABIN_NOT_FOUND: 'La cabaña no existe.',
  INVALID_DATES: 'Las fechas no son válidas.',
  PAST_DATES: 'La fecha de llegada ya pasó.',
  NOT_AVAILABLE: 'Lo sentimos, esas fechas se acaban de ocupar. Elige otras.',
  PRICE_NOT_SET: 'Esta cabaña aún no tiene precio configurado. Escríbenos para reservar.',
}

function friendly(message: string): string {
  const [code, arg] = message.split(':')
  if (code === 'MIN_NIGHTS') return `La estadía mínima es de ${arg} noches.`
  if (code === 'TOO_MANY_GUESTS') return `Esta cabaña recibe hasta ${arg} personas.`
  return ERRORS[code] ?? 'No pudimos crear la reserva. Inténtalo de nuevo.'
}

export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Datos inválidos' }, { status: 400 })
  }
  const b = parsed.data
  // Quiénes vienen (las versiones antiguas del formulario solo mandan el total).
  const party: Party = { adults: b.adults ?? b.guests, children: b.adults ? (b.children ?? 0) : 0, pets: b.pets ?? 0 }
  b.guests = partyGuests(party)

  const db = supabaseAdmin()
  const saveParty = (id: string, p: Party) =>
    db.from('bookings').update({ adults: p.adults, children: p.children, pets: p.pets }).eq('id', id).then(({ error }) => error && console.error('party', error.message))

  // Si la misma persona ya tenía un intento sin pagar que se cruza con estas fechas (volvió atrás desde
  // Mercado Pago), lo soltamos: así puede reintentar sin chocar con su propia reserva.
  await db
    .from('bookings')
    .update({ expires_at: new Date().toISOString() })
    .eq('status', 'pending')
    .eq('source', 'direct') // las apartadas con link de pago desde el panel no se tocan
    .ilike('guest_email', b.email)
    .lt('check_in', b.checkOut)
    .gt('check_out', b.checkIn)

  const rpc = (slug: string, guests: number) =>
    db.rpc('create_direct_booking', {
      p_cabin_slug: slug,
      p_check_in: b.checkIn,
      p_check_out: b.checkOut,
      p_guests: guests,
      p_first_name: b.firstName,
      p_last_name: b.lastName,
      p_email: b.email,
      p_phone: b.phone,
      p_document: b.document ?? '',
      p_arrival_window: b.arrivalWindow ?? '',
      p_notes: b.notes ?? '',
      p_hold_minutes: 30,
    })

  // Las dos cabañas a la vez (grupos): una reserva por cabaña, pagadas en una sola order.
  if (b.cabin === 'both') {
    const all = await getCabins()
    const cap = all.reduce((n, c) => n + c.capacity, 0)
    if (all.length < 2) return NextResponse.json({ error: ERRORS.CABIN_NOT_FOUND }, { status: 404 })
    if (b.guests > cap) return NextResponse.json({ error: `Entre las dos cabañas reciben hasta ${cap} personas.` }, { status: 400 })
    if (party.pets > MAX_PETS_PER_CABIN * all.length) return NextResponse.json({ error: `Recibimos hasta ${MAX_PETS_PER_CABIN} mascotas por cabaña.` }, { status: 400 })
    const parts = splitParty(party, all.map((c) => c.capacity))
    await Promise.race([Promise.all(all.map((c) => syncChannels(c.id).catch(() => null))), new Promise((r) => setTimeout(r, 6000))])
    const made: { booking: Booking; cabinName: string }[] = []
    for (const [i, c] of all.entries()) {
      const r = await rpc(c.slug, Math.max(1, partyGuests(parts[i])))
      if (r.error) {
        if (made.length) await db.from('bookings').update({ status: 'cancelled', expires_at: null }).in('id', made.map((m) => m.booking.id))
        const msg = r.error.message.startsWith('NOT_AVAILABLE') ? 'Lo sentimos, para esas fechas ya no están libres las dos cabañas. Elige otras o reserva una.' : friendly(r.error.message)
        return NextResponse.json({ error: msg }, { status: r.error.message.startsWith('NOT_AVAILABLE') ? 409 : 400 })
      }
      made.push({ booking: r.data as Booking, cabinName: c.name })
      await saveParty((r.data as Booking).id, parts[i])
    }
    const ids = made.map((m) => m.booking.id)
    try {
      const settings = await getSettings()
      const [first, ...extra] = made
      const order = await createOrder(first.booking, first.cabinName, settings.payment_hold_minutes, extra)
      if (!order.checkout_url) throw new Error('Mercado Pago no devolvió checkout_url')
      await db.from('bookings').update({ mp_order_id: order.id }).in('id', ids)
      return NextResponse.json({ bookingId: first.booking.id, checkoutUrl: order.checkout_url })
    } catch (e) {
      await logError({ category: 'pago', message: 'Mercado Pago no creó el pago de una reserva web (las dos cabañas)', error: e, bookingId: ids[0] })
      await db.from('bookings').update({ status: 'cancelled', admin_alert: 'No se pudo crear el pago en Mercado Pago' }).in('id', ids)
      return NextResponse.json({ error: 'No pudimos conectar con Mercado Pago. Inténtalo en unos minutos.' }, { status: 502 })
    }
  }

  if (party.pets > MAX_PETS_PER_CABIN) return NextResponse.json({ error: `Recibimos hasta ${MAX_PETS_PER_CABIN} mascotas por cabaña.` }, { status: 400 })

  // Cabañas a probar: la pedida, o todas (las más "ajustadas" primero, para no dejar huecos sueltos).
  let candidates = []
  if (b.cabin === 'auto') {
    const all = (await getCabins()).filter((c) => b.guests <= c.capacity)
    const scored = await Promise.all(
      all.map(async (c) => {
        const busy = await getBusyRanges(c.id, addDays(b.checkIn, -1), addDays(b.checkOut, 1)).catch(() => [])
        const snug = (nightIsBusy(addDays(b.checkIn, -1), busy) ? 1 : 0) + (nightIsBusy(b.checkOut, busy) ? 1 : 0)
        return { c, snug }
      }),
    )
    candidates = scored.sort((x, y) => y.snug - x.snug).map((x) => x.c)
    if (!candidates.length) return NextResponse.json({ error: 'No tenemos cabañas para esa cantidad de personas.' }, { status: 400 })
  } else {
    const cabin = await getCabin(b.cabin)
    if (!cabin) return NextResponse.json({ error: ERRORS.CABIN_NOT_FOUND }, { status: 404 })
    candidates = [cabin]
  }

  // Trae lo último de Booking/Airbnb antes de bloquear las fechas (si tarda, seguimos igual).
  await Promise.race([
    Promise.all(candidates.map((c) => syncChannels(c.id).catch(() => null))),
    new Promise((r) => setTimeout(r, 6000)),
  ])

  let data: unknown = null
  let error: { message: string } | null = null
  let cabin = candidates[0]
  for (const c of candidates) {
    cabin = c
    const r = await rpc(c.slug, b.guests)
    data = r.data
    error = r.error
    if (!error || !error.message.startsWith('NOT_AVAILABLE')) break
  }
  if (error) {
    const msg = b.cabin === 'auto' && error.message.startsWith('NOT_AVAILABLE') ? 'Lo sentimos, ya no quedan cabañas libres para esas fechas. Elige otras.' : friendly(error.message)
    return NextResponse.json({ error: msg }, { status: error.message.startsWith('NOT_AVAILABLE') ? 409 : 400 })
  }
  const booking = data as Booking
  await saveParty(booking.id, party)

  if (b.method === 'paypal') {
    const r = await startLinkPayment({ ...booking, cabins: { name: cabin.name, slug: cabin.slug } }, 'full', 'paypal')
    if ('url' in r) return NextResponse.json({ bookingId: booking.id, checkoutUrl: r.url })
    await db.from('bookings').update({ status: 'cancelled', expires_at: null, admin_alert: 'No se pudo crear el pago en PayPal' }).eq('id', booking.id)
    return NextResponse.json({ error: r.error }, { status: 502 })
  }

  try {
    const settings = await getSettings()
    const order = await createOrder(booking, cabin.name, settings.payment_hold_minutes)
    if (!order.checkout_url) throw new Error('Mercado Pago no devolvió checkout_url')
    await db.from('bookings').update({ mp_order_id: order.id }).eq('id', booking.id)
    return NextResponse.json({ bookingId: booking.id, checkoutUrl: order.checkout_url })
  } catch (e) {
    await logError({ category: 'pago', message: `${booking.code}: Mercado Pago no creó el pago de una reserva web`, error: e, bookingId: booking.id })
    // Libera las fechas si no pudimos abrir el pago
    await db.from('bookings').update({ status: 'cancelled', admin_alert: 'No se pudo crear el pago en Mercado Pago' }).eq('id', booking.id)
    return NextResponse.json({ error: 'No pudimos conectar con Mercado Pago. Inténtalo en unos minutos.' }, { status: 502 })
  }
}
