'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { requireAdmin } from '@/lib/admin-auth'
import { getBusyRanges, getQuote } from '@/lib/data'
import { addDays, diffDays, formatDateShort, isISODate } from '@/lib/dates'
import { formatCLP } from '@/lib/money'
import { isEmail, resendConfirmation, sendBookingCancelled, sendBookingConfirmed, sendEmail, sendPaymentLink, sendPaymentReceived } from '@/lib/email'
import { renderTemplate, TEMPLATES, type TemplateId } from '@/lib/emails/templates'
import { env } from '@/lib/env'
import { getSettings } from '@/lib/settings'
import { listPayments, logManualPayment, paypalClientId, receiptInReview, RECEIPTS_BUCKET, reviewReceipt, type Payment } from '@/lib/payments'
import { isPayVia, transferReady } from '@/lib/pay-via'
import { GUEST_TBD, partyGuests, splitParty } from '@/lib/guests'
import { sampleBooking } from '@/lib/emails/sample'
import type { Booking } from '@/lib/types'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { supabaseServer } from '@/lib/supabase/server'
import { syncChannels } from '@/lib/sync'
import { toAdminBooking } from './_lib/queries'
import { BLOCK_CATEGORIES, CHANNEL_NAME, type ActionResult, type AdminBooking, type BlockCategory, type BlockGuest } from './_components/model'
import { cabinHints, processInboundEmail, rotateEmailInboxToken } from '@/lib/channel-inbox'
import { matchCabin, parseChannelEmail, type ParsedEmail } from '@/lib/channel-email'

const fail = (error: string): ActionResult => ({ ok: false, error })
const done = (message?: string, id?: string, ids?: string[]): ActionResult => {
  revalidatePath('/admin', 'layout')
  return { ok: true, message, id, ids }
}

// ---------------------------------------------------------------- Sesión
export async function signOut() {
  const supabase = await supabaseServer()
  await supabase.auth.signOut()
  redirect('/admin/login')
}

// ---------------------------------------------------------------- Canales
export async function syncNowAction(): Promise<ActionResult> {
  await requireAdmin()
  const results = await syncChannels()
  if (!results.length) return fail('Aún no has conectado calendarios de Booking o Airbnb (sección Booking / Airbnb).')
  const failed = results.filter((r) => !r.ok)
  if (failed.length) {
    // Decimos cuál falló: "Cabaña 2 · Booking.com"
    const { data: feeds } = await supabaseAdmin().from('channel_feeds').select('id, channel, cabins(name)').in('id', failed.map((f) => f.feedId))
    const name = (id: string) => {
      const f = (feeds ?? []).find((x) => x.id === id) as { channel: string; cabins: { name: string } | null } | undefined
      return f ? `${f.cabins?.name ?? 'Cabaña'} · ${f.channel === 'booking' ? 'Booking.com' : f.channel === 'airbnb' ? 'Airbnb' : f.channel}` : 'un calendario'
    }
    const okN = results.length - failed.length
    return fail(`${okN} de ${results.length} calendarios al día. No se pudo leer ${failed.map((f) => name(f.feedId)).join(', ')}: ${failed[0].error}`)
  }
  const events = results.reduce((n, r) => n + r.events, 0)
  return done(`Listo: ${results.length} calendarios al día (${events} reservas de Booking y Airbnb).`)
}

// ---------------------------------------------------------------- Cotizar / disponibilidad
export type QuoteResult =
  | { ok: true; nights: number; subtotal: number; cleaningFee: number; total: number; minNights: number; unpriced: boolean; conflicts: string[] }
  | { ok: false; error: string }

export async function quoteAction(cabinId: string, checkIn: string, checkOut: string): Promise<QuoteResult> {
  await requireAdmin()
  if (!isISODate(checkIn) || !isISODate(checkOut) || checkOut <= checkIn) return { ok: false, error: 'Fechas inválidas' }
  const db = supabaseAdmin()
  const [q, busy] = await Promise.all([
    getQuote(cabinId, checkIn, checkOut),
    db.rpc('cabin_busy_ranges', { p_cabin: cabinId, p_from: checkIn, p_to: checkOut }),
  ])
  const conflicts = ((busy.data ?? []) as { start_date: string; end_date: string; kind: string }[]).map((r) => {
    const k = r.kind === 'booking' ? 'otra reserva' : r.kind === 'block' ? 'un bloqueo' : r.kind === 'airbnb' ? 'Airbnb' : r.kind === 'hospitable' ? 'una reserva de Airbnb/Booking' : 'Booking.com'
    return `${k} (${r.start_date} → ${r.end_date})`
  })
  return {
    ok: true,
    nights: q.nights,
    subtotal: q.subtotal,
    cleaningFee: q.cleaning_fee,
    total: q.total,
    minNights: q.min_nights,
    unpriced: q.has_unpriced,
    conflicts,
  }
}

// ---------------------------------------------------------------- Reservas
const NewBooking = z.object({
  /** Con más de una (un grupo en ambas cabañas) se crea una reserva por cabaña y se reparten personas, total y abono. */
  cabinIds: z.array(z.string().uuid('Elige una cabaña')).min(1, 'Elige una cabaña').max(10),
  checkIn: z.string().refine(isISODate, 'Elige la llegada'),
  checkOut: z.string().refine(isISODate, 'Elige la salida'),
  guests: z.number().int().min(1).max(40),
  firstName: z.string().trim().default(''),
  lastName: z.string().trim().default(''),
  phone: z.string().trim().default(''),
  email: z.string().trim().default(''),
  sendEmail: z.boolean().default(false),
  total: z.number().int().min(0),
  amountPaid: z.number().int().min(0),
  /** Con qué pagó o va a pagar. */
  payVia: z.string().refine(isPayVia, 'Elige el medio de pago'),
  notes: z.string().trim().default(''),
  /** Link de pago: la reserva queda apartada hasta que pague (abono o total). */
  payLink: z.boolean().default(false),
  depositAmount: z.number().int().min(0).nullable().default(null),
  /** Con link: el huésped completa sus datos al abrirlo. */
  guestFills: z.boolean().default(false),
})

/** Reparte un monto en partes iguales; lo que sobra va en las primeras. */
const splitAmount = (n: number, parts: number) => Array.from({ length: parts }, (_, i) => Math.floor(n / parts) + (i < n % parts ? 1 : 0))

