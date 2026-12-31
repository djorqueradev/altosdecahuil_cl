import 'server-only'
import { addDays, todayInChile } from '@/lib/dates'
import { env } from '@/lib/env'
import { logError } from '@/lib/errors'
import { formatCLP } from '@/lib/money'
import type { Payment } from '@/lib/payments'
import { notifyAdmins } from '@/lib/push'
import { missingReceiptOf } from '@/lib/receipts'
import { getSettings, type Settings } from '@/lib/settings'
import { supabaseAdmin } from '@/lib/supabase/admin'
import type { Booking } from '@/lib/types'
import {
  guestAbandoned,
  guestCancelled,
  guestBalance,
  guestConfirmed,
  guestPaymentLink,
  guestPaymentReceived,
  guestReceiptReceived,
  guestReceiptRejected,
  guestReminder,
  guestThanks,
  ownerAbandoned,
  ownerAlert,
  ownerNew,
  type CancelRefund,
  type Email,
  type EmailCabin,
} from '@/lib/emails/templates'

export type SendResult = { ok: true; id?: string } | { ok: false; error: string }

export const isEmail = (s: string | null | undefined): s is string => !!s && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.trim())

/** Envía con Resend. Si falta RESEND_API_KEY no hace nada (y lo informa). */
export async function sendEmail(
  to: string | string[],
  email: Email,
  opts: { replyTo?: string; idempotencyKey?: string; tag?: string } = {},
): Promise<SendResult> {
  const key = env.resendApiKey()
  if (!key) return { ok: false, error: 'Falta configurar RESEND_API_KEY en Vercel.' }
  const recipients = (Array.isArray(to) ? to : [to]).map((x) => x.trim()).filter(isEmail)
  if (!recipients.length) return { ok: false, error: 'No hay un correo de destino válido.' }
  const replyTo = opts.replyTo ?? (await getSettings()).contact_email
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        ...(opts.idempotencyKey ? { 'Idempotency-Key': opts.idempotencyKey } : {}),
      },
      body: JSON.stringify({
        from: env.emailFrom(),
        to: recipients,
        subject: email.subject,
        html: email.html,
        text: email.text,
        reply_to: isEmail(replyTo) ? replyTo : undefined,
        tags: opts.tag ? [{ name: 'tipo', value: opts.tag }] : undefined,
      }),
    })
    const body = await res.json().catch(() => ({}))
    if (!res.ok) {
      await logError({ category: 'correo', message: `No se envió "${email.subject}" a ${recipients.join(', ')}: ${(body as { message?: string }).message ?? `error ${res.status} de Resend`}`, error: Object.assign(new Error(`Resend ${res.status}`), { status: res.status, body }), context: { asunto: email.subject, para: recipients, tipo: opts.tag }, key: `resend-${res.status}-${(body as { message?: string }).message ?? ''}` })
      return { ok: false, error: (body as { message?: string }).message ?? `Error ${res.status} de Resend` }
    }
    return { ok: true, id: (body as { id?: string }).id }
  } catch (e) {
    await logError({ category: 'correo', message: `No se envió "${email.subject}": no se pudo conectar con Resend`, error: e, context: { asunto: email.subject, para: recipients }, key: 'resend-conexion' })
    return { ok: false, error: 'No se pudo conectar con Resend.' }
  }
}

/** A quién le llegan los avisos internos: lista del panel → OWNER_EMAIL → correo de contacto. */
export function ownerRecipients(s: Settings): string[] {
  const raw = s.notify_emails.trim() || env.ownerEmail() || s.contact_email
  return raw.split(/[,;\s]+/).filter(isEmail)
}

type BookingWithCabin = Booking & { cabins?: EmailCabin | null }

function ctxFor(b: BookingWithCabin, settings: Settings, cabin?: EmailCabin) {
  return {
    siteUrl: env.siteUrl(),
    settings,
    booking: b,
    cabin: cabin ?? b.cabins ?? { name: 'Cabaña', slug: '' },
  }
}

