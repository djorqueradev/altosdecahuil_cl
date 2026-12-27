import type { Payment } from '@/lib/payments'
import type { Booking } from '@/lib/types'

/** Alerta de la reserva mientras hay un comprobante por revisar. */
export const RECEIPT_ALERT = 'Comprobante de transferencia por revisar'

/**
 * Reserva pagada completa por transferencia (registrada en el panel) sin ningún comprobante:
 * devuelve el pago al que hay que adjuntarlo, o null si no falta nada.
 */
export function missingReceiptOf(b: Pick<Booking, 'status' | 'payment_method' | 'total' | 'amount_paid'>, payments: Payment[]): Payment | null {
  if (b.status !== 'confirmed' || b.payment_method !== 'transferencia' || b.total <= 0 || b.amount_paid < b.total) return null
  const paid = payments.filter((p) => p.status === 'paid' && p.method === 'transferencia' && p.amount > 0)
  return paid.length && paid.every((p) => !p.receipt_path) ? paid[paid.length - 1] : null
}