export async function createManualBookingAction(input: z.input<typeof NewBooking>): Promise<ActionResult> {
  await requireAdmin()
  const p = NewBooking.safeParse(input)
  if (!p.success) return fail(p.error.issues[0]?.message ?? 'Revisa los datos')
  const m = p.data
  if (m.checkOut <= m.checkIn) return fail('La salida debe ser después de la llegada.')
  const guestFills = m.payLink && m.guestFills
  if (!guestFills && !m.firstName) return fail('Escribe el nombre del huésped')
  const st = await getSettings()
  if (m.payLink && m.total <= 0) return fail('Escribe el total para poder generar el link de pago.')
  if (m.payLink && m.payVia === 'transferencia' && !transferReady(st)) return fail('Primero agrega los datos de tu cuenta en Configuración → Transferencias.')
  if (m.payLink && m.payVia === 'paypal' && !(await paypalClientId())) return fail('PayPal no está activado. Actívalo en Configuración o elige otro medio.')
  if (m.payLink && !['transferencia', 'mercadopago', 'paypal'].includes(m.payVia)) return fail('Con link se puede pagar por transferencia, Mercado Pago o PayPal.')
  const db = supabaseAdmin()
  const cabinIds = [...new Set(m.cabinIds)]
  const { data: found } = await db.from('cabins').select('id, name, capacity').in('id', cabinIds).order('sort_order')
  const cabins = (found ?? []) as { id: string; name: string; capacity: number }[]
  if (cabins.length !== cabinIds.length) return fail('Elige una cabaña')
  const several = cabins.length > 1
  for (const c of cabins) {
    const { data: busy } = await db.rpc('cabin_busy_ranges', { p_cabin: c.id, p_from: m.checkIn, p_to: m.checkOut })
    if (busy && busy.length) return fail(several ? `Esas fechas ya están ocupadas en ${c.name}.` : 'Esas fechas ya están ocupadas en esa cabaña.')
  }
  // Intentos vencidos sin pagar siguen "pendientes" hasta la limpieza: los cerramos para que no choquen.
  await db.from('bookings').update({ status: 'expired' }).in('cabin_id', cabinIds).eq('status', 'pending').lte('expires_at', new Date().toISOString())
  const nights = diffDays(m.checkIn, m.checkOut)
  const link = m.payLink
  const hours = Math.min(168, Math.max(1, st.payment_link_hours || 24))
  const paid = link ? 0 : Math.min(m.amountPaid, m.total)
  const deposit = link && m.depositAmount && m.depositAmount > 0 && m.depositAmount < m.total ? m.depositAmount : null
  const people = several ? splitParty({ adults: m.guests, children: 0, pets: 0 }, cabins.map((c) => c.capacity)).map((p) => Math.max(1, partyGuests(p))) : [m.guests]
  const totals = splitAmount(m.total, cabins.length)
  const paids = splitAmount(paid, cabins.length)
  const deposits = splitAmount(deposit ?? 0, cabins.length)
  // Un solo insert: se crean todas o ninguna.
  const { data: rows, error } = await db
    .from('bookings')
    .insert(cabins.map((c, i) => ({
      cabin_id: c.id,
      check_in: m.checkIn,
      check_out: m.checkOut,
      guests: people[i],
      guest_first_name: m.firstName || GUEST_TBD,
      guest_last_name: m.lastName || '-',
      guest_email: m.email || '-',
      guest_phone: m.phone || '-',
      internal_notes: m.notes || null,
      price_per_night: nights ? Math.round(totals[i] / nights) : totals[i],
      subtotal: totals[i],
      cleaning_fee: 0,
      total: totals[i],
      amount_paid: paids[i],
      payment_method: paids[i] > 0 ? m.payVia : null,
      status: link ? 'pending' : 'confirmed',
      source: 'manual',
      paid_at: paids[i] > 0 ? new Date().toISOString() : null,
      send_emails: link ? isEmail(m.email) : m.sendEmail && isEmail(m.email),
      ...(link ? { expires_at: new Date(Date.now() + hours * 3600_000).toISOString(), ...(deposit ? { deposit_amount: deposits[i] } : {}) } : {}),
    })))
    .select('*')
  if (error) {
    if (error.message.includes('deposit_amount')) return fail('Falta actualizar la base de datos para los links de pago (corre el SQL de pagos en Supabase).')
    return fail(error.message.includes('bookings_no_overlap') ? 'Esas fechas ya están ocupadas.' : error.message)
  }
  const created = cabins.map((c) => (rows as Booking[]).find((r) => r.cabin_id === c.id)!)
  const ids = created.map((b) => b.id)
  const codes = created.map((b) => b.code).join(' y ')
  // Aparte: si todavía no se corre el SQL de transferencias, la reserva igual se crea.
  const { error: viaErr } = await db.from('bookings').update({ pay_via: m.payVia }).in('id', ids)
  if (link) {
    let sent = ''
    if (m.sendEmail && isEmail(m.email)) {
      let ok = true
      for (const id of ids) ok = !!(await sendPaymentLink(id).catch(() => null))?.ok && ok
      sent = ok ? ` Le enviamos ${several ? 'los links' : 'el link'} por correo.` : ` No se pudo enviar el correo: comparte ${several ? 'los links' : 'el link'} por WhatsApp.`
    }
    return done(`${several ? 'Reservas' : 'Reserva'} ${codes} ${several ? 'apartadas' : 'apartada'} por ${hours} h esperando el pago.${sent}`, ids[0], ids)
  }
  for (const [i, id] of ids.entries()) if (paids[i] > 0) await logManualPayment(id, paids[i], m.payVia)
  let note = ''
  if (m.sendEmail && isEmail(m.email)) {
    for (const [i, b] of created.entries()) {
      const booking = { ...b, pay_via: viaErr ? null : m.payVia } as Booking
      await sendBookingConfirmed(booking, '').catch((e) => console.error(e))
      if (paids[i] > 0) await sendPaymentReceived(booking, paids[i]).catch((e) => console.error(e))
    }
    note = paid > 0 ? ' Le enviamos la confirmación y el pago recibido por correo.' : ' Le enviamos la confirmación por correo.'
  }
  return done(`${several ? 'Reservas' : 'Reserva'} ${codes} ${several ? 'creadas, una por cabaña' : 'creada'}.${note}`, ids[0], ids)
}

const Patch = z.object({
  guest_first_name: z.string().trim().min(1).optional(),
  guest_last_name: z.string().trim().optional(),
  guest_phone: z.string().trim().optional(),
  guest_email: z.string().trim().optional(),
  guests: z.number().int().min(1).max(20).optional(),
  arrival_window: z.string().trim().optional(),
  internal_notes: z.string().trim().optional(),
  total: z.number().int().min(0).optional(),
})

export async function updateBookingAction(id: string, patch: z.input<typeof Patch>): Promise<ActionResult> {
  await requireAdmin()
  const p = Patch.safeParse(patch)
  if (!p.success) return fail('Revisa los datos')
  const db = supabaseAdmin()
  // Si recién ahora le ponen un correo, desde aquí en adelante recibe los correos de su reserva.
  let addedEmail = false
  if (isEmail(p.data.guest_email)) {
    const { data: prev } = await db.from('bookings').select('guest_email').eq('id', id).maybeSingle()
    addedEmail = !!prev && !isEmail(prev.guest_email)
  }
  const { error } = await db.from('bookings').update({ ...p.data, ...(addedEmail ? { send_emails: true } : {}) }).eq('id', id)
  if (error) return fail(error.message)
  return done(addedEmail ? 'Cambios guardados. Ahora le llegarán los correos de su reserva.' : 'Cambios guardados.')
}

/**
 * Deja en `amountPaid` lo pagado en total. Si la reserva estaba apartada, el pago la confirma,
 * y si subió lo pagado, al huésped le llegan los correos que correspondan.
 */
export async function setPaymentAction(id: string, amountPaid: number, method: string): Promise<ActionResult> {
  await requireAdmin()
  if (!Number.isFinite(amountPaid) || amountPaid < 0) return fail('Monto inválido')
  const db = supabaseAdmin()
  const { data } = await db.from('bookings').select('*, cabins!bookings_cabin_id_fkey(name, slug)').eq('id', id).maybeSingle()
  const b = data as (Booking & { cabins: { name: string; slug: string } | null }) | null
  if (!b) return fail('Reserva no encontrada')
  if (b.status !== 'confirmed' && b.status !== 'pending') return fail('La reserva ya no está activa.')
  const amount = Math.min(Math.round(amountPaid), b.total)
  const delta = amount - (b.amount_paid ?? 0)
  if (delta > 0 && (await receiptInReview(id))) return fail('Hay un comprobante por revisar: apruébalo o recházalo primero, para no sumar el mismo pago dos veces.')
  const confirms = b.status === 'pending' && amount > 0
  const { data: up, error } = await db
    .from('bookings')
    .update({
      amount_paid: amount,
      payment_method: method || null,
      paid_at: amount > 0 ? new Date().toISOString() : null,
      ...(confirms ? { status: 'confirmed', expires_at: null } : {}),
    })
    .eq('id', id)
    .eq('status', b.status)
    .eq('amount_paid', b.amount_paid)
    .select('*')
    .maybeSingle()
  if (error) return fail(error.message.includes('bookings_no_overlap') ? 'Esas fechas ya se ocuparon.' : error.message)
  if (!up) return fail('La reserva cambió mientras tanto. Ábrela de nuevo y revisa el pago.')
  await logManualPayment(id, delta, method)

  const fresh = { ...(up as Booking), cabins: b.cabins }
  let sent = false
  if (delta > 0 && fresh.send_emails !== false && isEmail(fresh.guest_email)) {
    if (confirms) await sendBookingConfirmed(fresh, b.cabins?.name ?? '').catch((e) => console.error(e))
    sent = !!(await sendPaymentReceived(fresh, delta).catch(() => null))?.ok
  }
  const what = confirms ? 'Pago registrado y reserva confirmada.' : amount >= b.total ? 'Reserva marcada como pagada.' : 'Pago registrado.'
  return done(`${what}${sent ? ' Le avisamos al huésped por correo.' : ''}`)
}