async function cabinOf(cabinId: string): Promise<EmailCabin> {
  const { data } = await supabaseAdmin().from('cabins').select('name, slug').eq('id', cabinId).maybeSingle()
  return (data as EmailCabin | null) ?? { name: 'Cabaña', slug: '' }
}

const wantsGuestEmails = (b: Booking) => b.send_emails !== false && isEmail(b.guest_email)

/* ---------------- disparadores ---------------- */

/** Pagó todo por transferencia (registrado en el panel) y todavía no adjunta el comprobante. */
async function missingReceipt(b: Booking) {
  if (b.payment_method !== 'transferencia' || b.amount_paid < b.total) return false
  const { data, error } = await supabaseAdmin().from('payments').select('*').eq('booking_id', b.id).order('created_at')
  return !error && !!missingReceiptOf(b, (data ?? []) as Payment[])
}

/** Pago aprobado en la web: confirmación al huésped + aviso a ustedes. */
export async function sendBookingConfirmed(b: Booking, cabinName: string) {
  const s = await getSettings()
  const cabin = await cabinOf(b.cabin_id).then((c) => ({ ...c, name: c.name || cabinName }))
  const ctx = ctxFor(b, s, cabin)
  if (wantsGuestEmails(b)) await sendEmail(b.guest_email, guestConfirmed({ ...ctx, askReceipt: await missingReceipt(b) }), { idempotencyKey: `confirmed/${b.id}`, tag: 'confirmada' })
  if (b.source === 'direct') {
    await Promise.all([
      sendEmail(ownerRecipients(s), ownerNew(ctx), { replyTo: isEmail(b.guest_email) ? b.guest_email : undefined, idempotencyKey: `owner-new/${b.id}`, tag: 'aviso-reserva' }),
      notifyAdmins({
        title: `Nueva reserva web · ${cabin.name}`,
        body: `${b.guest_first_name} ${b.guest_last_name === '-' ? '' : b.guest_last_name}`.trim() + ` · ${stayText(b)} · ${formatCLP(b.amount_paid || b.total)}`,
        url: '/admin', // en "Hoy" aparece para forzar el bloqueo en Airbnb/Booking
        tag: `reserva-${b.id}`,
      }),
    ])
  }
}

/** "18 → 21 dic (3 noches)" para las notificaciones. */
function stayText(b: { check_in: string; check_out: string; nights?: number }) {
  const f = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('es-CL', { day: 'numeric', month: 'short' }).replace('.', '')
  const n = b.nights ?? 0
  return `${f(b.check_in)} → ${f(b.check_out)}${n ? ` (${n} ${n === 1 ? 'noche' : 'noches'})` : ''}`
}

/** Reenvía (o envía por primera vez) la confirmación de una reserva desde el panel. */
export async function resendConfirmation(bookingId: string): Promise<SendResult> {
  const { data } = await supabaseAdmin().from('bookings').select('*, cabins!bookings_cabin_id_fkey(name, slug)').eq('id', bookingId).maybeSingle()
  const b = data as BookingWithCabin | null
  if (!b) return { ok: false, error: 'Reserva no encontrada.' }
  if (b.status !== 'confirmed') return { ok: false, error: 'Solo se puede enviar la confirmación de reservas confirmadas.' }
  if (!isEmail(b.guest_email)) return { ok: false, error: 'La reserva no tiene un correo válido.' }
  return sendEmail(b.guest_email, guestConfirmed({ ...ctxFor(b, await getSettings()), askReceipt: await missingReceipt(b) }), { tag: 'confirmada' })
}

export async function sendBookingCancelled(bookingId: string, refund?: CancelRefund): Promise<SendResult | null> {
  const { data } = await supabaseAdmin().from('bookings').select('*, cabins!bookings_cabin_id_fkey(name, slug)').eq('id', bookingId).maybeSingle()
  const b = data as BookingWithCabin | null
  if (!b || !wantsGuestEmails(b)) return null
  return sendEmail(b.guest_email, guestCancelled(ctxFor(b, await getSettings()), refund), { idempotencyKey: `cancelled/${b.id}`, tag: 'cancelada' })
}

