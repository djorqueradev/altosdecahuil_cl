import 'server-only'
import { sendBookingConfirmed, sendOwnerAlert, sendPaymentReceived } from '@/lib/email'
import { createPaymentOrder, orderIsPaid, refundOrder, type MPOrder } from '@/lib/mercadopago'
import { formatCLP } from '@/lib/money'
import { supabaseAdmin } from '@/lib/supabase/admin'
import type { Booking } from '@/lib/types'

export type PaymentKind = 'deposit' | 'full' | 'balance' | 'manual' | 'adjust'

export type Payment = {
  id: string
  booking_id: string
  amount: number
  kind: PaymentKind | string
  method: string
  status: 'pending' | 'paid' | 'failed' | string
  mp_order_id: string | null
  mp_payment_id: string | null
  refunded: number
  note: string | null
  paid_at: string | null
  created_at: string
}

type BookingWithCabin = Booking & { cabins?: { name: string; slug: string } | null }

/** ¿Esta reserva se puede pagar por link? Solo las propias (web o manual) que siguen vivas. */
export function linkPayable(b: Booking) {
  return (b.source === 'manual' || b.source === 'direct') && (b.status === 'pending' || b.status === 'confirmed')
}

/** Lo que el link le ofrece pagar al huésped. */
export function paymentOptions(b: Booking) {
  const due = Math.max(0, b.total - b.amount_paid)
  const deposit = b.amount_paid === 0 && b.deposit_amount && b.deposit_amount > 0 && b.deposit_amount < b.total ? b.deposit_amount : null
  return {
    due,
    /** Abono propuesto (solo si todavía no paga nada). */
    deposit,
    /** Opciones en orden: el abono primero si existe. */
    choices: due <= 0
      ? []
      : deposit
        ? ([
            { kind: 'deposit', amount: deposit, label: `Abono ${Math.round((deposit / b.total) * 100)}%` },
            { kind: 'full', amount: due, label: 'Total' },
          ] as const)
        : ([{ kind: b.amount_paid > 0 ? 'balance' : 'full', amount: due, label: b.amount_paid > 0 ? 'Saldo' : 'Total' }] as const),
  }
}

export async function listPayments(bookingId: string): Promise<Payment[]> {
  const { data, error } = await supabaseAdmin().from('payments').select('*').eq('booking_id', bookingId).order('created_at')
  if (error) return []
  return (data ?? []) as Payment[]
}

/** Crea la order de Mercado Pago por el monto elegido y devuelve a dónde mandar al huésped. */
export async function startLinkPayment(b: BookingWithCabin, kind: 'deposit' | 'full' | 'balance'): Promise<{ url: string } | { error: string }> {
  if (!linkPayable(b)) return { error: 'Esta reserva ya no se puede pagar por este link.' }
  const opt = paymentOptions(b).choices.find((c) => c.kind === kind) ?? paymentOptions(b).choices[0]
  if (!opt) return { error: 'Esta reserva ya está pagada.' }

  const db = supabaseAdmin()
  const { data: row, error } = await db
    .from('payments')
    .insert({ booking_id: b.id, amount: opt.amount, kind: opt.kind, method: 'mercadopago', status: 'pending' })
    .select('id')
    .single()
  if (error || !row) return { error: 'No pudimos iniciar el pago. Intenta de nuevo en un momento.' }

  // La order vence en 1 hora, o antes si las fechas apartadas vencen antes.
  const left = b.status === 'pending' && b.expires_at ? Math.floor((Date.parse(b.expires_at) - Date.now()) / 60000) : 60
  if (left < 5) {
    await db.from('payments').delete().eq('id', row.id)
    return { error: 'El plazo para pagar esta reserva ya terminó. Escríbenos y la reactivamos.' }
  }
  try {
    const order = await createPaymentOrder({
      booking: b,
      cabinName: b.cabins?.name ?? 'Cabaña',
      amount: opt.amount,
      label: opt.label,
      key: row.id,
      expiresMinutes: Math.min(60, left),
    })
    if (!order.checkout_url) throw new Error('Mercado Pago no devolvió el link de pago')
    await db.from('payments').update({ mp_order_id: order.id }).eq('id', row.id)
    return { url: order.checkout_url }
  } catch (e) {
    console.error('startLinkPayment', e)
    await db.from('payments').update({ status: 'failed', note: String(e instanceof Error ? e.message : e).slice(0, 300) }).eq('id', row.id)
    return { error: 'Mercado Pago no respondió. Intenta de nuevo en un momento.' }
  }
}

