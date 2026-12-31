import 'server-only'
import { sendBookingConfirmed, sendOwnerAlert, sendPaymentReceived, sendReceiptReceived, sendReceiptRejected } from '@/lib/email'
import { env } from '@/lib/env'
import { clpPerUsd, usdWithSurcharge } from '@/lib/fx'
import { createPaymentOrder, orderIsPaid, refundOrder, type MPOrder } from '@/lib/mercadopago'
import { formatCLP } from '@/lib/money'
import { payViaOf, transferReady } from '@/lib/pay-via'
import { capturePayPalOrder, createPayPalOrder, getPayPalOrder, orderCapture, paypalConfigured, refundPayPalCapture, usdValue } from '@/lib/paypal'
import { RECEIPT_ALERT } from '@/lib/receipts'
import { getSettings } from '@/lib/settings'
import { supabaseAdmin } from '@/lib/supabase/admin'
import type { Booking } from '@/lib/types'
import { logError } from '@/lib/errors'

export type PaymentKind = 'deposit' | 'full' | 'balance' | 'manual' | 'adjust'

export type Payment = {
  id: string
  booking_id: string
  amount: number
  kind: PaymentKind | string
  method: string
  /** review = comprobante de transferencia esperando que lo aprueben en el panel */
  status: 'pending' | 'paid' | 'failed' | 'review' | string
  mp_order_id: string | null
  mp_payment_id: string | null
  refunded: number
  note: string | null
  paid_at: string | null
  created_at: string
  /** PayPal (si la base ya tiene esas columnas). */
  paypal_order_id?: string | null
  paypal_capture_id?: string | null
  currency?: string | null
  amount_foreign?: number | string | null
  surcharge_percent?: number | null
  /** Comprobante de la transferencia (bucket privado "comprobantes"). */
  receipt_path?: string | null
  receipt_name?: string | null
  receipt_at?: string | null
}

export type PayMethod = 'mercadopago' | 'paypal'
export const METHOD_NAME: Record<string, string> = { mercadopago: 'Mercado Pago', paypal: 'PayPal', transferencia: 'transferencia' }
export const RECEIPTS_BUCKET = 'comprobantes'

/** Lo que se le muestra al huésped si puede elegir PayPal: recargo y dólar del día. null = no se ofrece. */
export async function paypalOffer(): Promise<{ surcharge: number; rate: number; clientId: string } | null> {
  const clientId = await paypalClientId()
  if (!clientId) return null
  const s = await getSettings()
  const rate = await clpPerUsd()
  return rate ? { surcharge: Math.max(0, Number(s.paypal_surcharge_percent) || 0), rate, clientId } : null
}