/** Cambia con qué va a pagar el huésped lo que falta (define qué ve en su página de pago). */
export async function setPayViaAction(id: string, via: string): Promise<ActionResult> {
  await requireAdmin()
  if (!isPayVia(via)) return fail('Elige el medio de pago.')
  if (via === 'transferencia' && !transferReady(await getSettings())) return fail('Primero agrega los datos de tu cuenta en Configuración → Transferencias.')
  if (via === 'paypal' && !(await paypalClientId())) return fail('PayPal no está activado. Actívalo en Configuración o elige otro medio.')
  const { error } = await supabaseAdmin().from('bookings').update({ pay_via: via }).eq('id', id)
  if (error) return fail(missingColumn(error) ? MISSING_TRANSFER_SQL : error.message)
  return done('Medio de pago actualizado.')
}

/** Aprueba (con el monto que llegó a la cuenta) o rechaza el comprobante de una transferencia. */
export async function reviewReceiptAction(paymentId: string, input: { approve: true; amount: number } | { approve: false; reason: string }): Promise<ActionResult> {
  await requireAdmin()
  const r = await reviewReceipt(paymentId, input.approve ? { approve: true, amount: Math.round(Number(input.amount) || 0) } : { approve: false, reason: String(input.reason ?? '').trim().slice(0, 300) })
  if ('error' in r) return fail(r.error)
  const mail = isEmail(r.booking.guest_email) ? ' Le avisamos al huésped por correo.' : ''
  return done(input.approve ? `Pago acreditado: la reserva está confirmada.${mail}` : `Comprobante rechazado.${mail}`)
}

/** Datos al día de una reserva (el detalle queda abierto después de cobrar, editar, etc.). */
export async function getBookingAction(id: string): Promise<AdminBooking | null> {
  await requireAdmin()
  const { data } = await supabaseAdmin().from('bookings').select('*, cabins!bookings_cabin_id_fkey(name)').eq('id', id).maybeSingle()
  return data ? toAdminBooking(data) : null
}

export async function cancelBookingAction(id: string, notify = true): Promise<ActionResult> {
  await requireAdmin()
  const { error } = await supabaseAdmin().from('bookings').update({ status: 'cancelled', expires_at: null }).eq('id', id)
  if (error) return fail(error.message)
  const sent = notify ? await sendBookingCancelled(id).catch(() => null) : null
  return done(`Reserva cancelada: las fechas quedaron libres.${sent?.ok ? ' Le avisamos al huésped por correo.' : ''}`)
}

/** Borra para siempre una reserva cancelada o no pagada (p. ej. pruebas). Su historial de pagos se borra con ella. */
export async function deleteBookingAction(id: string): Promise<ActionResult> {
  await requireAdmin()
  const db = supabaseAdmin()
  const { data: b } = await db.from('bookings').select('id, code, status').eq('id', id).maybeSingle()
  if (!b) return fail('La reserva ya no existe.')
  if (b.status !== 'cancelled' && b.status !== 'expired') return fail('Solo se pueden eliminar reservas canceladas o no pagadas. Cancélala primero.')
  const { error } = await db.from('bookings').delete().eq('id', id).in('status', ['cancelled', 'expired'])
  if (error) return fail(error.message)
  const { data: files } = await db.storage.from(RECEIPTS_BUCKET).list(id)
  if (files?.length) await db.storage.from(RECEIPTS_BUCKET).remove(files.map((f) => `${id}/${f.name}`))
  return done(`Reserva ${b.code} eliminada.`)
}

/** Cambia las fechas de una reserva (p. ej. tras una solicitud del huésped). El precio se recalcula; la diferencia queda como saldo. */
export async function changeBookingDatesAction(id: string, checkIn: string, checkOut: string, notify: boolean): Promise<ActionResult> {
  await requireAdmin()
  if (!isISODate(checkIn) || !isISODate(checkOut) || checkOut <= checkIn) return fail('Revisa las fechas.')
  const db = supabaseAdmin()
  const { data } = await db.from('bookings').select('*').eq('id', id).maybeSingle()
  const b = data as Booking | null
  if (!b || (b.status !== 'confirmed' && b.status !== 'pending')) return fail('La reserva no está activa.')
  const busy = (await getBusyRanges(b.cabin_id, checkIn, checkOut)).filter((r) => !(r.start === b.check_in && r.end === b.check_out))
  if (busy.length) return fail('Esas fechas están ocupadas en la web, Airbnb o Booking.')
  const q = await getQuote(b.cabin_id, checkIn, checkOut).catch(() => null)
  const nights = diffDays(checkIn, checkOut)
  const total = q && !q.has_unpriced ? q.total : b.total
  const subtotal = q && !q.has_unpriced ? q.subtotal : b.subtotal
  const note = `${new Date().toLocaleString('es-CL', { timeZone: 'America/Santiago', dateStyle: 'short', timeStyle: 'short' })} · Fechas cambiadas de ${b.check_in} → ${b.check_out} a ${checkIn} → ${checkOut}.`
  const { error } = await db
    .from('bookings')
    .update({
      check_in: checkIn,
      check_out: checkOut,
      subtotal,
      cleaning_fee: q && !q.has_unpriced ? q.cleaning_fee : b.cleaning_fee,
      total,
      price_per_night: nights ? Math.round(subtotal / nights) : b.price_per_night,
      reminder_sent_at: null,
      early_reminder_sent_at: null,
      thanks_sent_at: null,
      admin_alert: null,
      internal_notes: b.internal_notes ? `${b.internal_notes}\n${note}` : note,
    })
    .eq('id', id)
  if (error) return fail(error.message.includes('overlap') || error.code === '23P01' ? 'Esas fechas se cruzan con otra reserva.' : error.message)
  // Fechas nuevas: Airbnb y Booking tienen que volver a bloquearlas.
  await db.from('bookings').update({ airbnb_blocked_at: null, booking_blocked_at: null, channel_alerted_at: null, channel_alert_count: 0 }).eq('id', id)
  await db.from('bookings').update({ balance_sent_at: null }).eq('id', id)
  let msg = `Fechas cambiadas: ${formatDateShort(checkIn)} – ${formatDateShort(checkOut)}.`
  const diff = total - b.amount_paid
  if (b.amount_paid > 0 && diff > 0) msg += ` Queda un saldo de $${diff.toLocaleString('es-CL')}.`
  if (b.amount_paid > 0 && diff < 0) msg += ` Pagó $${(-diff).toLocaleString('es-CL')} de más: devuélveselo o déjalo como abono.`
  if (notify) {
    const r = await resendConfirmation(id).catch(() => null)
    if (r?.ok) msg += ' Le enviamos la confirmación con las nuevas fechas.'
  }
  return done(msg)
}

export async function resendConfirmationAction(id: string): Promise<ActionResult> {
  await requireAdmin()
  const r = await resendConfirmation(id)
  if (!r.ok) return fail(r.error)
  await supabaseAdmin().from('bookings').update({ send_emails: true }).eq('id', id)
  return done('Confirmación enviada al huésped.')
}

/** Valores por defecto del cobro para el formulario de nueva reserva y el detalle. */
export async function getPaySettingsAction(): Promise<{ depositPercent: number; linkHours: number; transferReady: boolean; paypalReady: boolean }> {
  await requireAdmin()
  const st = await getSettings()
  return { depositPercent: st.deposit_percent || 50, linkHours: st.payment_link_hours || 24, transferReady: transferReady(st), paypalReady: !!(await paypalClientId()) }
}

/** Historial de pagos de una reserva (para el detalle en el panel). */
export async function getPaymentsAction(id: string): Promise<Payment[]> {
  await requireAdmin()
  return listPayments(id)
}