/** Correo con el link de pago (abono o total, o el saldo). Se manda desde el panel. */
export async function sendPaymentLink(bookingId: string): Promise<SendResult> {
  const { data } = await supabaseAdmin().from('bookings').select('*, cabins!bookings_cabin_id_fkey(name, slug)').eq('id', bookingId).maybeSingle()
  const b = data as BookingWithCabin | null
  if (!b) return { ok: false, error: 'Reserva no encontrada.' }
  if (!isEmail(b.guest_email)) return { ok: false, error: 'La reserva no tiene un correo válido.' }
  return sendEmail(b.guest_email, guestPaymentLink(ctxFor(b, await getSettings())), { tag: 'link-de-pago' })
}

/** Recibo de un pago (abono, total o saldo), venga del link, de una transferencia aprobada o registrado en el panel. */
export async function sendPaymentReceived(b: BookingWithCabin, paid: number) {
  if (!isEmail(b.guest_email)) return null
  const cabin = b.cabins ?? (await cabinOf(b.cabin_id))
  return sendEmail(b.guest_email, guestPaymentReceived({ ...ctxFor(b, await getSettings(), cabin), askReceipt: await missingReceipt(b) }, paid), { tag: 'pago-recibido' })
}

/** El huésped subió su comprobante: le avisamos que lo estamos revisando. */
export async function sendReceiptReceived(b: BookingWithCabin, amount: number) {
  if (!isEmail(b.guest_email)) return null
  return sendEmail(b.guest_email, guestReceiptReceived(ctxFor(b, await getSettings()), amount), { tag: 'comprobante-recibido' })
}

/** No pudimos validar el comprobante: le pedimos que lo revise. */
export async function sendReceiptRejected(b: BookingWithCabin, reason: string) {
  if (!isEmail(b.guest_email)) return null
  return sendEmail(b.guest_email, guestReceiptRejected(ctxFor(b, await getSettings()), reason), { tag: 'comprobante-rechazado' })
}

/** Reservas web cuyo plazo de pago venció: correo para reintentar + aviso a ustedes. */
export async function sendAbandonedEmails(rows: BookingWithCabin[]) {
  // Reservas apartadas desde el panel con link de pago que nadie pagó: solo les avisamos a ustedes.
  for (const b of rows.filter((x) => x.source === 'manual')) {
    await sendOwnerAlert(
      `Venció el link de pago de ${b.guest_first_name} (${b.code})`,
      `No llegó el pago de ${b.guest_first_name} ${b.guest_last_name === '-' ? '' : b.guest_last_name} para ${b.cabins?.name ?? 'la cabaña'} (${b.check_in} → ${b.check_out}), así que las fechas volvieron a quedar libres. Si todavía la quiere, crea la reserva de nuevo desde el panel.`,
      b,
    ).catch((e) => console.error(e))
  }
  const direct = rows.filter((b) => b.source === 'direct' && !b.admin_alert)
  if (!direct.length) return
  const s = await getSettings()
  const db = supabaseAdmin()
  for (const b of direct) {
    // Si después hizo otra reserva (por ejemplo, con otras fechas), no le insistimos.
    const { count } = await db
      .from('bookings')
      .select('id', { count: 'exact', head: true })
      .eq('guest_email', b.guest_email)
      .in('status', ['pending', 'confirmed'])
      .gt('created_at', b.created_at)
    if (count) continue
    const ctx = ctxFor(b, s)
    if (s.email_abandoned && wantsGuestEmails(b)) await sendEmail(b.guest_email, guestAbandoned(ctx), { idempotencyKey: `abandoned/${b.id}`, tag: 'pago-no-completado' })
    await sendEmail(ownerRecipients(s), ownerAbandoned(ctx), { replyTo: isEmail(b.guest_email) ? b.guest_email : undefined, idempotencyKey: `owner-abandoned/${b.id}`, tag: 'aviso-sin-pago' })
  }
}

