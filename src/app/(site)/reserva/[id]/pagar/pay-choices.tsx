'use client'

import { useState } from 'react'
import { useFormStatus } from 'react-dom'
import { PayMethodPicker, formatUSD, paypalUsd, type PayMethod, type PayPalOffer } from '@/components/pay-method-picker'
import { formatCLP } from '@/lib/money'

export type Choice = { kind: string; amount: number; title: string; hint: string }

function Submit({ amount, method, paypal, transfer }: { amount: number; method: PayMethod; paypal?: PayPalOffer | null; transfer: boolean }) {
  const { pending } = useFormStatus()
  const viaPayPal = method === 'paypal' && paypal
  return (
    <button type="submit" disabled={pending} className="fx-btn flex min-h-[56px] w-full items-center justify-center rounded-full bg-amber px-4 text-center text-[17px] font-bold text-amber-ink disabled:opacity-70">
      {transfer
        ? pending
          ? 'Un momento…'
          : `Transferir ${formatCLP(amount)}`
        : pending
        ? viaPayPal
          ? 'Abriendo PayPal…'
          : 'Abriendo Mercado Pago…'
        : viaPayPal
          ? `Pagar ${formatUSD(paypalUsd(amount, paypal))} con PayPal`
          : `Pagar ${formatCLP(amount)} con Mercado Pago`}
    </button>
  )
}

/** ¿Cuánto pagar?: abono o total como tarjetas grandes; con una sola opción, solo el monto. */
export function ChoiceCards({ choices, kind, setKind, usd }: { choices: Choice[]; kind: string; setKind: (k: string) => void; usd?: PayPalOffer | null }) {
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
                <span className="block text-[18px] font-bold tabular-nums">{usd ? formatUSD(paypalUsd(c.amount, usd)) : formatCLP(c.amount)}</span>
                {usd && <span className="block text-[12px] text-muted">{formatCLP(c.amount)} + {usd.surcharge}%</span>}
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
              <span className="block text-[20px] font-bold tabular-nums">{usd ? formatUSD(paypalUsd(current?.amount ?? 0, usd)) : formatCLP(current?.amount ?? 0)}</span>
              {usd && <span className="block text-[12px] text-muted">{formatCLP(current?.amount ?? 0)} + {usd.surcharge}%</span>}
            </span>
          </div>
        </>
      )}
    </>
  )
}

/** Opciones de pago (abono o total) como tarjetas grandes; con una sola opción, solo el botón. Si hay PayPal, también el medio de pago. */
export function PayChoices({ choices, beforeSubmit, paypal, only }: { total: number; choices: Choice[]; beforeSubmit?: React.ReactNode; paypal?: PayPalOffer | null; only?: 'paypal' | 'transferencia' }) {
  const [kind, setKind] = useState(choices[0]?.kind ?? 'full')
  const [method, setMethod] = useState<PayMethod>(only === 'paypal' ? 'paypal' : 'mercadopago')
  const current = choices.find((c) => c.kind === kind) ?? choices[0]
  return (
    <>
      <ChoiceCards choices={choices} kind={kind} setKind={setKind} usd={method === 'paypal' ? paypal : null} />
      {paypal && !only ? <PayMethodPicker value={method} onChange={setMethod} amount={current?.amount ?? 0} paypal={paypal} /> : <input type="hidden" name="method" value={method} />}
      {beforeSubmit}
      <Submit amount={current?.amount ?? 0} method={method} paypal={paypal} transfer={only === 'transferencia'} />
    </>
  )
}