/** Manda por correo el link de pago (abono o total, o el saldo). */
export async function sendPaymentLinkAction(id: string): Promise<ActionResult> {
  await requireAdmin()
  const r = await sendPaymentLink(id)
  if (!r.ok) return fail(r.error)
  await supabaseAdmin().from('bookings').update({ send_emails: true }).eq('id', id)
  return done('Le enviamos el link de pago por correo.')
}

/** Cambia el abono que ofrece el link (null = solo total/saldo). */
export async function setDepositAction(id: string, amount: number | null): Promise<ActionResult> {
  await requireAdmin()
  const db = supabaseAdmin()
  const { data: b } = await db.from('bookings').select('total, amount_paid').eq('id', id).single()
  if (!b) return fail('Reserva no encontrada')
  const deposit = amount && amount > 0 && amount < b.total ? Math.round(amount) : null
  const { error } = await db.from('bookings').update({ deposit_amount: deposit }).eq('id', id)
  if (error) return fail(error.message.includes('deposit_amount') ? 'Falta correr el SQL de pagos en Supabase.' : error.message)
  return done(deposit ? `El link ofrece abono de ${deposit.toLocaleString('es-CL')} o el total.` : 'El link ofrece solo el total.')
}

/** Da más tiempo para pagar una reserva apartada con link. */
export async function extendHoldAction(id: string, hours: number): Promise<ActionResult> {
  await requireAdmin()
  const until = new Date(Date.now() + Math.min(168, Math.max(1, hours)) * 3600_000).toISOString()
  const { data, error } = await supabaseAdmin().from('bookings').update({ expires_at: until }).eq('id', id).eq('status', 'pending').select('id')
  if (error) return fail(error.message)
  if (!data?.length) return fail('Solo se puede extender una reserva que sigue esperando el pago.')
  return done(`Fechas guardadas ${hours} h más.`)
}

/** Confirma a mano una reserva apartada (por ejemplo, pagó por transferencia en vez del link). */
export async function confirmHeldAction(id: string): Promise<ActionResult> {
  await requireAdmin()
  const { data, error } = await supabaseAdmin().from('bookings').update({ status: 'confirmed', expires_at: null }).eq('id', id).eq('status', 'pending').select('*').maybeSingle()
  if (error) return fail(error.message.includes('bookings_no_overlap') ? 'Esas fechas ya se ocuparon.' : error.message)
  if (!data) return fail('La reserva ya no estaba esperando el pago.')
  if ((data as Booking).send_emails && isEmail((data as Booking).guest_email)) await sendBookingConfirmed(data as Booking, '').catch(() => null)
  return done('Reserva confirmada. Registra el pago abajo si ya lo recibiste.')
}

export async function clearAlertAction(id: string): Promise<ActionResult> {
  await requireAdmin()
  await supabaseAdmin().from('bookings').update({ admin_alert: null }).eq('id', id)
  return done('Alerta marcada como resuelta.')
}

// ---------------------------------------------------------------- Bloqueos
export type BlockInput = {
  category: BlockCategory
  reason: string
  guest?: Partial<BlockGuest>
}

const CATEGORY_LABEL: Record<BlockCategory, string> = { reserva: 'Reserva', limpieza: 'Limpieza', mantencion: 'Mantención', uso_propio: 'Uso propio', otro: 'Bloqueado' }

/** Columnas del bloqueo según el tipo. Solo una reserva guarda datos del cliente. */
function blockColumns(input: BlockInput) {
  const category: BlockCategory = BLOCK_CATEGORIES.some((c) => c.id === input.category) ? input.category : 'otro'
  const g = category === 'reserva' ? input.guest ?? {} : {}
  const clean = (v: unknown, n: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : null)
  const money = (v: unknown) => Math.max(0, Math.min(100_000_000, Math.round(Number(v) || 0)))
  return {
    category,
    reason: (input.reason?.trim() || CATEGORY_LABEL[category]).slice(0, 120),
    guest_name: clean(g.name, 120),
    guest_phone: clean(g.phone, 40),
    guest_email: clean(g.email, 160),
    guests: g.guests ? Math.max(1, Math.min(30, Math.round(Number(g.guests)))) : null,
    contact_channel: clean(g.channel, 30),
    arrival_time: clean(g.arrivalTime, 60),
    total: money(g.total),
    amount_paid: money(g.paid),
    notes: clean(g.notes, 2000),
  }
}

const MISSING_SQL = 'Falta aplicar el SQL de avisos en Supabase (archivo 20261224120000_avisos.sql).'
const MISSING_TRANSFER_SQL = 'Falta aplicar el SQL de transferencias en Supabase (archivo 20261227150000_transferencias.sql).'
const missingColumn = (e: { message?: string; code?: string } | null) => !!e && (e.code === 'PGRST204' || e.code === '42703' || e.code === '42P01' || /column|does not exist|schema cache/i.test(e.message ?? ''))

export async function createBlockAction(cabinIds: string[], start: string, end: string, input: BlockInput | string): Promise<ActionResult> {
  await requireAdmin()
  if (!cabinIds.length) return fail('Elige al menos una cabaña')
  if (!isISODate(start) || !isISODate(end) || end <= start) return fail('Revisa las fechas')
  const data = typeof input === 'string' ? { category: 'otro' as BlockCategory, reason: input } : input
  const cols = blockColumns(data)
  if (cols.category === 'reserva' && !cols.guest_name) return fail('Escribe el nombre del cliente.')
  const { error } = await supabaseAdmin()
    .from('blocks')
    .insert(cabinIds.map((cabin_id) => ({ cabin_id, start_date: start, end_date: end, ...cols })))
  if (error) return fail(missingColumn(error) ? MISSING_SQL : error.message)
  return done(cols.category === 'reserva' ? 'Reserva registrada y fechas bloqueadas (también en Booking y Airbnb).' : 'Fechas bloqueadas (también se bloquean en Booking y Airbnb).')
}

/** Edita tipo, motivo o datos del cliente de un bloqueo. */
export async function updateBlockAction(id: string, input: BlockInput): Promise<ActionResult> {
  await requireAdmin()
  const cols = blockColumns(input)
  if (cols.category === 'reserva' && !cols.guest_name) return fail('Escribe el nombre del cliente.')
  const { error } = await supabaseAdmin().from('blocks').update({ ...cols, updated_at: new Date().toISOString() }).eq('id', id)
  if (error) return fail(missingColumn(error) ? MISSING_SQL : error.message)
  return done('Datos guardados.')
}

// ---------------------------------------------------------------- Huéspedes de Airbnb/Booking
async function channelEvent(eventId: string) {
  const { data } = await supabaseAdmin().from('external_events').select('id, cabin_id, channel, uid, start_date, end_date, is_reservation').eq('id', eventId).maybeSingle()
  return data
}

/** Guarda los datos del huésped de un evento de Airbnb/Booking. Un cierre con huésped pasa a ser una reserva. */
export async function saveChannelGuestAction(eventId: string, guest: BlockGuest): Promise<ActionResult> {
  await requireAdmin()
  const g = blockColumns({ category: 'reserva', reason: '', guest })
  if (!g.guest_name) return fail('Escribe el nombre del huésped.')
  const db = supabaseAdmin()
  const e = await channelEvent(eventId)
  if (!e) return fail('Esas fechas ya no vienen en el calendario del canal. Sincroniza y revisa.')
  if (!e.is_reservation) {
    // Un canal devuelve como cierre las reservas del otro: ahí el huésped va en la reserva original.
    const { data: other } = await db.from('external_events').select('channel').eq('cabin_id', e.cabin_id).neq('channel', e.channel).eq('is_reservation', true).eq('start_date', e.start_date).eq('end_date', e.end_date).limit(1).maybeSingle()
    if (other) return fail(`Estas fechas son la reserva de ${CHANNEL_NAME[other.channel as keyof typeof CHANNEL_NAME]}: agrega ahí los datos del huésped.`)
    const { data: busy } = await db.from('bookings').select('code').eq('cabin_id', e.cabin_id).eq('status', 'confirmed').lt('check_in', e.end_date).gt('check_out', e.start_date).limit(1).maybeSingle()
    if (busy) return fail(`En esas fechas ya está la reserva ${busy.code}: el cierre del canal es por ella.`)
  }
  const { error } = await db.from('channel_guests').upsert(
    {
      cabin_id: e.cabin_id,
      channel: e.channel,
      uid: e.uid,
      start_date: e.start_date,
      end_date: e.end_date,
      guest_name: g.guest_name,
      guest_phone: g.guest_phone,
      guest_email: g.guest_email,
      guests: g.guests,
      arrival_time: g.arrival_time,
      total: g.total,
      amount_paid: g.amount_paid,
      notes: g.notes,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'cabin_id,channel,uid' },
  )
  if (error) return fail(missingColumn(error) || error.code === 'PGRST205' ? MISSING_TRANSFER_SQL : error.message)
  if (!e.is_reservation) {
    const { error: upErr } = await db.from('external_events').update({ is_reservation: true }).eq('id', e.id)
    if (upErr) return fail(upErr.message)
    return done('Datos guardados. Esas noches ahora cuentan como reserva y bloquean la web.')
  }
  return done('Datos del huésped guardados.')
}