export async function sendOwnerAlert(subject: string, text: string, booking?: Booking) {
  const s = await getSettings()
  const cabin = booking ? await cabinOf(booking.cabin_id) : undefined
  await Promise.all([
    sendEmail(ownerRecipients(s), ownerAlert({ siteUrl: env.siteUrl(), settings: s }, subject, text, booking, cabin), { tag: 'alerta' }),
    notifyAdmins({ title: subject, body: text.length > 180 ? `${text.slice(0, 177)}…` : text, url: '/admin', tag: booking ? `reserva-${booking.id}` : undefined }),
  ])
}

/** Aviso push de una reserva nueva que llegó por Airbnb o Booking (la detecta la sincronización). */
export async function notifyChannelBooking(channel: string, cabinName: string, start: string, end: string) {
  const name = channel === 'airbnb' ? 'Airbnb' : channel === 'booking' ? 'Booking.com' : channel
  const nights = Math.round((Date.parse(end) - Date.parse(start)) / 86_400_000)
  await notifyAdmins({ title: `Nueva reserva en ${name} · ${cabinName}`, body: stayText({ check_in: start, check_out: end, nights }), url: '/admin/calendario' })
}

/** Minutos desde medianoche, hora de Chile. */
function chileMinutes() {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Santiago', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(new Date())
  return Number(p.find((x) => x.type === 'hour')?.value) * 60 + Number(p.find((x) => x.type === 'minute')?.value)
}

/** "12:00", "11:30 hrs" → minutos. Si no se entiende, usa el valor por defecto. */
function hhmmToMinutes(v: string | null | undefined, fallback: number) {
  const m = /(\d{1,2})[:.h](\d{2})?/.exec(v ?? '') ?? /^(\d{1,2})$/.exec((v ?? '').trim())
  if (!m) return fallback
  return Number(m[1]) * 60 + Number(m[2] ?? 0)
}

/** Hora actual en Chile (0–23). */
function chileHour() {
  return Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Santiago', hour: 'numeric', hourCycle: 'h23' }).format(new Date()))
}

/**
 * Recordatorios antes de la llegada y agradecimientos después de la salida.
 * Se llama desde la tarea programada; solo envía entre 9:00 y 21:00 (hora de Chile)
 * y marca cada reserva para no repetir el correo.
 */
/** Fecha (YYYY-MM-DD) en Chile de un timestamp. */
function chileDate(iso: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' }).format(new Date(iso))
}

