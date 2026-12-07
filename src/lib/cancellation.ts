// Política de cancelación "Flexible", la misma que usamos en Airbnb:
// - Hasta 24 horas antes del check-in: reembolso total.
// - Con menos de 24 horas: se cobra una noche y se devuelve el resto.
// - Durante la estadía: se cobran las noches ya usadas más una noche adicional y se devuelve el resto
//   (la limpieza no se devuelve si ya llegaron).
// Estadías de 28 noches o más: política estricta para estadías largas (ver más abajo).
import { addDays, diffDays } from '@/lib/dates'
import type { Booking } from '@/lib/types'

/** Desde cuántas noches rige la política de estadías largas. */
export const LONG_STAY = 28

export type CancelPhase = 'free' | 'late' | 'during'

export type CancelQuote =
  | { ok: false; reason: string }
  | {
      ok: true
      phase: CancelPhase
      nightsCharged: number
      charged: number
      refund: number
      /** El reembolso se hace solo por Mercado Pago. */
      automatic: boolean
      deadline: string // ISO local de Chile: hasta cuándo es gratis
    }

/** 'YYYY-MM-DDTHH:mm' en hora de Chile. */
export function chileNow(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Santiago',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now)
  const g = (t: string) => parts.find((p) => p.type === t)?.value ?? '00'
  return `${g('year')}-${g('month')}-${g('day')}T${g('hour')}:${g('minute')}`
}

const asUtc = (local: string) => Date.parse(`${local}:00Z`)
const hhmm = (v: string | null | undefined, fallback: string) => (/^\d{1,2}:\d{2}$/.test((v ?? '').trim()) ? v!.trim().padStart(5, '0') : fallback)

export function cancelQuote(b: Booking, checkInFrom: string | null | undefined, now = new Date()): CancelQuote {
  if (b.status !== 'confirmed') return { ok: false, reason: 'Esta reserva no está activa.' }
  const local = chileNow(now)
  const today = local.slice(0, 10)
  if (today >= b.check_out) return { ok: false, reason: 'La estadía ya terminó.' }

  const checkInAt = `${b.check_in}T${hhmm(checkInFrom, '14:00')}`
  const hoursLeft = (asUtc(checkInAt) - asUtc(local)) / 3_600_000
  const nightly = b.nights > 0 ? Math.round(b.subtotal / b.nights) : b.subtotal
  const deadlineMs = asUtc(checkInAt) - 24 * 3_600_000
  const deadline = new Date(deadlineMs).toISOString().slice(0, 16)

  let phase: CancelPhase
  let nightsCharged: number
  let charged: number
  if (b.nights >= LONG_STAY) {
    // Estadías largas (28+ noches), "Política estricta para estadías largas" de Airbnb:
    // gratis si cancela dentro de las 48 h después de reservar y faltando 28 días o más;
    // si no, los primeros 30 días no se devuelven (si ya llegó: lo usado + 30 días).
    const bookedAt = Date.parse(b.paid_at ?? b.created_at)
    const within48h = now.getTime() - bookedAt <= 48 * 3_600_000
    const daysLeft = diffDays(today, b.check_in)
    const started = hoursLeft <= 0
    if (!started && within48h && daysLeft >= 28) {
      phase = 'free'
      nightsCharged = 0
      charged = 0
    } else if (!started) {
      phase = 'late'
      nightsCharged = Math.min(b.nights, 30)
      charged = nightly * nightsCharged
    } else {
      phase = 'during'
      nightsCharged = Math.min(b.nights, Math.max(0, diffDays(b.check_in, today)) + 30)
      charged = nightly * nightsCharged + b.cleaning_fee
    }
  } else if (hoursLeft >= 24) {
    phase = 'free'
    nightsCharged = 0
    charged = 0
  } else if (today < b.check_in || (today === b.check_in && hoursLeft > 0)) {
    phase = 'late'
    nightsCharged = Math.min(1, b.nights)
    charged = nightly * nightsCharged
  } else {
    phase = 'during'
    const used = Math.max(0, diffDays(b.check_in, today))
    nightsCharged = Math.min(b.nights, used + 1)
    charged = nightly * nightsCharged + b.cleaning_fee
  }
  if (phase === 'during' && nightsCharged === b.nights) charged = b.total
  charged = Math.min(charged, b.total)
  const refund = Math.max(0, b.amount_paid - charged)
  const automatic = b.payment_method === 'mercadopago' && !!b.mp_order_id && !!b.mp_payment_id
  return { ok: true, phase, nightsCharged, charged, refund, automatic, deadline }
}

/** Para mostrar: "viernes 12 de diciembre a las 14:00". */
export function deadlineText(deadline: string, fmt: (d: string) => string): string {
  return `${fmt(deadline.slice(0, 10))} a las ${deadline.slice(11, 16)}`
}

export const nightsText = (n: number) => `${n} ${n === 1 ? 'noche' : 'noches'}`

/** Fecha de salida mínima para pedir un cambio de fechas. */
export const minCheckOut = (checkIn: string) => addDays(checkIn, 1)

/** Por qué no corresponde (o corresponde poco) reembolso, en palabras para el huésped. */
export function noRefundReason(nights: number, phase: CancelPhase): string {
  if (nights >= LONG_STAY) return 'en estadías de 28 noches o más los primeros 30 días no son reembolsables'
  if (phase === 'during') return 'cancelaste durante tu estadía, y en ese caso se cobran las noches usadas más una noche adicional'
  return 'cancelaste con menos de 24 horas antes del check-in, y en ese caso se cobra la primera noche'
}
