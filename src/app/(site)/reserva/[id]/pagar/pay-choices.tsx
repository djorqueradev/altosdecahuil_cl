'use client'

import { useState } from 'react'
import { useFormStatus } from 'react-dom'
import { PayMethodPicker, formatUSD, paypalUsd, type PayMethod, type PayPalOffer } from '@/components/pay-method-picker'
import { formatCLP } from '@/lib/money'

type Choice = { kind: string; amount: number; title: string; hint: string }

function Submit({ amount, method, paypal }: { amount: number; method: PayMethod; paypal?: PayPalOffer | null }) {
  const { pending } = useFormStatus()
  const viaPayPal = method === 'paypal' && paypal
  return (
    <button type="submit" disabled={pending} className="fx-btn flex min-h-[56px] w-full items-center justify-center rounded-full bg-amber px-4 text-center text-[17px] font-bold text-amber-ink disabled:opacity-70">
      {pending
        ? viaPayPal
          ? 'Abriendo PayPal…'
          : 'Abriendo Mercado Pago…'
        : viaPayPal
          ? `Pagar ${formatUSD(paypalUsd(amount, paypal))} con PayPal`
          : `Pagar ${formatCLP(amount)} con Mercado Pago`}
    </button>
  )
}

/** Opciones de pago (abono o total) como tarjetas grandes; con una sola opción, solo el botón. Si hay PayPal, también el medio de pago. */
export function PayChoices({ choices, beforeSubmit, paypal }: { total: number; choices: Choice[]; beforeSubmit?: React.ReactNode; paypal?: PayPalOffer | null }) {
  const [kind, setKind] = useState(choices[0]?.kind ?? 'full')
  const [method, setMethod] = useState<PayMethod>('mercadopago')
  const current = choices.find((c) => c.kind === kind) ?? choices[0]
  return (
    <>
      {choices.length > 1 ? (
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-1 text-[12px] font-semibold uppercase tracking-[3px] text-amber">¿Cuánto quieres pagar?</legend>
          {choices.map((c) => (
            <label
              key={c.kind}
              className={`flex cursor-pointer items-center gap-4 rounded-[14px] border p-4 transition-colors ${kind === c.kind ? 'border-amber bg-amber/10' : 'border-cream/15 bg-ink hover:border-cream/30'}`}
            >
              <input type="radio" name="kind" value={c.kind} checked={kind === c.kind} onChange={() => setKind(c.kind)} className="h-5 w-5 shrink-0 accent-amber" />
              <span className="flex-1">
                <span className="block text-[16px] font-bold">{c.title}</span>
                <span className="mt-0.5 block text-[14px] leading-snug text-sub">{c.hint}</span>
              </span>
              <span className="text-right">
                <span className="block text-[18px] font-bold tabular-nums">{method === 'paypal' && paypal ? formatUSD(paypalUsd(c.amount, paypal)) : formatCLP(c.amount)}</span>
                {method === 'paypal' && paypal && <span className="block text-[12px] text-muted">{formatCLP(c.amount)} + {paypal.surcharge}%</span>}
              </span>
            </label>
          ))}
        </fieldset>
      ) : (
        <>
          <input type="hidden" name="kind" value={current?.kind} />
          <div className="flex items-center justify-between gap-4 rounded-[14px] bg-ink p-4">
            <span><span className="block text-[16px] font-bold">{current?.title}</span><span className="mt-0.5 block text-[14px] text-sub">{current?.hint}</span></span>
            <span className="text-right">
              <span className="block text-[20px] font-bold tabular-nums">{method === 'paypal' && paypal ? formatUSD(paypalUsd(current?.amount ?? 0, paypal)) : formatCLP(current?.amount ?? 0)}</span>
              {method === 'paypal' && paypal && <span className="block text-[12px] text-muted">{formatCLP(current?.amount ?? 0)} + {paypal.surcharge}%</span>}
            </span>
          </div>
        </>
      )}
      {paypal ? <PayMethodPicker value={method} onChange={setMethod} amount={current?.amount ?? 0} paypal={paypal} /> : <input type="hidden" name="method" value="mercadopago" />}
      {beforeSubmit}
      <Submit amount={current?.amount ?? 0} method={method} paypal={paypal} />
    </>
  )
}