/** Borra los datos del huésped; el evento vuelve a ser lo que diga el canal en la próxima sincronización. */
export async function clearChannelGuestAction(eventId: string): Promise<ActionResult> {
  await requireAdmin()
  const e = await channelEvent(eventId)
  if (!e) return fail('Esas fechas ya no vienen en el calendario del canal.')
  const { error } = await supabaseAdmin().from('channel_guests').delete().eq('cabin_id', e.cabin_id).eq('channel', e.channel).eq('uid', e.uid)
  if (error) return fail(error.message)
  return done('Datos del huésped borrados.')
}

export async function deleteBlockAction(id: string): Promise<ActionResult> {
  await requireAdmin()
  const { error } = await supabaseAdmin().from('blocks').delete().eq('id', id)
  if (error) return fail(error.message)
  return done('Bloqueo eliminado.')
}

/**
 * Abre noches de una cabaña: quita/recorta bloqueos propios y libera las noches que
 * Booking/Airbnb marcan como cerradas. Nunca toca reservas (propias ni "Reserved" de Airbnb).
 */
export async function openDatesAction(cabinId: string, firstNight: string, lastNight: string): Promise<ActionResult> {
  await requireAdmin()
  if (!isISODate(firstNight) || !isISODate(lastNight) || lastNight < firstNight) return fail('Revisa las fechas.')
  const start = firstNight
  const end = addDays(lastNight, 1)
  const db = supabaseAdmin()
  const nowIso = new Date().toISOString()

  const [{ data: own }, { data: ext }, { data: blocks }] = await Promise.all([
    db.from('bookings').select('code, status, expires_at').eq('cabin_id', cabinId).in('status', ['confirmed', 'pending']).lt('check_in', end).gt('check_out', start),
    db.from('external_busy').select('channel, summary, orig_start, orig_end').eq('cabin_id', cabinId).lt('start_date', end).gt('end_date', start),
    db.from('blocks').select('*').eq('cabin_id', cabinId).lt('start_date', end).gt('end_date', start),
  ])
  const ownLive = (own ?? []).filter((b) => b.status === 'confirmed' || (b.expires_at && b.expires_at > nowIso))
  if (ownLive.length) return fail(`En esas fechas hay una reserva (${ownLive.map((b) => b.code).join(', ')}). Cancélala si corresponde.`)
  if ((ext ?? []).some((e) => e.channel === 'airbnb' && /reserv/i.test(e.summary ?? ''))) {
    return fail('En esas fechas hay una reserva de Airbnb. Esa no se puede abrir desde aquí.')
  }

  // Bloqueos propios: borrar, recortar o partir
  let changed = 0
  for (const k of blocks ?? []) {
    changed++
    if (k.start_date >= start && k.end_date <= end) await db.from('blocks').delete().eq('id', k.id)
    else if (k.start_date < start && k.end_date > end) {
      await db.from('blocks').update({ end_date: start }).eq('id', k.id)
      {
        const { id: _id, created_at: _c, ...rest } = k as Record<string, unknown>
        void _id; void _c
        await db.from('blocks').insert({ ...rest, cabin_id: cabinId, start_date: end, end_date: k.end_date })
      }
    } else if (k.start_date < start) await db.from('blocks').update({ end_date: start }).eq('id', k.id)
    else await db.from('blocks').update({ start_date: end }).eq('id', k.id)
  }

  if ((ext ?? []).length) {
    const { error } = await db.from('open_dates').insert({ cabin_id: cabinId, start_date: start, end_date: end, note: 'Abierto desde el panel' })
    if (error) return fail(error.message)
    changed++
  }
  if (!changed) return fail('Esas noches ya estaban libres.')
  return done('Fechas abiertas. Booking y Airbnb las verán libres en su próxima actualización.')
}

export async function reopenCloseAction(fd: FormData) {
  await requireAdmin()
  await supabaseAdmin().from('open_dates').delete().eq('id', str(fd, 'id'))
  revalidatePath('/admin', 'layout')
  back('/admin/canales', { ok: 'Listo: esas fechas vuelven a seguir lo que digan Booking/Airbnb.' })
}

// ---------------------------------------------------------------- Formularios de configuración (con redirect)
function back(path: string, params: Record<string, string>): never {
  redirect(`${path}${path.includes('?') ? '&' : '?'}${new URLSearchParams(params)}`)
}
const str = (fd: FormData, k: string) => String(fd.get(k) ?? '').trim()
const int = (fd: FormData, k: string) => Math.max(0, Math.round(Number(str(fd, k).replace(/[^\d]/g, '')) || 0))

export async function saveCabinAction(fd: FormData) {
  await requireAdmin()
  const id = str(fd, 'id')
  const to = str(fd, 'redirectTo') || '/admin/tarifas'
  const patch: Record<string, unknown> = {}
  if (fd.has('price_per_night')) patch.price_per_night = int(fd, 'price_per_night')
  if (fd.has('cleaning_fee')) patch.cleaning_fee = int(fd, 'cleaning_fee')
  if (fd.has('min_nights')) patch.min_nights = Math.max(1, int(fd, 'min_nights'))
  if (fd.has('capacity')) patch.capacity = Math.max(1, int(fd, 'capacity'))
  if (fd.has('name')) patch.name = str(fd, 'name')
  if (fd.has('bedrooms_summary')) patch.bedrooms_summary = str(fd, 'bedrooms_summary')
  if (fd.has('short_description')) patch.short_description = str(fd, 'short_description')
  if (fd.has('description')) patch.description = str(fd, 'description')
  if (fd.has('amenities')) patch.amenities = str(fd, 'amenities').split('\n').map((s) => s.trim()).filter(Boolean)
  if (fd.has('active_present')) patch.active = fd.get('active') === 'on'
  const { error } = await supabaseAdmin().from('cabins').update(patch).eq('id', id)
  if (error) back(to, { error: error.message })
  revalidatePath('/', 'layout')
  back(to, { ok: 'Cambios guardados.' })
}

export async function createRateAction(fd: FormData) {
  await requireAdmin()
  const start = str(fd, 'start_date')
  const end = str(fd, 'end_date') // último día (noche) de la temporada, inclusive → se guarda exclusivo
  const cabin = str(fd, 'cabin_id')
  const price = int(fd, 'price_per_night')
  const minN = int(fd, 'min_nights')
  if (!isISODate(start) || !isISODate(end) || end < start) back('/admin/tarifas', { error: 'Revisa las fechas de la temporada.' })
  if (price <= 0) back('/admin/tarifas', { error: 'El precio por noche debe ser mayor a 0.' })
  const endExclusive = new Date(end + 'T00:00:00Z')
  endExclusive.setUTCDate(endExclusive.getUTCDate() + 1)
  const { error } = await supabaseAdmin()
    .from('rates')
    .insert({
      cabin_id: cabin || null,
      label: str(fd, 'label') || 'Temporada',
      start_date: start,
      end_date: endExclusive.toISOString().slice(0, 10),
      price_per_night: price,
      min_nights: minN > 0 ? minN : null,
    })
  if (error) back('/admin/tarifas', { error: error.message })
  revalidatePath('/', 'layout')
  back('/admin/tarifas', { ok: 'Temporada creada.' })
}

