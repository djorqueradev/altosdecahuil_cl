// Medio de pago de una reserva (sin acceso a la base: se usa en el panel, el sitio y los correos).
import type { Settings } from '@/lib/settings'
import type { Booking } from '@/lib/types'

export type PayVia = 'transferencia' | 'mercadopago' | 'paypal' | 'efectivo' | 'otro'
const VIAS: PayVia[] = ['transferencia', 'mercadopago', 'paypal', 'efectivo', 'otro']
export const isPayVia = (v: unknown): v is PayVia => VIAS.includes(v as PayVia)

/** "Recibimos tu pago {por transferencia}" */
export const PAID_BY: Record<string, string> = {
  transferencia: 'por transferencia',
  efectivo: 'en efectivo',
  mercadopago: 'por Mercado Pago',
  paypal: 'por PayPal',
}

type TransferSettings = Pick<Settings, 'transfer_bank' | 'transfer_account_type' | 'transfer_account_number' | 'transfer_holder' | 'transfer_rut' | 'transfer_email'>

/** ¿Están los datos mínimos para que alguien pueda transferir? */
export const transferReady = (s: TransferSettings) => [s.transfer_bank, s.transfer_account_number, s.transfer_holder, s.transfer_rut].every((v) => !!v?.trim())

export function transferRows(s: TransferSettings) {
  return [
    { label: 'Banco', value: s.transfer_bank },
    { label: 'Tipo de cuenta', value: s.transfer_account_type },
    { label: 'Número de cuenta', value: s.transfer_account_number },
    { label: 'Titular', value: s.transfer_holder },
    { label: 'RUT', value: s.transfer_rut },
    { label: 'Correo', value: s.transfer_email },
  ].filter((r) => r.value?.trim())
}

/**
 * Cómo paga esta reserva. Las manuales creadas antes de existir `pay_via` que ya abonaron por
 * transferencia siguen por transferencia, siempre que haya una cuenta configurada.
 */
export function payViaOf(b: Pick<Booking, 'pay_via' | 'payment_method' | 'source'>, canTransfer: boolean): PayVia | null {
  if (isPayVia(b.pay_via)) return b.pay_via
  return canTransfer && b.source === 'manual' && b.payment_method === 'transferencia' ? 'transferencia' : null
}

export const RECEIPT_TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' }
export const RECEIPT_MAX_BYTES = 10 * 1024 * 1024
