'use client'

import { useEffect, useState } from 'react'
import { PAY_METHOD_EVENT, formatUSD, paypalUsd, type PayMethod, type PayPalOffer } from '@/components/pay-method-picker'
import { formatCLP } from '@/lib/money'

/** Total del resumen: en pesos, o en dólares con el recargo si el huésped eligió PayPal. */
export function SummaryTotal({ total, paypal }: { total: number; paypal: PayPalOffer | null }) {
  const [method, setMethod] = useState<PayMethod>('mercadopago')
  useEffect(() => {
    const on = (e: Event) => setMethod((e as CustomEvent<PayMethod>).detail)
    window.addEventListener(PAY_METHOD_EVENT, on)
    return () => window.removeEventListener(PAY_METHOD_EVENT, on)
  }, [])

  if (method !== 'paypal' || !paypal) {
    return (
      <div className="flex justify-between border-t border-line pt-2.5 text-lg font-bold text-cream">
        <span>Total (CLP)</span>
        <span>{formatCLP(total)}</span>
      </div>
    )
  }
  const fee = Math.round((total * paypal.surcharge) / 100)
  return (
    <>
      {fee > 0 && (
        <div className="flex justify-between">
          <span>Recargo PayPal ({paypal.surcharge}%)</span>
          <span>{formatCLP(fee)}</span>
        </div>
      )}
      <div className="flex justify-between border-t border-line pt-2.5 text-lg font-bold text-cream">
        <span>Total (USD)</span>
        <span className="tabular-nums">{formatUSD(paypalUsd(total, paypal))}</span>
      </div>
      <p className="-mt-1 text-right text-xs text-muted">
        {formatCLP(total + fee)} al dólar de hoy ({formatCLP(Math.round(paypal.rate))})
      </p>
    </>
  )
}