export async function deleteRateAction(fd: FormData) {
  await requireAdmin()
  await supabaseAdmin().from('rates').delete().eq('id', str(fd, 'id'))
  revalidatePath('/', 'layout')
  back('/admin/tarifas', { ok: 'Temporada eliminada.' })
}

export async function saveSettingsAction(fd: FormData) {
  await requireAdmin()
  const hold = Math.min(120, Math.max(10, int(fd, 'payment_hold_minutes') || 30))
  const { error } = await supabaseAdmin()
    .from('settings')
    .update({
      check_in_from: str(fd, 'check_in_from'),
      check_in_until: str(fd, 'check_in_until'),
      check_out_until: str(fd, 'check_out_until'),
      cancellation_policy: str(fd, 'cancellation_policy'),
      pets_policy: str(fd, 'pets_policy'),
      house_rules: str(fd, 'house_rules'),
      payment_hold_minutes: hold,
      contact_phone: str(fd, 'contact_phone'),
      contact_email: str(fd, 'contact_email'),
      whatsapp: str(fd, 'whatsapp').replace(/\D/g, ''),
      instagram: str(fd, 'instagram'),
      updated_at: new Date().toISOString(),
    })
    .eq('id', 1)
  if (error) back('/admin/configuracion', { error: error.message })
  if (fd.has('deposit_percent')) {
    const { error: e2 } = await supabaseAdmin()
      .from('settings')
      .update({
        deposit_percent: Math.min(90, Math.max(10, int(fd, 'deposit_percent') || 50)),
        payment_link_hours: Math.min(168, Math.max(1, int(fd, 'payment_link_hours') || 24)),
      })
      .eq('id', 1)
    if (e2) back('/admin/configuracion', { error: 'Lo demás se guardó, pero falta correr el SQL de pagos en Supabase para el abono y el plazo del link.' })
  }
  if (fd.has('paypal_surcharge_percent')) {
    const { error: e3 } = await supabaseAdmin()
      .from('settings')
      .update({ paypal_enabled: fd.get('paypal_enabled') === 'on', paypal_surcharge_percent: Math.min(30, Math.max(0, int(fd, 'paypal_surcharge_percent'))) })
      .eq('id', 1)
    if (e3) back('/admin/configuracion', { error: 'Lo demás se guardó, pero falta correr el SQL de PayPal en Supabase.' })
  }
  if (fd.has('transfer_bank')) {
    const { error: e4 } = await supabaseAdmin()
      .from('settings')
      .update(Object.fromEntries(['transfer_bank', 'transfer_account_type', 'transfer_account_number', 'transfer_holder', 'transfer_rut', 'transfer_email'].map((k) => [k, str(fd, k).slice(0, 120)])))
      .eq('id', 1)
    if (e4) back('/admin/configuracion', { error: `Lo demás se guardó. ${missingColumn(e4) ? MISSING_TRANSFER_SQL : e4.message}` })
  }
  revalidatePath('/', 'layout')
  back('/admin/configuracion', { ok: 'Configuración guardada.' })
}

