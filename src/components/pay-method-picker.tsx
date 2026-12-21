'use client'

import { MercadoPagoLogo } from '@/components/mercadopago-logo'
import { PayPalMark } from '@/components/paypal-mark'
import { formatCLP } from '@/lib/money'

export type PayPalOffer = { surcharge: number; rate: number; clientId: string }
export type PayMethod = 'mercadopago' | 'paypal'
/** Evento de ventana para que otras partes de la página (p. ej. el resumen) sepan qué medio eligió. */
export const PAY_METHOD_EVENT = 'ac:paymethod'

/** Dólares que se cobran por PayPal (mismo cálculo que el servidor). */
export function paypalUsd(clp: number, o: PayPalOffer) {
  return Math.ceil(((clp * (1 + o.surcharge / 100)) / o.rate) * 100) / 100
}
export const formatUSD = (n: number) => `USD ${n.toLocaleString('es-CL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

/** El huésped elige con qué pagar: Mercado Pago (pesos) o PayPal (dólares, con recargo). */
export function PayMethodPicker({ value, onChange, amount, paypal }: { value: PayMethod; onChange: (m: PayMethod) => void; amount: number; paypal: PayPalOffer }) {
  const usd = paypalUsd(amount, paypal)
  const card = (on: boolean) =>
    `flex cursor-pointer items-start gap-3.5 rounded-[14px] border p-4 transition-colors ${on ? 'border-amber bg-amber/10' : 'border-cream/15 bg-ink hover:border-cream/30'}`
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-1 text-[12px] font-semibold uppercase tracking-[3px] text-amber">¿Cómo quieres pagar?</legend>
      <label className={card(value === 'mercadopago')}>
        <input type="radio" name="method" value="mercadopago" checked={value === 'mercadopago'} onChange={() => onChange('mercadopago')} className="mt-2.5 h-5 w-5 shrink-0 accent-amber" />
        <span className="min-w-0 flex-1">
          <span className="flex min-h-10 flex-wrap items-center justify-between gap-x-3">
            {/* El archivo del logo ya trae su área de protección: no lo recortamos, solo lo alineamos. */}
            <MercadoPagoLogo className="-my-3 -ml-2" />
            <span className="text-[17px] font-bold tabular-nums">{formatCLP(amount)}</span>
          </span>
          <span className="mt-1 block text-[14px] leading-snug text-sub">En pesos chilenos: tarjetas de crédito, débito o saldo en Mercado Pago.</span>
        </span>
      </label>
      <label className={card(value === 'paypal')}>
        <input type="radio" name="method" value="paypal" checked={value === 'paypal'} onChange={() => onChange('paypal')} className="mt-2.5 h-5 w-5 shrink-0 accent-amber" />
        <span className="min-w-0 flex-1">
          <span className="flex min-h-10 flex-wrap items-center justify-between gap-x-3">
            <PayPalMark clientId={paypal.clientId} />
            <span className="text-[17px] font-bold tabular-nums">{formatUSD(usd)}</span>
          </span>
          <span className="mt-1 block text-[14px] leading-snug text-sub">
            En dólares, para tarjetas o cuentas del extranjero.
            {paypal.surcharge > 0 && <> Incluye {paypal.surcharge}% de recargo por la comisión de PayPal (no reembolsable).</>}
          </span>
          <span className="mt-1 block text-[12px] text-muted">Dólar de hoy {formatCLP(Math.round(paypal.rate))} · equivale a {formatCLP(amount)}{paypal.surcharge > 0 ? ` + ${paypal.surcharge}%` : ''}</span>
        </span>
      </label>
    </fieldset>
  )
}
