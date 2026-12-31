import 'server-only'
import { sendBookingConfirmed, sendOwnerAlert } from '@/lib/email'
import { getOrder, orderIsPaid, type MPOrder } from '@/lib/mercadopago'
import { applyLinkOrder, type Payment } from '@/lib/payments'
import { supabaseAdmin } from '@/lib/supabase/admin'
import type { Booking } from '@/lib/types'

/**
 * Consulta una order de Mercado Pago y, si está pagada y cuadra con la reserva, la confirma.
 * Es idempotente: se puede llamar varias veces (webhook + regreso del huésped).
 */
export async function processOrder(orderId: string, preloaded?: MPOrder): Promise<Booking | null> {
  const order = preloaded ?? (await getOrder(orderId))
  const bookingId = order.external_reference
  if (!bookingId) return null

  const db = supabaseAdmin()
  // ¿Es un pago del link (abono, total o saldo)? Esos se suman en vez de exigir el total.
  const { data: pay } = await db.from('payments').select('*').eq('mp_order_id', order.id).maybeSingle()
  if (pay) return applyLinkOrder(order, pay as Payment)
  const { data } = await db.from('bookings').select('*, cabins!bookings_cabin_id_fkey(name)').eq('id', bookingId).maybeSingle()
  if (!data) return null
  const b = data as Booking & { cabins: { name: string } | null }
  const cabinName = b.cabins?.name ?? 'Cabaña'

  if (!orderIsPaid(order) || b.status === 'confirmed') return b

  // ¿Se pagaron otras reservas en la misma order? (las dos cabañas a la vez)
  const { data: sib } = await db
    .from('bookings')
    .select('*, cabins!bookings_cabin_id_fkey(name)')
    .eq('mp_order_id', order.id)
    .neq('id', b.id)
  const siblings = (sib ?? []) as (Booking & { cabins: { name: string } | null })[]
  const groupTotal = b.total + siblings.reduce((n, x) => n + x.total, 0)

  const paymentId = order.transactions?.payments?.[0]?.id ?? order.id
  const paid = Math.round(Number(order.total_paid_amount ?? order.total_amount))
  if ((order.currency && order.currency !== 'CLP') || paid < groupTotal) {
    await db
      .from('bookings')
      .update({ mp_payment_id: paymentId, admin_alert: `Monto pagado (${paid} ${order.currency ?? ''}) no coincide con el total` })
      .eq('id', b.id)
    await sendOwnerAlert(`Revisar pago de reserva ${b.code}`, `El monto pagado en Mercado Pago (${paid} ${order.currency ?? 'CLP'}) no coincide con el total de la reserva. Revisa el pago antes de confirmar.`, b)
    return b
  }

  const { data: updated, error } = await db
    .from('bookings')
    .update({
      status: 'confirmed',
      mp_order_id: order.id,
      mp_payment_id: paymentId,
      amount_paid: siblings.length ? b.total : paid,
      payment_method: 'mercadopago',
      paid_at: new Date().toISOString(),
      expires_at: null,
      admin_alert: null,
    })
    .eq('id', b.id)
    .in('status', ['pending', 'expired', 'cancelled'])
    .select('*')
    .maybeSingle()

  if (error) {
    // Lo más probable: el pago llegó tarde y otra reserva ya tomó esas fechas.
    const alert = 'Pago aprobado pero las fechas ya están ocupadas: contactar al huésped y reembolsar.'
    await db.from('bookings').update({ mp_payment_id: paymentId, admin_alert: alert }).eq('id', b.id)
    await sendOwnerAlert(`URGENTE: reserva ${b.code} pagada sin fechas`, alert, b)
    return b
  }
  if (updated) {
    await sendBookingConfirmed(updated as Booking, cabinName).catch((e) => console.error(e))
    for (const x of siblings) {
      if (x.status === 'confirmed') continue
      const { data: up, error: e2 } = await db
        .from('bookings')
        .update({
          status: 'confirmed',
          mp_payment_id: paymentId,
          amount_paid: x.total,
          payment_method: 'mercadopago',
          paid_at: new Date().toISOString(),
          expires_at: null,
          admin_alert: null,
        })
        .eq('id', x.id)
        .in('status', ['pending', 'expired', 'cancelled'])
        .select('*')
        .maybeSingle()
      if (e2) {
        const alert = `Pago aprobado (junto con ${b.code}) pero las fechas de esta cabaña ya están ocupadas: contactar al huésped y reembolsar esta parte.`
        await db.from('bookings').update({ mp_payment_id: paymentId, admin_alert: alert }).eq('id', x.id)
        await sendOwnerAlert(`URGENTE: reserva ${x.code} pagada sin fechas`, alert, x).catch(() => null)
      } else if (up) {
        await sendBookingConfirmed(up as Booking, x.cabins?.name ?? 'Cabaña').catch((e) => console.error(e))
      }
    }
    return updated as Booking
  }
  return b
}