export async function saveFeedAction(fd: FormData) {
  await requireAdmin()
  const cabin_id = str(fd, 'cabin_id')
  const channel = str(fd, 'channel')
  const ical_url = str(fd, 'ical_url')
  if (!['booking', 'airbnb', 'hospitable'].includes(channel)) back('/admin/canales', { error: 'Canal inválido' })
  const db = supabaseAdmin()
  if (!ical_url) {
    await db.from('channel_feeds').delete().eq('cabin_id', cabin_id).eq('channel', channel)
    revalidatePath('/admin', 'layout')
    back('/admin/canales', { ok: 'Calendario desconectado.' })
  }
  if (!/^https:\/\//i.test(ical_url)) back('/admin/canales', { error: 'La URL debe comenzar con https://' })
  const { error } = await db.from('channel_feeds').upsert({ cabin_id, channel, ical_url }, { onConflict: 'cabin_id,channel' })
  if (error) back('/admin/canales', { error: error.message })
  const results = await syncChannels(cabin_id)
  const mine = results.find((r) => r.channel === channel)
  revalidatePath('/admin', 'layout')
  if (mine && !mine.ok) back('/admin/canales', { error: `Guardado, pero no se pudo leer el calendario: ${mine.error}` })
  back('/admin/canales', { ok: `Calendario conectado (${mine?.events ?? 0} reservas importadas).` })
}

// ---------------------------------------------------------------- Correos
export async function saveEmailSettingsAction(fd: FormData) {
  await requireAdmin()
  const notify = str(fd, 'notify_emails')
    .split(/[,;\s]+/)
    .filter(Boolean)
  const bad = notify.find((x) => !isEmail(x))
  if (bad) back('/admin/configuracion/correos', { error: `"${bad}" no parece un correo válido.` })
  const days = Math.min(7, Math.max(1, int(fd, 'reminder_days') || 3))
  const earlyDays = Math.min(30, Math.max(4, int(fd, 'early_reminder_days') || 7))
  const { error } = await supabaseAdmin()
    .from('settings')
    .update({
      notify_emails: notify.join(', '),
      email_reminders: fd.get('email_reminders') === 'on',
      reminder_days: days,
      email_early_reminders: fd.get('email_early_reminders') === 'on',
      early_reminder_days: earlyDays,
      email_thanks: fd.get('email_thanks') === 'on',
      email_abandoned: fd.get('email_abandoned') === 'on',
      updated_at: new Date().toISOString(),
    })
    .eq('id', 1)
  if (error) back('/admin/configuracion/correos', { error: error.message })
  const { error: e2 } = await supabaseAdmin().from('settings').update({ email_balance: fd.get('email_balance') === 'on' }).eq('id', 1)
  if (e2) back('/admin/configuracion/correos', { error: `Lo demás se guardó. ${missingColumn(e2) ? 'Para el correo del saldo falta aplicar el SQL en Supabase (archivo 20261227180000_correo_saldo.sql).' : e2.message}` })
  revalidatePath('/admin', 'layout')
  back('/admin/configuracion/correos', { ok: 'Correos automáticos guardados.' })
}

export async function sendTestEmailAction(fd: FormData) {
  const user = await requireAdmin()
  const id = str(fd, 'template') as TemplateId
  if (!TEMPLATES.some((t) => t.id === id)) back('/admin/configuracion/correos', { error: 'Plantilla inválida' })
  const to = user.email ?? ''
  const settings = await getSettings()
  const { booking, cabin } = await sampleBooking()
  const email = renderTemplate(id, { siteUrl: env.siteUrl(), settings, booking, cabin })
  const r = await sendEmail(to, { ...email, subject: `[Prueba] ${email.subject}` }, { tag: 'prueba' })
  if (!r.ok) back(`/admin/configuracion/correos?ver=${id}`, { error: `No se pudo enviar: ${r.error}` })
  back(`/admin/configuracion/correos?ver=${id}`, { ok: `Prueba enviada a ${to}. Revisa tu bandeja (y spam).` })
}

/* ---------------- Notificaciones push ---------------- */

/** Clave pública para suscribir este dispositivo (null si falta correr el SQL de notificaciones). */
export async function pushPublicKeyAction(): Promise<string | null> {
  await requireAdmin()
  const { vapidKeys } = await import('@/lib/push')
  return (await vapidKeys())?.publicKey ?? null
}

export async function subscribePushAction(sub: { endpoint: string; keys: { p256dh: string; auth: string } }, device: string): Promise<ActionResult> {
  const user = await requireAdmin()
  if (!/^https:\/\//.test(sub?.endpoint ?? '') || !sub.keys?.p256dh || !sub.keys?.auth) return fail('Suscripción inválida.')
  const { error } = await supabaseAdmin()
    .from('push_subscriptions')
    .upsert({ endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth, admin_email: user.email ?? null, device: device.slice(0, 120) }, { onConflict: 'endpoint' })
  if (error) return fail(error.message.includes('push_subscriptions') ? 'Falta correr el SQL de notificaciones en Supabase.' : error.message)
  return done('Notificaciones activadas en este dispositivo.')
}

export async function unsubscribePushAction(endpoint: string): Promise<ActionResult> {
  await requireAdmin()
  await supabaseAdmin().from('push_subscriptions').delete().eq('endpoint', endpoint)
  return done('Notificaciones desactivadas en este dispositivo.')
}

export async function testPushAction(): Promise<ActionResult> {
  await requireAdmin()
  const { notifyAdmins } = await import('@/lib/push')
  await notifyAdmins({ title: 'Prueba · Altos de Cahuil', body: 'Así te llegará el aviso cuando alguien reserve.', url: '/admin' })
  return done('Enviamos una notificación de prueba a todos los dispositivos activados.')
}

export async function pushDevicesAction(): Promise<{ device: string | null; admin_email: string | null; created_at: string }[]> {
  await requireAdmin()
  const { data } = await supabaseAdmin().from('push_subscriptions').select('device, admin_email, created_at').order('created_at')
  return data ?? []
}

/**
 * Sincronización automática mientras el panel está abierto (cada minuto, al abrir o volver a la app).
 * El servidor lee como máximo una vez por minuto aunque haya varios celulares abiertos.
 */
export async function autoSyncAction(): Promise<{ ran: boolean }> {
  await requireAdmin()
  const { data } = await supabaseAdmin().from('channel_feeds').select('last_synced_at')
  const feeds = data ?? []
  if (!feeds.length) return { ran: false }
  const newest = feeds.reduce((m, f) => Math.max(m, f.last_synced_at ? Date.parse(f.last_synced_at) : 0), 0)
  if (Date.now() - newest < 60_000) return { ran: false }
  await syncChannels()
  return { ran: true }
}

/** La cabaña quedó limpia (saca la marca de "pendiente de limpieza"). */
export async function markCleanAction(cabinId: string): Promise<ActionResult> {
  await requireAdmin()
  const { error } = await supabaseAdmin().from('cabin_cleanings').insert({ cabin_id: cabinId })
  if (error) return fail(error.message.includes('cabin_cleanings') ? 'Falta correr el SQL de limpieza en Supabase.' : error.message)
  return done('Cabaña marcada como limpia.')
}

/* ---------------- Calendario del teléfono ---------------- */

export type PhoneCalendarLinks = { cabin: string | null; name: string; https: string; webcal: string; google: string }

async function phoneCalendarLinks(token: string): Promise<PhoneCalendarLinks[]> {
  const { calendarFeedUrls } = await import('@/lib/calendar-feed')
  const { headers } = await import('next/headers')
  const host = (await headers()).get('host') ?? ''
  // El dominio desde donde se usa el panel (p. ej. www.…): así el teléfono no pasa por redirecciones.
  const base = /^[a-z0-9.-]+$/i.test(host) && !/^(localhost|127\.)/.test(host) ? `https://${host}` : undefined
  const { data: cabins } = await supabaseAdmin().from('cabins').select('slug, name').order('sort_order')
  return [{ cabin: null, name: 'Ambas cabañas' }, ...(cabins ?? []).map((c) => ({ cabin: c.slug as string, name: c.name as string }))].map((o) => ({
    ...o,
    ...calendarFeedUrls(token, o.cabin ?? undefined, base),
  }))
}

/** Enlaces de suscripción (se crea la clave la primera vez). */
export async function phoneCalendarAction(): Promise<{ ok: true; links: PhoneCalendarLinks[] } | { ok: false; error: string }> {
  await requireAdmin()
  const { calendarFeedToken } = await import('@/lib/calendar-feed')
  const token = await calendarFeedToken()
  if (!token) return { ok: false, error: 'Falta la tabla app_secrets en Supabase (SQL de notificaciones).' }
  return { ok: true, links: await phoneCalendarLinks(token) }
}

/** Cambia el enlace secreto: los teléfonos con el enlace anterior dejan de ver las reservas. */
export async function rotatePhoneCalendarAction(): Promise<{ ok: true; links: PhoneCalendarLinks[] } | { ok: false; error: string }> {
  await requireAdmin()
  const { rotateCalendarFeedToken } = await import('@/lib/calendar-feed')
  const token = await rotateCalendarFeedToken()
  if (!token) return { ok: false, error: 'No se pudo cambiar el enlace.' }
  return { ok: true, links: await phoneCalendarLinks(token) }
}

/* ---------------- Errores ---------------- */

/** Marca un error como revisado (o lo reabre). */
export async function resolveErrorAction(id: string, resolved = true): Promise<ActionResult> {
  await requireAdmin()
  const { error } = await supabaseAdmin()
    .from('error_log')
    .update(resolved ? { resolved_at: new Date().toISOString(), resolved_by: 'panel' } : { resolved_at: null, resolved_by: null })
    .eq('id', id)
  if (error) return fail(error.message)
  return done(resolved ? 'Marcado como revisado.' : 'Reabierto.')
}

/** Marca todos los errores pendientes como revisados. */
export async function resolveAllErrorsAction(): Promise<ActionResult> {
  await requireAdmin()
  const { error } = await supabaseAdmin().from('error_log').update({ resolved_at: new Date().toISOString(), resolved_by: 'panel' }).is('resolved_at', null)
  if (error) return fail(error.message)
  return done('Todos marcados como revisados.')
}

/* ---------------- Precios desde el calendario ---------------- */

/**
 * Pone (o quita, con price = null) el precio por noche de las noches first..last (incluidas) en una o más cabañas.
 * Se guarda como tarifa de origen "calendario", que gana sobre cualquier temporada. Si ya había precios
 * de calendario en parte de esas noches, se recortan para no superponerse.
 */
export async function setNightPriceAction(cabinIds: string[], first: string, last: string, price: number | null): Promise<ActionResult> {
  await requireAdmin()
  if (!cabinIds.length || !/^\d{4}-\d{2}-\d{2}$/.test(first) || !/^\d{4}-\d{2}-\d{2}$/.test(last) || last < first) return fail('Fechas inválidas.')
  if (price !== null && (!Number.isFinite(price) || price < 1000 || price > 10_000_000)) return fail('Escribe un precio por noche válido (en pesos).')
  const end = addDays(last, 1)
  const db = supabaseAdmin()
  for (const cabinId of cabinIds) {
    const { data: olds, error } = await db
      .from('rates')
      .select('id, start_date, end_date, price_per_night, label')
      .eq('cabin_id', cabinId)
      .eq('source', 'calendario')
      .lt('start_date', end)
      .gt('end_date', first)
    if (error) return fail(/source/.test(error.message) ? 'Falta correr el SQL de «precios en el calendario» en Supabase.' : error.message)
    // Recorta lo que ya había: queda lo de antes de `first` y lo de después de `last`.
    const keep = (olds ?? []).flatMap((r) => [
      ...(r.start_date < first ? [{ start_date: r.start_date, end_date: first }] : []),
      ...(r.end_date > end ? [{ start_date: end, end_date: r.end_date }] : []),
    ].map((x) => ({ ...x, cabin_id: cabinId, label: r.label, price_per_night: r.price_per_night, source: 'calendario' })))
    if (olds?.length) {
      const { error: delErr } = await db.from('rates').delete().in('id', olds.map((r) => r.id))
      if (delErr) return fail(delErr.message)
    }
    const rows = [...keep, ...(price !== null ? [{ cabin_id: cabinId, label: 'Precio del calendario', start_date: first, end_date: end, price_per_night: Math.round(price), source: 'calendario' }] : [])]
    if (rows.length) {
      const { error: insErr } = await db.from('rates').insert(rows)
      if (insErr) return fail(insErr.message)
    }
  }
  revalidatePath('/', 'layout')
  const n = diffDays(first, end)
  return done(price !== null ? `Precio ${formatCLP(price)} por noche en ${n} ${n === 1 ? 'noche' : 'noches'}.` : `Volvió al precio de temporada en ${n} ${n === 1 ? 'noche' : 'noches'}.`)
}

// ---------------------------------------------------------------- DIRECTV
export type TvRechargeInput = { id?: string; cabinId: string; date: string; days: number; amount: number; note?: string }

export async function saveTvRechargeAction(input: TvRechargeInput): Promise<ActionResult> {
  await requireAdmin()
  if (!input.cabinId) return fail('Elige la cabaña.')
  if (!isISODate(input.date)) return fail('Revisa la fecha de la recarga.')
  const days = Math.round(Number(input.days))
  if (!(days >= 1 && days <= 365)) return fail('Los días deben ser entre 1 y 365.')
  const row = {
    cabin_id: input.cabinId,
    recharged_on: input.date,
    days,
    amount: Math.max(0, Math.round(Number(input.amount) || 0)),
    note: input.note?.trim().slice(0, 300) || null,
  }
  const db = supabaseAdmin()
  const { error } = input.id ? await db.from('tv_recharges').update(row).eq('id', input.id) : await db.from('tv_recharges').insert(row)
  if (error) return fail(missingColumn(error) ? MISSING_SQL : error.message)
  revalidatePath('/admin', 'layout')
  return done(input.id ? 'Recarga actualizada.' : `Recarga registrada: ${days} ${days === 1 ? 'día' : 'días'} por ${formatCLP(row.amount)}.`)
}

export async function deleteTvRechargeAction(id: string): Promise<ActionResult> {
  await requireAdmin()
  const { error } = await supabaseAdmin().from('tv_recharges').delete().eq('id', id)
  if (error) return fail(error.message)
  revalidatePath('/admin', 'layout')
  return done('Recarga eliminada.')
}

export async function saveNoticeSettingsAction(input: { noticeDays: number; noticeHour: number; tvDays: number; tvAmount: number }): Promise<ActionResult> {
  await requireAdmin()
  const { error } = await supabaseAdmin()
    .from('settings')
    .update({
      notice_days: Math.max(0, Math.min(7, Math.round(input.noticeDays))),
      notice_hour: Math.max(6, Math.min(22, Math.round(input.noticeHour))),
      tv_default_days: Math.max(1, Math.min(365, Math.round(input.tvDays) || 5)),
      tv_default_amount: Math.max(0, Math.round(input.tvAmount) || 0),
    })
    .eq('id', 1)
  if (error) return fail(missingColumn(error) ? MISSING_SQL : error.message)
  revalidatePath('/admin', 'layout')
  return done('Avisos guardados.')
}

// ---------------------------------------------------------------- Cambiar de cabaña (reservas cruzadas)
export async function moveBookingCabinAction(id: string, cabinId: string): Promise<ActionResult> {
  await requireAdmin()
  const db = supabaseAdmin()
  const { data: b } = await db.from('bookings').select('id, cabin_id, check_in, check_out, status').eq('id', id).maybeSingle()
  if (!b) return fail('Reserva no encontrada')
  if (b.cabin_id === cabinId) return done('Ya está en esa cabaña.')
  const { data: cab } = await db.from('cabins').select('name').eq('id', cabinId).maybeSingle()
  const busy = await getBusyRanges(cabinId, b.check_in, b.check_out).catch(() => [])
  if (busy.length) return fail(`${cab?.name ?? 'Esa cabaña'} no está libre esas noches.`)
  // Al cambiar de cabaña, los canales vuelven a recibir el bloqueo en la nueva
  const { error } = await db.from('bookings').update({ cabin_id: cabinId, airbnb_blocked_at: null, booking_blocked_at: null, channel_alerted_at: null, channel_alert_count: 0 }).eq('id', id)
  if (error) return fail(/overlap|exclusion/i.test(error.message) ? `${cab?.name ?? 'Esa cabaña'} no está libre esas noches.` : error.message)
  revalidatePath('/admin', 'layout')
  return done(`Reserva movida a ${cab?.name ?? 'la otra cabaña'}. Airbnb y Booking reciben el bloqueo de la nueva cabaña en su próxima lectura.`)
}

/** Mueve una reserva por fuera (bloqueo con datos) a otra cabaña. */
export async function moveBlockCabinAction(id: string, cabinId: string): Promise<ActionResult> {
  await requireAdmin()
  const db = supabaseAdmin()
  const { data: k } = await db.from('blocks').select('id, cabin_id, start_date, end_date').eq('id', id).maybeSingle()
  if (!k) return fail('Bloqueo no encontrado')
  const { data: cab } = await db.from('cabins').select('name').eq('id', cabinId).maybeSingle()
  const busy = await getBusyRanges(cabinId, k.start_date, k.end_date).catch(() => [])
  if (busy.length) return fail(`${cab?.name ?? 'Esa cabaña'} no está libre esas noches.`)
  const { error } = await db.from('blocks').update({ cabin_id: cabinId }).eq('id', id)
  if (error) return fail(error.message)
  revalidatePath('/admin', 'layout')
  return done(`Movida a ${cab?.name ?? 'la otra cabaña'}.`)
}

// ---------------------------------------------------------------- Correos de Airbnb/Booking → reservas
export async function saveListingHintAction(fd: FormData) {
  await requireAdmin()
  const cabin_id = str(fd, 'cabin_id')
  const channel = str(fd, 'channel')
  const hint = str(fd, 'listing_hint').slice(0, 300)
  const { error } = await supabaseAdmin().from('channel_feeds').update({ listing_hint: hint || null }).eq('cabin_id', cabin_id).eq('channel', channel)
  if (error) back('/admin/canales', { error: /listing_hint|schema cache|column/i.test(error.message) ? 'Falta aplicar el SQL de correos en Supabase (20261231140000_channel_emails.sql).' : error.message })
  revalidatePath('/admin/canales')
  back('/admin/canales', { ok: 'Nombre del anuncio guardado.' })
}

export async function rotateInboxTokenAction(): Promise<ActionResult> {
  await requireAdmin()
  const t = await rotateEmailInboxToken()
  if (!t) return fail('No se pudo cambiar la clave (¿falta la tabla app_secrets?).')
  revalidatePath('/admin/canales')
  return done('Clave cambiada: copia el script de nuevo en Google, el anterior dejó de funcionar.')
}

export type EmailTest = { ok: boolean; message?: string; parsed?: ParsedEmail; cabin?: string | null }

/** Prueba el lector con un correo pegado (no guarda nada). */
export async function testEmailAction(input: { from: string; subject: string; text: string }): Promise<EmailTest> {
  await requireAdmin()
  const parsed = parseChannelEmail({ ...input, date: new Date() })
  const hints = await cabinHints(parsed.channel)
  const id = matchCabin(`${input.subject}\n${input.text}`, hints)
  return { ok: true, parsed, cabin: id ? hints.find((h) => h.id === id)?.name ?? null : null }
}

/** Vuelve a procesar un correo que falló (opcionalmente eligiendo la cabaña). */
export async function retryInboundAction(messageId: string, cabinId?: string): Promise<ActionResult> {
  await requireAdmin()
  const { data: row } = await supabaseAdmin().from('inbound_emails').select('message_id, from_addr, subject, body, received_at').eq('message_id', messageId).maybeSingle()
  if (!row) return fail('Correo no encontrado')
  const r = await processInboundEmail({ id: row.message_id, from: row.from_addr ?? '', subject: row.subject ?? '', text: row.body ?? '', date: row.received_at ?? undefined }, cabinId || undefined)
  revalidatePath('/admin', 'layout')
  return r.status === 'procesado' ? done(`Listo: ${r.message.toLowerCase()}.`) : fail(r.message)
}

export async function dismissInboundAction(messageId: string): Promise<ActionResult> {
  await requireAdmin()
  await supabaseAdmin().from('inbound_emails').update({ status: 'ignorado', error: 'Descartado en el panel' }).eq('message_id', messageId)
  revalidatePath('/admin', 'layout')
  return done('Correo descartado.')
}
