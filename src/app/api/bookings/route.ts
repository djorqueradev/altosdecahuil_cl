import { NextResponse } from 'next/server'
import { z } from 'zod'
import { getBusyRanges, getCabin, getCabins } from '@/lib/data'
import { addDays, nightIsBusy } from '@/lib/dates'
import { isISODate } from '@/lib/dates'
import { createOrder } from '@/lib/mercadopago'
import { getSettings } from '@/lib/settings'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { syncChannels } from '@/lib/sync'
import type { Booking } from '@/lib/types'

const Body = z.object({
  /** Slug de la cabaña, o "auto" para que asignemos una libre (las dos son iguales). */
  cabin: z.string().min(1).max(60),
  checkIn: z.string().refine(isISODate, 'Fecha inválida'),
  checkOut: z.string().refine(isISODate, 'Fecha inválida'),
  guests: z.number().int().min(1).max(20),
  firstName: z.string().trim().min(1, 'Ingresa tu nombre').max(80),
  lastName: z.string().trim().min(1, 'Ingresa tu apellido').max(80),
  email: z.string().trim().email('Correo inválido').max(160),
  phone: z.string().trim().min(8, 'Teléfono inválido').max(30),
  document: z.string().trim().max(30).optional().nullable(),
  arrivalWindow: z.string().trim().max(60).optional().nullable(),
  notes: z.string().trim().max(1000).optional().nullable(),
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

  const db = supabaseAdmin()

  // Si la misma persona ya tenía un intento sin pagar que se cruza con estas fechas (volvió atrás desde
  // Mercado Pago), lo soltamos: así puede reintentar sin chocar con su propia reserva.
  await db
    .from('bookings')
    .update({ expires_at: new Date().toISOString() })
    .eq('status', 'pending')
    .ilike('guest_email', b.email)
    .lt('check_in', b.checkOut)
    .gt('check_out', b.checkIn)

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
    const r = await db.rpc('create_direct_booking', {
      p_cabin_slug: c.slug,
      p_check_in: b.checkIn,
      p_check_out: b.checkOut,
      p_guests: b.guests,
      p_first_name: b.firstName,
      p_last_name: b.lastName,
      p_email: b.email,
      p_phone: b.phone,
      p_document: b.document ?? '',
      p_arrival_window: b.arrivalWindow ?? '',
      p_notes: b.notes ?? '',
      p_hold_minutes: 30,
    })
    data = r.data
    error = r.error
    if (!error || !error.message.startsWith('NOT_AVAILABLE')) break
  }
  if (error) {
    const msg = b.cabin === 'auto' && error.message.startsWith('NOT_AVAILABLE') ? 'Lo sentimos, ya no quedan cabañas libres para esas fechas. Elige otras.' : friendly(error.message)
    return NextResponse.json({ error: msg }, { status: error.message.startsWith('NOT_AVAILABLE') ? 409 : 400 })
  }
  const booking = data as Booking

  try {
    const settings = await getSettings()
    const order = await createOrder(booking, cabin.name, settings.payment_hold_minutes)
    if (!order.checkout_url) throw new Error('Mercado Pago no devolvió checkout_url')
    await db.from('bookings').update({ mp_order_id: order.id }).eq('id', booking.id)
    return NextResponse.json({ bookingId: booking.id, checkoutUrl: order.checkout_url })
  } catch (e) {
    console.error(e)
    // Libera las fechas si no pudimos abrir el pago
    await db.from('bookings').update({ status: 'cancelled', admin_alert: 'No se pudo crear el pago en Mercado Pago' }).eq('id', booking.id)
    return NextResponse.json({ error: 'No pudimos conectar con Mercado Pago. Inténtalo en unos minutos.' }, { status: 502 })
  }
}
