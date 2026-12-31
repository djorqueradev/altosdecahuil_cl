'use server'

import { redirect } from 'next/navigation'
import { cancelQuote, nightsText, noRefundReason } from '@/lib/cancellation'
import { getBusyRanges, getQuote } from '@/lib/data'
import { formatDateShort, isISODate, todayInChile } from '@/lib/dates'
import { sendBookingCancelled, sendOwnerAlert } from '@/lib/email'
import { mpRefundable, refundBooking, refundVia } from '@/lib/payments'
import { formatCLP } from '@/lib/money'
import { getSettings } from '@/lib/settings'
import { supabaseAdmin } from '@/lib/supabase/admin'
import type { Booking } from '@/lib/types'
import { logError } from '@/lib/errors'

const UUID_RE = /^[0-9a-f-]{36}$/i
const back = (id: string, q: string) => redirect(`/reserva/${id}/gestionar?${q}`)

async function load(id: string) {
  if (!UUID_RE.test(id)) return null
  const { data } = await supabaseAdmin().from('bookings').select('*, cabins!bookings_cabin_id_fkey(name, slug)').eq('id', id).maybeSingle()
  return data as (Booking & { cabins: { name: string; slug: string } | null }) | null
}

const stamp = () => new Date().toLocaleString('es-CL', { timeZone: 'America/Santiago', dateStyle: 'short', timeStyle: 'short' })
const addNote = (prev: string | null, line: string) => (prev ? `${prev}\n${line}` : line)

/** El huésped cancela su reserva: se libera, se devuelve lo que corresponde y se avisa a todos. */
export async function cancelByGuestAction(id: string) {
  const b = await load(id)
  if (!b) back(id, 'error=no-encontrada')
  const s = await getSettings()
  const q0 = cancelQuote(b!, s.check_in_from)
  if (!q0.ok) back(id, `error=${encodeURIComponent(q0.reason)}`)
  if (!q0.ok) return
  // Automático solo si lo que hay que devolver se pagó por Mercado Pago (puede ser abono + saldo).
  const q = { ...q0, automatic: q0.refund > 0 && (await mpRefundable(b!)) >= q0.refund }
  const via = await refundVia(b!)

  const db = supabaseAdmin()
  const { data: claimed } = await db
    .from('bookings')
    .update({ status: 'cancelled', expires_at: null })
    .eq('id', b!.id)
    .eq('status', 'confirmed')
    .select('id')
  if (!claimed?.length) back(id, 'error=ya-cancelada')

  let refundOk = true
  let refundError = ''
  if (q.refund > 0 && q.automatic) {
    // Se reparte entre los pagos de Mercado Pago de esta reserva (si se pagó junto con otra cabaña, solo su parte).
    try {
      await refundBooking(b!, q.refund, `cancel-${b!.id}`)
    } catch (e) {
      refundOk = false
      refundError = e instanceof Error ? e.message : String(e)
      await logError({
        category: 'devolucion',
        message: `${b!.code}: no se pudo devolver ${formatCLP(q.refund)} por ${via} — ${refundError}`,
        error: e,
        bookingId: b!.id,
        context: { reserva: b!.code, monto: q.refund, medio: via, origen: 'cancelación del huésped' },
      })
    }
  }

  const how = q.refund === 0 ? 'sin reembolso' : q.automatic && refundOk ? `reembolso ${formatCLP(q.refund)} por ${via}` : `reembolso pendiente ${formatCLP(q.refund)}${refundError ? ` — ${refundError}` : ''}`
  const alert =
    q.refund > 0 && (!q.automatic || !refundOk)
      ? `Cancelada por el huésped: devolver ${formatCLP(q.refund)} a mano${refundError ? ` (${refundError})` : ''}.`
      : null
  await db
    .from('bookings')
    .update({ internal_notes: addNote(b!.internal_notes, `${stamp()} · Cancelada por el huésped desde la web (${how}; se cobró ${formatCLP(q.charged)}).`), admin_alert: alert })
    .eq('id', b!.id)

  const automatic = q.automatic && refundOk
  await sendBookingCancelled(b!.id, { refund: q.refund, charged: Math.min(q.charged, b!.amount_paid), automatic, via, reason: q.refund > 0 && q.charged === 0 ? undefined : noRefundReason(b!.nights, q.phase) }).catch((e) => console.error(e))
  await sendOwnerAlert(
    `${b!.guest_first_name} canceló la reserva ${b!.code}`,
    `${b!.guest_first_name} ${b!.guest_last_name} canceló desde la web su reserva en ${b!.cabins?.name ?? 'la cabaña'} (${formatDateShort(b!.check_in)} – ${formatDateShort(b!.check_out)}). Las fechas ya quedaron libres en la web, Airbnb y Booking. ${
      q.refund === 0
        ? 'No corresponde reembolso.'
        : automatic
          ? `Se devolvieron ${formatCLP(q.refund)} automáticamente por ${via}${q.charged > 0 ? ` y se cobraron ${formatCLP(q.charged)}` : ''}.`
          : `Hay que devolverle ${formatCLP(q.refund)} a mano${refundError ? ` — ${via} no aceptó la devolución automática (${refundError})` : ''}.`
    }`,
    b!,
  ).catch((e) => console.error(e))

  back(id, 'ok=cancelada')
}