export async function runScheduledEmails() {
  const hour = chileHour()
  if (hour < 9 || hour >= 21) return { skipped: 'fuera de horario', reminders: 0, thanks: 0, balances: 0 }
  if (!env.resendApiKey()) return { skipped: 'sin RESEND_API_KEY', reminders: 0, thanks: 0, balances: 0 }
  const s = await getSettings()
  const db = supabaseAdmin()
  const today = todayInChile()
  let reminders = 0
  let thanks = 0
  let balances = 0

  // Recordatorio temprano (p. ej. una semana antes). No se manda si reservaron dentro de esa ventana:
  // a esas reservas les basta la confirmación y el recordatorio de último momento.
  if (s.email_early_reminders && s.early_reminder_days > s.reminder_days) {
    const { data } = await db
      .from('bookings')
      .select('*, cabins!bookings_cabin_id_fkey(name, slug)')
      .eq('status', 'confirmed')
      .eq('send_emails', true)
      .is('early_reminder_sent_at', null)
      .gt('check_in', addDays(today, s.reminder_days))
      .lte('check_in', addDays(today, s.early_reminder_days))
      .limit(50)
    for (const b of (data ?? []) as BookingWithCabin[]) {
      if (!isEmail(b.guest_email)) continue
      const bookedOn = chileDate(b.created_at)
      if (bookedOn > addDays(b.check_in, -s.early_reminder_days)) continue
      const { data: claimed } = await db.from('bookings').update({ early_reminder_sent_at: new Date().toISOString() }).eq('id', b.id).is('early_reminder_sent_at', null).select('id')
      if (!claimed?.length) continue
      const r = await sendEmail(b.guest_email, guestReminder(ctxFor(b, s), today), { tag: 'recordatorio-temprano' })
      if (r.ok) reminders++
      else await db.from('bookings').update({ early_reminder_sent_at: null }).eq('id', b.id)
    }
  }

  if (s.email_reminders) {
    const dayAgo = new Date(Date.now() - 86_400_000).toISOString()
    const { data } = await db
      .from('bookings')
      .select('*, cabins!bookings_cabin_id_fkey(name, slug)')
      .eq('status', 'confirmed')
      .eq('send_emails', true)
      .is('reminder_sent_at', null)
      .gte('check_in', addDays(today, 1))
      .lte('check_in', addDays(today, s.reminder_days))
      .lt('created_at', dayAgo)
      .limit(50)
    for (const b of (data ?? []) as BookingWithCabin[]) {
      if (!isEmail(b.guest_email)) continue
      const { data: claimed } = await db.from('bookings').update({ reminder_sent_at: new Date().toISOString() }).eq('id', b.id).is('reminder_sent_at', null).select('id')
      if (!claimed?.length) continue
      const r = await sendEmail(b.guest_email, guestReminder(ctxFor(b, s), today), { tag: 'recordatorio' })
      if (r.ok) reminders++
      else await db.from('bookings').update({ reminder_sent_at: null }).eq('id', b.id)
    }
  }

  // Saldo pendiente: sale a la hora del check-in. Si ese día no se alcanzó a mandar, va a la mañana siguiente.
  if (s.email_balance) {
    const { data } = await db
      .from('bookings')
      .select('*, cabins!bookings_cabin_id_fkey(name, slug)')
      .eq('status', 'confirmed')
      .eq('send_emails', true)
      .is('balance_sent_at', null)
      .gte('check_in', addDays(today, -1))
      .lte('check_in', today)
      .gt('check_out', today)
      // Reservas hechas a última hora: acaban de recibir la confirmación con el saldo.
      .lt('created_at', new Date(Date.now() - 2 * 3600_000).toISOString())
      .limit(50)
    const checkedIn = chileMinutes() >= hhmmToMinutes(s.check_in_from, 14 * 60)
    for (const b of (data ?? []) as BookingWithCabin[]) {
      if (!isEmail(b.guest_email) || b.amount_paid >= b.total) continue
      if (b.check_in === today && !checkedIn) continue
      // Ya mandó el comprobante y falta revisarlo: no se le cobra de nuevo.
      const { data: review } = await db.from('payments').select('id').eq('booking_id', b.id).eq('status', 'review').limit(1)
      if (review?.length) continue
      const { data: claimed } = await db.from('bookings').update({ balance_sent_at: new Date().toISOString() }).eq('id', b.id).is('balance_sent_at', null).eq('amount_paid', b.amount_paid).select('id')
      if (!claimed?.length) continue
      const r = await sendEmail(b.guest_email, guestBalance(ctxFor(b, s)), { tag: 'saldo' })
      if (r.ok) balances++
      else await db.from('bookings').update({ balance_sent_at: null }).eq('id', b.id)
    }
  }

  if (s.email_thanks) {
    const { data } = await db
      .from('bookings')
      .select('*, cabins!bookings_cabin_id_fkey(name, slug)')
      .eq('status', 'confirmed')
      .eq('send_emails', true)
      .is('thanks_sent_at', null)
      .gte('check_out', addDays(today, -3))
      .lte('check_out', today)
      .limit(50)
    // El mismo día de salida se manda apenas pasa la hora de check-out (p. ej. 12:00).
    const checkedOut = chileMinutes() >= hhmmToMinutes(s.check_out_until, 12 * 60)
    for (const b of (data ?? []) as BookingWithCabin[]) {
      if (!isEmail(b.guest_email)) continue
      if (b.check_out === today && !checkedOut) continue
      const { data: claimed } = await db.from('bookings').update({ thanks_sent_at: new Date().toISOString() }).eq('id', b.id).is('thanks_sent_at', null).select('id')
      if (!claimed?.length) continue
      const r = await sendEmail(b.guest_email, guestThanks(ctxFor(b, s)), { tag: 'gracias' })
      if (r.ok) thanks++
      else await db.from('bookings').update({ thanks_sent_at: null }).eq('id', b.id)
    }
  }
  return { reminders, thanks, balances }
}
