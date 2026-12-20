import { NextResponse } from 'next/server'
import { finishPayPalPayment } from '@/lib/payments'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { logError } from '@/lib/errors'

/**
 * Regreso desde PayPal. ?p=<id del pago>; PayPal agrega ?token=<order>.
 * Si el huésped aprobó, cobramos al tiro y lo llevamos a su reserva; si canceló, de vuelta a pagar.
 */
export async function GET(req: Request) {
  const url = new URL(req.url)
  const payId = url.searchParams.get('p') ?? ''
  const cancelled = url.searchParams.has('cancelado')
  const home = new URL('/', url)
  if (!/^[0-9a-f-]{36}$/i.test(payId)) return NextResponse.redirect(home)

  const db = supabaseAdmin()
  const { data: pay } = await db.from('payments').select('id, booking_id, status, paypal_order_id').eq('id', payId).maybeSingle()
  if (!pay) return NextResponse.redirect(home)
  const token = url.searchParams.get('token')
  if (token && pay.paypal_order_id && token !== pay.paypal_order_id) return NextResponse.redirect(home)

  const { data: b } = await db.from('bookings').select('id, source, status').eq('id', pay.booking_id).maybeSingle()
  const status = new URL(`/reserva/${pay.booking_id}?pago=paypal`, url)
  const retry = (msg: string) => new URL(`/reserva/${pay.booking_id}/pagar?error=${encodeURIComponent(msg)}`, url)

  if (cancelled) {
    await db.from('payments').update({ status: 'failed', note: 'Cancelado en PayPal' }).eq('id', pay.id).eq('status', 'pending')
    // Reserva web normal: la página de la reserva libera las fechas y ofrece reintentar.
    if (b?.source === 'direct' && b.status === 'pending') return NextResponse.redirect(status)
    return NextResponse.redirect(retry('No se completó el pago en PayPal. Puedes intentarlo de nuevo.'))
  }

  const r = await finishPayPalPayment(pay.id).catch(async (e) => (await logError({ category: 'pago', message: 'El huésped volvió de PayPal pero no se pudo cobrar/confirmar el pago', error: e, bookingId: pay.booking_id, context: { pago: pay.id, order: pay.paypal_order_id } }), null))
  if (!r) return NextResponse.redirect(retry('No pudimos confirmar el pago con PayPal. Si se te cobró, escríbenos y lo revisamos.'))
  if (r.status === 'unpaid' && !(b?.source === 'direct' && b.status === 'pending')) return NextResponse.redirect(retry('El pago en PayPal no se completó. Puedes intentarlo de nuevo.'))
  return NextResponse.redirect(status)
}