/** El huésped pide cambiar sus fechas: ustedes lo evalúan y le responden. */
export async function requestDateChangeAction(id: string, fd: FormData) {
  const b = await load(id)
  if (!b || b.status !== 'confirmed') back(id, 'error=no-activa')
  const checkIn = String(fd.get('check_in') ?? '')
  const checkOut = String(fd.get('check_out') ?? '')
  const message = String(fd.get('message') ?? '').trim().slice(0, 800)
  if (!isISODate(checkIn) || !isISODate(checkOut) || checkOut <= checkIn) back(id, 'error=fechas')
  if (checkIn < todayInChile()) back(id, 'error=fechas-pasadas')

  // ¿Están libres? (sin contar su propia reserva)
  const busy = await getBusyRanges(b!.cabin_id, checkIn, checkOut).catch(() => [])
  const others = busy.filter((r) => !(r.start === b!.check_in && r.end === b!.check_out))
  const free = others.length === 0
  const quote = await getQuote(b!.cabin_id, checkIn, checkOut).catch(() => null)
  const nights = Math.round((Date.parse(checkOut) - Date.parse(checkIn)) / 86_400_000)
  const diff = quote ? quote.total - b!.total : null

  await supabaseAdmin()
    .from('bookings')
    .update({
      internal_notes: addNote(b!.internal_notes, `${stamp()} · Pidió cambiar a ${checkIn} → ${checkOut}${message ? `: "${message}"` : ''}`),
      admin_alert: `Pidió cambio de fechas: ${formatDateShort(checkIn)} – ${formatDateShort(checkOut)} (${free ? 'disponibles' : 'ocupadas'}).`,
    })
    .eq('id', b!.id)

  await sendOwnerAlert(
    `${b!.guest_first_name} pide cambiar fechas (${b!.code})`,
    `Quiere pasar de ${formatDateShort(b!.check_in)} – ${formatDateShort(b!.check_out)} a ${formatDateShort(checkIn)} – ${formatDateShort(checkOut)} (${nightsText(nights)}). ${
      free ? 'Esas fechas están disponibles.' : 'Ojo: esas fechas están ocupadas.'
    }${quote && diff !== null ? ` Precio de las nuevas fechas: ${formatCLP(quote.total)} (${diff === 0 ? 'igual que antes' : diff > 0 ? `${formatCLP(diff)} más` : `${formatCLP(-diff)} menos`}).` : ''}${
      message ? ` Mensaje: "${message}".` : ''
    } Respóndele por WhatsApp o correo; si lo aceptan, cambia las fechas desde el panel.`,
    b!,
  ).catch((e) => console.error(e))

  back(id, `ok=solicitud&libre=${free ? 1 : 0}`)
}