/** Client ID público de PayPal si el pago con PayPal está activo (para mostrar su marca oficial). */
export async function paypalClientId(): Promise<string | null> {
  if (!paypalConfigured()) return null
  const s = await getSettings()
  return s.paypal_enabled ? (process.env.PAYPAL_CLIENT_ID ?? null) : null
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

/** Las opciones con los textos que ve el huésped. */
export function payChoices(b: Booking, transfer = false) {
  const opt = paymentOptions(b)
  return opt.choices.map((c) => ({
    kind: c.kind as string,
    amount: c.amount as number,
    title: c.kind === 'deposit' ? c.label : c.kind === 'balance' ? 'Saldo' : opt.deposit ? 'Pagar el total' : 'Total',
    hint:
      c.kind === 'deposit'
        ? `Asegura tus fechas. El resto (${formatCLP(b.total - c.amount)}) ${transfer ? 'lo transfieres después' : 'se paga al llegar'}.`
        : c.kind === 'balance'
          ? 'Y tu reserva queda pagada completa.'
          : opt.deposit
            ? 'En un solo pago y listo.'
            : b.status === 'confirmed'
              ? 'Y tu reserva queda pagada completa.'
              : transfer
                ? 'Tu reserva queda confirmada apenas validemos el comprobante.'
                : 'Tu reserva queda confirmada al instante.',
  }))
}

export async function listPayments(bookingId: string): Promise<Payment[]> {
  const { data, error } = await supabaseAdmin().from('payments').select('*').eq('booking_id', bookingId).order('created_at')
  if (error) return []
  return (data ?? []) as Payment[]
}

/** Crea la order de Mercado Pago por el monto elegido y devuelve a dónde mandar al huésped. */
export async function startLinkPayment(b: BookingWithCabin, kind: 'deposit' | 'full' | 'balance', method: PayMethod = 'mercadopago'): Promise<{ url: string } | { error: string }> {
  if (!linkPayable(b)) return { error: 'Esta reserva ya no se puede pagar por este link.' }
  // El medio lo decide el panel: si eligieron uno, el huésped no puede cambiarlo.
  const via = payViaOf(b, transferReady(await getSettings()))
  if (via === 'transferencia') return { url: `/reserva/${b.id}/transferencia?opcion=${kind}` }
  if (via === 'mercadopago') method = 'mercadopago'
  if (via === 'paypal' && (await paypalClientId())) method = 'paypal'
  const opt = paymentOptions(b).choices.find((c) => c.kind === kind) ?? paymentOptions(b).choices[0]
  if (!opt) return { error: 'Esta reserva ya está pagada.' }
  if (method === 'paypal') return startPayPalPayment(b, opt)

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
    await logError({ category: 'pago', message: `${b.code}: Mercado Pago no creó el link de pago (${formatCLP(opt.amount)})`, error: e, bookingId: b.id, context: { reserva: b.code, monto: opt.amount, tipo: opt.kind } })
    await db.from('payments').update({ status: 'failed', note: String(e instanceof Error ? e.message : e).slice(0, 300) }).eq('id', row.id)
    return { error: 'Mercado Pago no respondió. Intenta de nuevo en un momento.' }
  }
}

/** PayPal: crea la fila del pago y la order en dólares (monto en pesos + recargo, al dólar del día). */
async function startPayPalPayment(b: BookingWithCabin, opt: { kind: string; amount: number; label: string }): Promise<{ url: string } | { error: string }> {
  const offer = await paypalOffer()
  if (!offer) return { error: 'El pago con PayPal no está disponible en este momento. Puedes pagar con Mercado Pago.' }
  const left = b.status === 'pending' && b.expires_at ? Math.floor((Date.parse(b.expires_at) - Date.now()) / 60000) : 60
  if (left < 5) return { error: 'El plazo para pagar esta reserva ya terminó. Escríbenos y la reactivamos.' }

  const usd = usdWithSurcharge(opt.amount, offer.surcharge, offer.rate)
  const db = supabaseAdmin()
  const { data: row, error } = await db
    .from('payments')
    .insert({ booking_id: b.id, amount: opt.amount, kind: opt.kind, method: 'paypal', status: 'pending', currency: 'USD', amount_foreign: usd, fx_rate: offer.rate, surcharge_percent: offer.surcharge })
    .select('id')
    .single()
  if (error || !row) {
    await logError({ category: 'pago', message: `${b.code}: no se pudo registrar el pago con PayPal (¿falta el SQL de PayPal?)`, error: error ?? undefined, bookingId: b.id })
    return { error: 'No pudimos iniciar el pago con PayPal. Intenta con Mercado Pago.' }
  }
  const back = `${env.siteUrl()}/api/paypal/vuelta?p=${row.id}`
  try {
    const order = await createPayPalOrder({
      usd,
      description: `${b.cabins?.name ?? 'Cabaña'} · ${b.code} · ${opt.label}`,
      customId: b.id,
      invoiceId: row.id,
      returnUrl: back,
      cancelUrl: `${back}&cancelado=1`,
    })
    await db.from('payments').update({ paypal_order_id: order.id }).eq('id', row.id)
    return { url: order.approveUrl }
  } catch (e) {
    await logError({ category: 'pago', message: `${b.code}: PayPal no creó el pago (USD ${usdValue(usd)})`, error: e, bookingId: b.id, context: { reserva: b.code, monto: opt.amount, usd, tipo: opt.kind } })
    await db.from('payments').update({ status: 'failed', note: String(e instanceof Error ? e.message : e).slice(0, 300) }).eq('id', row.id)
    return { error: 'PayPal no respondió. Intenta de nuevo en un momento o paga con Mercado Pago.' }
  }
}