/** Order pagada de un link (abono, total o saldo): suma el pago y confirma la reserva si estaba apartada. */
export async function applyLinkOrder(order: MPOrder, pay: Payment): Promise<Booking | null> {
  const db = supabaseAdmin()
  const load = async () => {
    const { data } = await db.from('bookings').select('*, cabins(name, slug)').eq('id', pay.booking_id).maybeSingle()
    return data as BookingWithCabin | null
  }
  if (!orderIsPaid(order)) return load()
  if (pay.status === 'paid') return load()

  const paid = Math.round(Number(order.total_paid_amount ?? order.total_amount))
  const paymentId = order.transactions?.payments?.[0]?.id ?? order.id
  // Marcamos el pago una sola vez (webhook y regreso del huésped pueden llegar juntos).
  const { data: claimed } = await db
    .from('payments')
    .update({ status: 'paid', amount: paid, mp_payment_id: paymentId, paid_at: new Date().toISOString() })
    .eq('id', pay.id)
    .neq('status', 'paid')
    .select('id')
  if (!claimed?.length) return load()

  const b = await load()
  if (!b) return null
  const cabinName = b.cabins?.name ?? 'Cabaña'
  const amountPaid = Math.min(b.total, b.amount_paid + paid)
  const due = b.total - amountPaid
  const who = `${b.guest_first_name} ${b.guest_last_name === '-' ? '' : b.guest_last_name}`.trim()
  const what = pay.kind === 'deposit' ? 'el abono' : pay.kind === 'balance' ? 'el saldo' : 'el total'

  if (order.currency && order.currency !== 'CLP') {
    await db.from('bookings').update({ admin_alert: `Pago por link en ${order.currency}: revisar.` }).eq('id', b.id)
  }

  if (b.status !== 'confirmed') {
    // Estaba apartada esperando el pago: ahora queda confirmada.
    const { data: up, error } = await db
      .from('bookings')
      .update({ status: 'confirmed', amount_paid: amountPaid, payment_method: 'mercadopago', paid_at: new Date().toISOString(), expires_at: null })
      .eq('id', b.id)
      .in('status', ['pending', 'expired', 'cancelled'])
      .select('*')
      .maybeSingle()
    if (error) {
      const alert = `Pagó ${what} (${formatCLP(paid)}) por Mercado Pago, pero las fechas ya están ocupadas: contactar al huésped y reembolsar.`
      await db.from('bookings').update({ amount_paid: amountPaid, admin_alert: alert }).eq('id', b.id)
      await sendOwnerAlert(`URGENTE: ${b.code} pagó sin fechas disponibles`, alert, b).catch(() => null)
      return load()
    }
    if (up) {
      await sendBookingConfirmed(up as Booking, cabinName).catch((e) => console.error(e))
      await sendOwnerAlert(
        `${who} pagó ${what}: reserva ${b.code} confirmada`,
        `${who} pagó ${formatCLP(paid)} por Mercado Pago (${what}) y su reserva en ${cabinName} quedó confirmada.${due > 0 ? ` Saldo por cobrar: ${formatCLP(due)}.` : ' Está pagada completa.'}`,
        up as Booking,
      ).catch(() => null)
    }
    return load()
  }

  // Ya estaba confirmada: es el saldo (o una parte).
  await db.from('bookings').update({ amount_paid: amountPaid, payment_method: 'mercadopago', paid_at: new Date().toISOString() }).eq('id', b.id)
  const fresh = await load()
  if (fresh) {
    await sendPaymentReceived(fresh, paid).catch((e) => console.error(e))
    await sendOwnerAlert(
      `${who} pagó ${what} de ${b.code}`,
      `${who} pagó ${formatCLP(paid)} por Mercado Pago.${due > 0 ? ` Todavía queda un saldo de ${formatCLP(due)}.` : ' La reserva quedó pagada completa.'}`,
      fresh,
    ).catch(() => null)
  }
  return fresh
}

/** Registro de un pago hecho fuera de la web (transferencia, efectivo…), para el historial. */
export async function logManualPayment(bookingId: string, delta: number, method: string) {
  if (!delta) return
  await supabaseAdmin()
    .from('payments')
    .insert({ booking_id: bookingId, amount: delta, kind: delta > 0 ? 'manual' : 'adjust', method: method || 'otro', status: 'paid', paid_at: new Date().toISOString(), note: 'Registrado en el panel' })
    .then(({ error }: { error: { message: string } | null }) => error && console.error('logManualPayment', error.message))
}

type MPSource = { orderId: string; paymentId: string; refundable: number; payRowId?: string; refunded: number }

/** De dónde se puede devolver plata por Mercado Pago (lo más reciente primero). */
async function mpSources(b: Booking): Promise<MPSource[]> {
  const rows = (await listPayments(b.id)).filter((p) => p.status === 'paid' && p.method === 'mercadopago' && p.mp_order_id && p.amount > 0)
  const out: MPSource[] = rows
    .map((p) => ({ orderId: p.mp_order_id!, paymentId: p.mp_payment_id ?? p.mp_order_id!, refundable: p.amount - p.refunded, payRowId: p.id, refunded: p.refunded }))
    .reverse()
  // Pago web original (antes de existir la tabla de pagos, o el checkout normal del sitio).
  if (b.mp_order_id && b.mp_payment_id && b.payment_method && !rows.some((p) => p.mp_order_id === b.mp_order_id)) {
    const fromRows = rows.reduce((n, p) => n + p.amount, 0)
    const legacy = Math.max(0, b.amount_paid - fromRows)
    if (legacy > 0) out.push({ orderId: b.mp_order_id, paymentId: b.mp_payment_id, refundable: legacy, refunded: 0 })
  }
  return out.filter((s) => s.refundable > 0)
}

/** Cuánto de lo pagado se puede devolver automáticamente por Mercado Pago. */
export async function mpRefundable(b: Booking) {
  return (await mpSources(b)).reduce((n, s) => n + s.refundable, 0)
}

/** Devuelve `amount` por Mercado Pago repartido entre los pagos de la reserva. Lanza error si falla. */
export async function refundBooking(b: Booking, amount: number, key: string) {
  let left = Math.round(amount)
  for (const s of await mpSources(b)) {
    if (left <= 0) break
    const part = Math.min(left, s.refundable)
    await refundOrder(s.orderId, { paymentId: s.paymentId, amount: part, key: `${key}-${s.orderId}`.slice(0, 64) })
    if (s.payRowId) await supabaseAdmin().from('payments').update({ refunded: s.refunded + part }).eq('id', s.payRowId)
    left -= part
  }
  if (left > 0) throw new Error(`Faltó devolver ${left} (no hay pagos de Mercado Pago suficientes)`)
}
