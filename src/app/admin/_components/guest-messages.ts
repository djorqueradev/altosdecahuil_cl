// Mensajes de WhatsApp ya escritos: se abren en el teléfono listos para revisar y enviar.
import { addDays, formatDate } from '@/lib/dates'
import { GUEST_TBD } from '@/lib/guests'
import { formatCLP } from '@/lib/money'
import type { PayVia } from '@/lib/pay-via'
import { site } from '@/lib/site'

/** Sin un teléfono válido, WhatsApp abre la lista de contactos para elegir a quién mandarlo. */
export function waLink(phone: string, text: string) {
  let digits = phone.replace(/\D/g, '')
  if (digits.length === 9 && digits.startsWith('9')) digits = `56${digits}`
  return `https://wa.me/${digits.length < 8 ? '' : digits}?text=${encodeURIComponent(text)}`
}

const hello = (name: string) => (name.trim() && name !== GUEST_TBD ? `Hola ${name.trim()}` : 'Hola')

export type PayLink = {
  guestName: string
  /** "Cabaña 1, 20 dic al 22 dic" */
  summary: string
  /** "un abono de $85.000 o el total de $170.000" / "el saldo de $85.000" */
  amountText: string
  /** Medio elegido para lo que falta (null = lo elige el huésped). */
  via?: PayVia | null
  /** true = reserva apartada esperando el primer pago; false = saldo de una reserva confirmada. */
  hold?: boolean
  /** Ya pagó todo por transferencia: solo falta que adjunte el comprobante. */
  receiptOnly?: boolean
  url: string
}

export function payLinkText({ guestName, summary, amountText, via, hold, receiptOnly, url }: PayLink) {
  const hi = `${hello(guestName)}, te escribimos de Altos de Cahuil.`
  const how = via === 'paypal' ? 'PayPal' : 'Mercado Pago'
  if (receiptOnly) return `${hi} Para dejar todo en orden con tu reserva (${summary}), sube aquí el comprobante de tu transferencia: ${url}`
  if (via === 'transferencia') return `${hi} ${hold ? 'Para confirmar' : 'Para completar el pago de'} tu reserva (${summary}), transfiere ${amountText}. Los datos de la cuenta están aquí y ahí mismo subes el comprobante: ${url}`
  if (hold) return `${hi} Para confirmar tu reserva (${summary}), completa tus datos y paga ${amountText} con ${how} aquí: ${url}`
  return `${hi} Si quieres dejar pagado ${amountText} de tu reserva (${summary}), puedes hacerlo con ${how} aquí: ${url} (o al llegar, como prefieras).`
}

export type GuestMessage = { id: 'pago' | 'confirmacion' | 'llegada' | 'saldo'; label: string; text: string; suggested: boolean }

type Stay = {
  name: string
  cabin: string
  checkIn: string
  checkOut: string
  times: { checkIn: string; checkOut: string }
  today: string
  total: number
  paid: number
  /** Solo reservas del sistema: tienen página propia. */
  code?: string
  bookingUrl?: string
  /** Cómo se paga el saldo ("Puedes pagarlo aquí: …"). null = no corresponde cobrarlo ahora. */
  balanceHow: string | null
}

const day = (d: string) => formatDate(d).replace(',', '')
const lines = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join('\n')

/** Mensajes de una estadía confirmada, con el que toca mandar ahora marcado como sugerido. */
export function stayMessages(s: Stay): GuestMessage[] {
  const due = Math.max(0, s.total - s.paid)
  const upcoming = s.checkIn >= s.today
  const canCharge = due > 0 && s.balanceHow !== null
  const next: GuestMessage['id'] | null =
    canCharge && s.checkIn <= s.today ? 'saldo' : !upcoming ? null : s.checkIn <= addDays(s.today, 3) ? 'llegada' : 'confirmacion'
  const dates = lines(`Llegada: ${day(s.checkIn)}, desde las ${s.times.checkIn}`, `Salida: ${day(s.checkOut)}, hasta las ${s.times.checkOut}`)
  const list: Omit<GuestMessage, 'suggested'>[] = []
  if (upcoming) {
    list.push({
      id: 'confirmacion',
      label: 'Confirmación',
      text: lines(
        `${hello(s.name)}, tu reserva en Altos de Cahuil está confirmada${s.code ? ` (${s.code})` : ''}.`,
        '\n' + s.cabin,
        dates,
        s.total > 0 && (due > 0 ? `Total: ${formatCLP(s.total)} · Pagado: ${formatCLP(s.paid)} · Saldo: ${formatCLP(due)}` : `Total: ${formatCLP(s.total)}, pagado completo`),
        s.bookingUrl && `\nAquí puedes ver tu reserva: ${s.bookingUrl}`,
        '\n¡Nos vemos pronto!',
      ),
    })
    list.push({
      id: 'llegada',
      label: 'Indicaciones de llegada',
      text: lines(
        `${hello(s.name)}, ${s.checkIn === s.today ? 'hoy te esperamos' : 'ya falta poco para tu estadía'} en la ${s.cabin} de Altos de Cahuil.`,
        '\n' + dates,
        `\nDirección: ${site.address}, ${site.locality}. ${site.directionsHint}`,
        `Google Maps: ${site.mapsHref}`,
        `Waze: ${site.wazeHref}`,
        '\n¿A qué hora piensas llegar? Así te esperamos con la cabaña lista.',
      ),
    })
  }
  if (canCharge) {
    list.push({
      id: 'saldo',
      label: `Cobrar saldo ${formatCLP(due)}`,
      text: lines(
        `${hello(s.name)}, te escribimos de Altos de Cahuil. Queda un saldo de ${formatCLP(due)} de tu estadía en la ${s.cabin}${s.code ? ` (reserva ${s.code})` : ''}.`,
        `\n${s.balanceHow}`,
        '\nSi ya lo pagaste, avísanos y lo revisamos.',
      ),
    })
  }
  return list.map((m) => ({ ...m, suggested: m.id === next }))
}

/** Cómo pagar el saldo, según el medio elegido en el panel. */
export function balanceHow(via: PayVia | null, payUrl: string, transferReady: boolean) {
  if (via === 'efectivo') return 'Puedes pagarlo en efectivo a quien te recibe.'
  if (via === 'otro' || (via === 'transferencia' && !transferReady)) return 'Respóndenos por aquí y coordinamos el pago.'
  if (via === 'transferencia') return `Los datos para transferir están aquí y ahí mismo subes el comprobante: ${payUrl}`
  return `Puedes pagarlo aquí: ${payUrl}`
}
