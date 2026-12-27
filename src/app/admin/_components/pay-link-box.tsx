'use client'

import { useState } from 'react'
import { IconChat, IconMail } from '@/components/icons'
import type { PayVia } from '@/lib/pay-via'
import { cls } from './ui'

/** Sin un teléfono válido, WhatsApp abre la lista de contactos para elegir a quién mandarlo. */
function waLink(phone: string, text: string) {
  const digits = phone.replace(/\D/g, '')
  return `https://wa.me/${digits.length < 8 ? '' : digits}?text=${encodeURIComponent(text)}`
}

/** El link de pago de una reserva, listo para copiar, mandar por WhatsApp o por correo. */
export function PayLinkBox({
  bookingId,
  guestName,
  phone,
  summary,
  amountText,
  via,
  hold,
  receiptOnly,
  onEmail,
  emailLabel,
  busy,
}: {
  bookingId: string
  guestName: string
  phone: string
  /** "Cabaña 1, 2026-12-20 al 2026-12-22" */
  summary: string
  /** "un abono de $85.000 o el total de $170.000" / "el saldo de $85.000" */
  amountText: string
  /** Medio elegido para lo que falta (null = lo elige el huésped). */
  via?: PayVia | null
  /** Ya pagó todo por transferencia: solo falta que adjunte el comprobante. */
  receiptOnly?: boolean
  /** true = reserva apartada esperando el primer pago; false = saldo de una reserva confirmada. */
  hold?: boolean
  onEmail?: () => void
  emailLabel?: string
  busy?: boolean
}) {
  const url = `${typeof window === 'undefined' ? '' : window.location.origin}/reserva/${bookingId}/${receiptOnly ? 'transferencia' : 'pagar'}`
  const transfer = via === 'transferencia'
  const how = via === 'paypal' ? 'PayPal' : 'Mercado Pago'
  const title = receiptOnly ? 'Link para subir el comprobante' : transfer ? 'Link para transferir' : 'Link de pago'
  const [copied, setCopied] = useState(false)
  const hello = guestName && guestName !== 'Por completar' ? `Hola ${guestName}` : 'Hola'
  const text = receiptOnly
    ? `${hello}, te escribimos de Altos de Cahuil. Para dejar todo en orden con tu reserva (${summary}), sube aquí el comprobante de tu transferencia: ${url}`
    : transfer
    ? `${hello}, te escribimos de Altos de Cahuil. ${hold ? 'Para confirmar' : 'Para completar el pago de'} tu reserva (${summary}), transfiere ${amountText}. Los datos de la cuenta están aquí y ahí mismo subes el comprobante: ${url}`
    : hold
    ? `${hello}, te escribimos de Altos de Cahuil. Para confirmar tu reserva (${summary}), completa tus datos y paga ${amountText} con ${how} aquí: ${url}`
    : `${hello}, te escribimos de Altos de Cahuil. Si quieres dejar pagado ${amountText} de tu reserva (${summary}), puedes hacerlo con ${how} aquí: ${url} (o al llegar, como prefieras).`
  const wa = waLink(phone, text)

  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
    } catch {
      const t = document.createElement('textarea')
      t.value = url
      document.body.appendChild(t)
      t.select()
      document.execCommand('copy')
      t.remove()
    }
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-cream/10 bg-ink p-3.5">
      <p className="text-xs font-semibold uppercase tracking-[1.5px] text-muted">{title}</p>
      <div className="flex items-center gap-2">
        <input readOnly value={url} onFocus={(e) => e.currentTarget.select()} aria-label={title} className={`${cls.input} min-w-0 flex-1 text-[13px]`} />
        <button type="button" onClick={copy} className={cls.btnSm}>{copied ? '¡Copiado!' : 'Copiar'}</button>
      </div>
      <div className="flex flex-wrap gap-2">
        <a href={wa} target="_blank" rel="noreferrer" className={cls.btnSm}><IconChat size={16} /> Mandar por WhatsApp</a>
        {onEmail && (
          <button type="button" disabled={busy} onClick={onEmail} className={cls.ghostSm}>
            <IconMail size={14} /> {emailLabel ?? 'Mandar por correo'}
          </button>
        )}
      </div>
      <p className="text-xs text-muted">El WhatsApp sale con el mensaje y el link listos; solo revisa y envía.</p>
    </div>
  )
}