/**
 * Revisa un pago de PayPal: si el huésped ya lo aprobó, lo cobra y lo suma a la reserva.
 * Idempotente (regreso del huésped, la página de la reserva y el cron pueden llamarlo).
 */
export async function finishPayPalPayment(payId: string): Promise<{ status: 'paid' | 'pending' | 'unpaid'; bookingId: string | null }> {
  const db = supabaseAdmin()
  const { data } = await db.from('payments').select('*').eq('id', payId).maybeSingle()
  const pay = data as Payment | null
  if (!pay) return { status: 'unpaid', bookingId: null }
  if (pay.status === 'paid') return { status: 'paid', bookingId: pay.booking_id }
  if (!pay.paypal_order_id || pay.status === 'failed') return { status: 'unpaid', bookingId: pay.booking_id }

  let order = await getPayPalOrder(pay.paypal_order_id)
  if (order.status === 'APPROVED') order = await capturePayPalOrder(order.id)
  const cap = orderCapture(order)
  if (order.status !== 'COMPLETED' || !cap) return { status: 'unpaid', bookingId: pay.booking_id }
  if (cap.status === 'PENDING') {
    await db.from('payments').update({ paypal_capture_id: cap.id, note: 'PayPal está revisando el pago' }).eq('id', pay.id)
    return { status: 'pending', bookingId: pay.booking_id }
  }
  if (cap.status !== 'COMPLETED') return { status: 'unpaid', bookingId: pay.booking_id }

  const usd = Number(cap.amount?.value ?? 0)
  const expected = Number(pay.amount_foreign ?? 0)
  const ok = cap.amount?.currency_code === 'USD' && usd + 0.01 >= expected
  await applyPayment(pay, {
    paid: pay.amount,
    method: 'paypal',
    set: { paypal_capture_id: cap.id, note: `USD ${usdValue(usd)}${pay.surcharge_percent ? ` (recargo ${pay.surcharge_percent}% incluido)` : ''}` },
    alert: ok ? null : `Pago por PayPal de USD ${usdValue(usd)} (se esperaban USD ${usdValue(expected)}): revisar.`,
  })
  if (!ok) await logError({ category: 'pago', message: `Pago por PayPal de USD ${usdValue(usd)}, se esperaban USD ${usdValue(expected)}`, bookingId: pay.booking_id, context: { captura: cap } })
  return { status: 'paid', bookingId: pay.booking_id }
}

/** Order pagada de un link de Mercado Pago (abono, total o saldo). */
export async function applyLinkOrder(order: MPOrder, pay: Payment): Promise<Booking | null> {
  if (!orderIsPaid(order) || pay.status === 'paid') {
    const { data } = await supabaseAdmin().from('bookings').select('*, cabins!bookings_cabin_id_fkey(name, slug)').eq('id', pay.booking_id).maybeSingle()
    return data as BookingWithCabin | null
  }
  return applyPayment(pay, {
    paid: Math.round(Number(order.total_paid_amount ?? order.total_amount)),
    method: 'mercadopago',
    set: { mp_payment_id: order.transactions?.payments?.[0]?.id ?? order.id },
    alert: order.currency && order.currency !== 'CLP' ? `Pago por link en ${order.currency}: revisar.` : null,
  })
}

/**
 * Pago recibido (abono, total o saldo): lo suma y confirma la reserva si estaba apartada.
 * quiet = lo aprobó alguien en el panel, así que no hace falta avisarles a ustedes.
 */
