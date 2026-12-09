'use client'

import { useState } from 'react'
import { IconChat, IconMail } from '@/components/icons'
import { cls } from './ui'

function waLink(phone: string, text: string) {
  const digits = phone.replace(/\D/g, '')
  if (digits.length < 8) return null
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`
}

/** El link de pago de una reserva, listo para copiar, mandar por WhatsApp o por correo. */
export function PayLinkBox({
  bookingId,
  guestName,
  phone,
  summary,
  amountText,
  hold,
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
  /** true = reserva apartada esperando el primer pago; false = saldo de una reserva confirmada. */
  hold?: boolean
  onEmail?: () => void
  emailLabel?: string
  busy?: boolean
}) {
  const url = `${typeof window === 'undefined' ? '' : window.location.origin}/reserva/${bookingId}/pagar`
  const [copied, setCopied] = useState(false)
  const hello = guestName && guestName !== 'Por completar' ? `Hola ${guestName}` : 'Hola'
  const text = hold
    ? `${hello}, te escribimos de Altos de Cahuil. Para confirmar tu reserva (${summary}), completa tus datos y paga ${amountText} con Mercado Pago aquí: ${url}`
    : `${hello}, te escribimos de Altos de Cahuil. Si quieres dejar pagado ${amountText} de tu reserva (${summary}), puedes hacerlo con Mercado Pago aquí: ${url} (o al llegar, como prefieras).`
  const wa = phone ? waLink(phone, text) : null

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
      <p className="text-xs font-semibold uppercase tracking-[1.5px] text-muted">Link de pago</p>
      <div className="flex items-center gap-2">
        <input readOnly value={url} onFocus={(e) => e.currentTarget.select()} aria-label="Link de pago" className={`${cls.input} min-w-0 flex-1 text-[13px]`} />
        <button type="button" onClick={copy} className={cls.btnSm}>{copied ? '¡Copiado!' : 'Copiar'}</button>
      </div>
      <div className="flex flex-wrap gap-2">
        {wa && <a href={wa} target="_blank" rel="noreferrer" className={cls.btnSm}><IconChat size={16} /> Mandar por WhatsApp</a>}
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
