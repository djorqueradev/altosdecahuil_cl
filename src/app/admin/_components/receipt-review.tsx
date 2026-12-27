'use client'

import { useState } from 'react'
import { formatCLP } from '@/lib/money'
import type { Payment } from '@/lib/payments'
import { reviewReceiptAction } from '../actions'
import { cls } from './ui'

/** Comprobante de transferencia que subió el huésped: verlo, aprobarlo con lo que llegó o rechazarlo. */
export function ReceiptReview({ payment: p, balance, pending, busy, act }: { payment: Payment; balance: number; pending: boolean; busy: boolean; act: (fn: () => ReturnType<typeof reviewReceiptAction>) => Promise<unknown> }) {
  const [amount, setAmount] = useState(Math.min(p.amount, balance))
  const [rejecting, setRejecting] = useState(false)
  const [reason, setReason] = useState('')
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-amber/40 bg-amber/10 p-3.5 text-sm">
      <p className="text-amber-light">
        Comprobante por revisar: dice que transfirió <strong>{formatCLP(p.amount)}</strong>. {pending ? 'Sus fechas siguen apartadas mientras lo revisas.' : 'Revisa que haya llegado a tu cuenta.'}
      </p>
      <a href={`/admin/comprobantes/${p.id}`} target="_blank" rel="noreferrer" className={`${cls.ghostSm} self-start`}>Ver comprobante</a>
      {rejecting ? (
        <>
          <label className={cls.label}>
            Motivo (se lo mandamos al huésped)
            <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="Ej: el monto no coincide" className={cls.input} />
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => act(() => reviewReceiptAction(p.id, { approve: false, reason }))} className={cls.danger}>Rechazar comprobante</button>
            <button type="button" disabled={busy} onClick={() => setRejecting(false)} className={cls.ghostSm}>Volver</button>
          </div>
        </>
      ) : (
        <>
          <label className={cls.label}>
            Monto que llegó (CLP)
            <input value={amount ? formatCLP(amount).replace('$', '').trim() : ''} onChange={(e) => setAmount(Math.max(0, Number(e.target.value.replace(/[^\d]/g, '')) || 0))} inputMode="numeric" className={cls.input} />
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy || !amount} onClick={() => act(() => reviewReceiptAction(p.id, { approve: true, amount }))} className={cls.btnSm}>Aprobar pago</button>
            <button type="button" disabled={busy} onClick={() => setRejecting(true)} className={cls.ghostSm}>Rechazar</button>
          </div>
        </>
      )}
    </div>
  )
}