async function applyPayment(pay: Payment, r: { paid: number; method: PayMethod | 'transferencia'; set: Record<string, unknown>; alert: string | null; quiet?: boolean }): Promise<Booking | null> {
  const db = supabaseAdmin()
  const load = async () => {
    const { data } = await db.from('bookings').select('*, cabins!bookings_cabin_id_fkey(name, slug)').eq('id', pay.booking_id).maybeSingle()
    return data as BookingWithCabin | null
  }
  const paid = r.paid
  const via = METHOD_NAME[r.method]
  // Marcamos el pago una sola vez (webhook y regreso del huésped pueden llegar juntos).
  const { data: claimed } = await db
    .from('payments')
    .update({ status: 'paid', amount: paid, paid_at: new Date().toISOString(), ...r.set })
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

  if (r.alert) await db.from('bookings').update({ admin_alert: r.alert }).eq('id', b.id)

  if (b.status !== 'confirmed') {
    // Estaba apartada esperando el pago: ahora queda confirmada.
    const { data: up, error } = await db
      .from('bookings')
      .update({ status: 'confirmed', amount_paid: amountPaid, payment_method: r.method, paid_at: new Date().toISOString(), expires_at: null })
      .eq('id', b.id)
      .in('status', ['pending', 'expired', 'cancelled'])
      .select('*')
      .maybeSingle()
    if (error) {
      const alert = `Pagó ${what} (${formatCLP(paid)}) por ${via}, pero las fechas ya están ocupadas: contactar al huésped y reembolsar.`
      await logError({ category: 'pago', message: `${b.code}: ${alert}`, error, bookingId: b.id })
      await db.from('bookings').update({ amount_paid: amountPaid, admin_alert: alert }).eq('id', b.id)
      await sendOwnerAlert(`URGENTE: ${b.code} pagó sin fechas disponibles`, alert, b).catch(() => null)
      return load()
    }
    if (up) {
      await sendBookingConfirmed(up as Booking, cabinName).catch((e) => console.error(e))
      if (b.source === 'manual') await sendPaymentReceived({ ...(up as Booking), cabins: b.cabins }, paid).catch((e) => console.error(e))
      if (!r.quiet) await sendOwnerAlert(
        `${who} pagó ${what}: reserva ${b.code} confirmada`,
        `${who} pagó ${formatCLP(paid)} por ${via} (${what}) y su reserva en ${cabinName} quedó confirmada.${due > 0 ? ` Saldo por cobrar: ${formatCLP(due)}.` : ' Está pagada completa.'}`,
        up as Booking,
      ).catch(() => null)
    }
    return load()
  }

  // Ya estaba confirmada: es el saldo (o una parte).
  await db.from('bookings').update({ amount_paid: amountPaid, payment_method: r.method, paid_at: new Date().toISOString() }).eq('id', b.id)
  const fresh = await load()
  if (fresh) {
    await sendPaymentReceived(fresh, paid).catch((e) => console.error(e))
    if (!r.quiet) await sendOwnerAlert(
      `${who} pagó ${what} de ${b.code}`,
      `${who} pagó ${formatCLP(paid)} por ${via}.${due > 0 ? ` Todavía queda un saldo de ${formatCLP(due)}.` : ' La reserva quedó pagada completa.'}`,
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

type RefundSource = { provider: PayMethod; orderId: string; paymentId: string; refundable: number; payRowId?: string; refunded: number; usdPerClp?: number }

/** De dónde se puede devolver plata automáticamente (Mercado Pago o PayPal; lo más reciente primero). */
async function refundSources(b: Booking): Promise<RefundSource[]> {
  const rows = (await listPayments(b.id)).filter((p) => p.status === 'paid' && p.amount > 0)
  const mp = rows.filter((p) => p.method === 'mercadopago' && p.mp_order_id)
  const out: RefundSource[] = rows
    .filter((p) => (p.method === 'mercadopago' && p.mp_order_id) || (p.method === 'paypal' && p.paypal_capture_id && Number(p.amount_foreign) > 0))
    .map((p): RefundSource =>
      p.method === 'paypal'
        ? {
            provider: 'paypal',
            orderId: p.paypal_order_id ?? '',
            paymentId: p.paypal_capture_id!,
            refundable: p.amount - p.refunded,
            payRowId: p.id,
            refunded: p.refunded,
            // El recargo de PayPal no se devuelve: solo los dólares que corresponden a los pesos.
            usdPerClp: Number(p.amount_foreign) / (1 + (Number(p.surcharge_percent) || 0) / 100) / p.amount,
          }
        : { provider: 'mercadopago', orderId: p.mp_order_id!, paymentId: p.mp_payment_id ?? p.mp_order_id!, refundable: p.amount - p.refunded, payRowId: p.id, refunded: p.refunded },
    )
    .reverse()
  // Pago web original (antes de existir la tabla de pagos, o el checkout normal del sitio).
  if (b.mp_order_id && b.mp_payment_id && b.payment_method && !mp.some((p) => p.mp_order_id === b.mp_order_id)) {
    const fromRows = rows.reduce((n, p) => n + p.amount, 0)
    const legacy = Math.max(0, b.amount_paid - fromRows)
    if (legacy > 0) out.push({ provider: 'mercadopago', orderId: b.mp_order_id, paymentId: b.mp_payment_id, refundable: legacy, refunded: 0 })
  }
  return out.filter((s) => s.refundable > 0)
}

/** Por dónde se devolvería: "Mercado Pago", "PayPal" o ambos. */
export async function refundVia(b: Booking) {
  const p = new Set((await refundSources(b)).map((s) => METHOD_NAME[s.provider]))
  return [...p].join(' y ') || 'Mercado Pago'
}

/** Cuánto de lo pagado se puede devolver automáticamente (Mercado Pago + PayPal). */
export async function mpRefundable(b: Booking) {
  return (await refundSources(b)).reduce((n, s) => n + s.refundable, 0)
}

/** Devuelve `amount` (pesos) repartido entre los pagos de la reserva. Lanza error si falla. */
export async function refundBooking(b: Booking, amount: number, key: string) {
  let left = Math.round(amount)
  for (const s of await refundSources(b)) {
    if (left <= 0) break
    const part = Math.min(left, s.refundable)
    if (s.provider === 'paypal') await refundPayPalCapture(s.paymentId, Math.floor(part * (s.usdPerClp ?? 0) * 100) / 100, `${key}-${s.payRowId}`)
    else await refundOrder(s.orderId, { paymentId: s.paymentId, amount: part, key: `${key}-${s.orderId}`.slice(0, 64) })
    if (s.payRowId) await supabaseAdmin().from('payments').update({ refunded: s.refunded + part }).eq('id', s.payRowId)
    left -= part
  }
  if (left > 0) throw new Error(`Faltó devolver ${left} (no hay pagos suficientes para devolver automáticamente)`)
}

/** Pagos de PayPal que quedaron a medias (el huésped aprobó pero no volvió al sitio): los cobra. */
export async function reconcilePayPal() {
  if (!paypalConfigured()) return 0
  const since = new Date(Date.now() - 6 * 3600_000).toISOString()
  const { data, error } = await supabaseAdmin().from('payments').select('id').eq('method', 'paypal').eq('status', 'pending').not('paypal_order_id', 'is', null).gte('created_at', since).limit(20)
  if (error) return 0
  let n = 0
  for (const row of data ?? []) {
    const r = await finishPayPalPayment(row.id).catch(async (e) => (await logError({ category: 'pago', message: 'No se pudo revisar/cobrar un pago de PayPal pendiente', error: e, context: { pago: row.id } }), null))
    if (r?.status === 'paid') n++
  }
  return n
}

/* ---------------- Transferencias con comprobante ---------------- */

/**
 * El huésped subió el comprobante de una transferencia que todavía no está acreditada: queda en revisión
 * y sus fechas no se liberan mientras tanto. Los datos ya vienen validados por la acción de la página.
 */
export async function submitReceipt(b: BookingWithCabin, o: { kind: string; amount: number; path: string; name: string }): Promise<{ ok: true } | { error: string }> {
  const db = supabaseAdmin()
  if (b.status === 'pending') {
    const { data: kept } = await db
      .from('bookings')
      .update({ expires_at: new Date(Date.now() + 30 * 86_400_000).toISOString() })
      .eq('id', b.id)
      .eq('status', 'pending')
      .gt('expires_at', new Date().toISOString())
      .select('id')
    if (!kept?.length) return { error: 'El plazo para pagar esta reserva ya terminó. Escríbenos y la reactivamos.' }
  }
  const { error } = await db.from('payments').insert({
    booking_id: b.id,
    amount: o.amount,
    kind: o.kind,
    method: 'transferencia',
    status: 'review',
    receipt_path: o.path,
    receipt_name: o.name,
    receipt_at: new Date().toISOString(),
  })
  if (error) {
    if (b.status === 'pending') await db.from('bookings').update({ expires_at: b.expires_at }).eq('id', b.id).eq('status', 'pending')
    if (error.code === '23505') return { error: 'Ya tenemos un comprobante tuyo en revisión.' }
    await logError({ category: 'pago', message: `${b.code}: no se pudo guardar el comprobante de transferencia`, error, bookingId: b.id })
    return { error: 'No pudimos guardar tu comprobante. Intenta de nuevo en un momento.' }
  }
  await db.from('bookings').update({ admin_alert: RECEIPT_ALERT }).eq('id', b.id).is('admin_alert', null)
  const who = `${b.guest_first_name} ${b.guest_last_name === '-' ? '' : b.guest_last_name}`.trim()
  await sendReceiptReceived(b, o.amount).catch((e) => console.error(e))
  await sendOwnerAlert(
    `${who} subió un comprobante (${b.code})`,
    `${who} avisó una transferencia de ${formatCLP(o.amount)}. Revisa que haya llegado a la cuenta y apruébala en el detalle de la reserva: ahí se acredita el pago y le llegan los correos.`,
    b,
  ).catch(() => null)
  return { ok: true }
}

async function closeReceiptAlert(bookingId: string) {
  await supabaseAdmin().from('bookings').update({ admin_alert: null }).eq('id', bookingId).eq('admin_alert', RECEIPT_ALERT)
}

/** Aprueba (con el monto que realmente llegó) o rechaza un comprobante en revisión. */
export async function reviewReceipt(payId: string, r: { approve: true; amount: number } | { approve: false; reason: string }): Promise<{ ok: true; booking: Booking } | { error: string }> {
  const db = supabaseAdmin()
  const { data } = await db.from('payments').select('*, bookings(*, cabins!bookings_cabin_id_fkey(name, slug))').eq('id', payId).maybeSingle()
  const row = data as (Payment & { bookings: BookingWithCabin | null }) | null
  if (!row?.bookings || row.status !== 'review') return { error: 'Ese comprobante ya fue revisado.' }
  const { bookings: b, ...pay } = row

  if (r.approve) {
    if (b.status === 'cancelled') return { error: 'La reserva está cancelada: no se puede acreditar el pago.' }
    const due = Math.max(0, b.total - b.amount_paid)
    if (r.amount <= 0) return { error: 'Escribe el monto que llegó.' }
    if (r.amount > due) return { error: `El monto no puede ser mayor que el saldo (${formatCLP(due)}).` }
    await closeReceiptAlert(b.id)
    const fresh = await applyPayment(pay as Payment, { paid: r.amount, method: 'transferencia', set: {}, alert: null, quiet: true })
    if (!fresh || fresh.status !== 'confirmed') return { error: 'El pago quedó registrado, pero esas fechas ya están ocupadas. Contacta al huésped.' }
    return { ok: true, booking: fresh }
  }

  const { data: claimed, error } = await db.from('payments').update({ status: 'failed', note: r.reason || 'Comprobante rechazado' }).eq('id', payId).eq('status', 'review').select('id')
  if (error || !claimed?.length) return { error: 'Ese comprobante ya fue revisado.' }
  await closeReceiptAlert(b.id)
  if (b.status === 'pending') {
    const hours = Math.min(168, Math.max(1, (await getSettings()).payment_link_hours || 24))
    b.expires_at = new Date(Date.now() + hours * 3600_000).toISOString()
    await db.from('bookings').update({ expires_at: b.expires_at }).eq('id', b.id).eq('status', 'pending')
  }
  if (b.status === 'pending' || b.status === 'confirmed') await sendReceiptRejected(b, r.reason).catch((e) => console.error(e))
  return { ok: true, booking: b }
}

/** ¿Hay un comprobante esperando revisión? */
export async function receiptInReview(bookingId: string): Promise<boolean> {
  const { data } = await supabaseAdmin().from('payments').select('id').eq('booking_id', bookingId).eq('status', 'review').limit(1)
  return !!data?.length
}
