import 'server-only'
import { cache } from 'react'
import { supabaseAdmin } from '@/lib/supabase/admin'

export type Settings = {
  check_in_from: string
  check_in_until: string
  check_out_until: string
  cancellation_policy: string
  pets_policy: string
  house_rules: string
  payment_hold_minutes: number
  contact_phone: string
  contact_email: string
  whatsapp: string
  instagram: string
  notify_emails: string
  email_reminders: boolean
  reminder_days: number
  email_early_reminders: boolean
  early_reminder_days: number
  email_thanks: boolean
  /** Correo para pagar el saldo, a la hora del check-in. */
  email_balance: boolean
  email_abandoned: boolean
  /** % de abono sugerido para el link de pago. */
  deposit_percent: number
  /** Horas que se guardan las fechas esperando el pago del link. */
  payment_link_hours: number
  /** Ofrecer PayPal (en dólares) además de Mercado Pago. Requiere las credenciales en Vercel. */
  paypal_enabled: boolean
  /** Recargo que paga el huésped al elegir PayPal (comisión + conversión). */
  paypal_surcharge_percent: number
  /** Avisar las llegadas con estos días de anticipación (0 = solo el mismo día). */
  notice_days: number
  /** Hora (Chile) a la que llegan al celular los avisos del día. */
  notice_hour: number
  /** Recarga de DIRECTV que se propone por defecto. */
  tv_default_days: number
  tv_default_amount: number
  /** Cuenta para recibir transferencias (se le muestra al huésped en su página de pago). */
  transfer_bank: string
  transfer_account_type: string
  transfer_account_number: string
  transfer_holder: string
  transfer_rut: string
  transfer_email: string
}

export const DEFAULT_SETTINGS: Settings = {
  check_in_from: '',
  check_in_until: '',
  check_out_until: '',
  cancellation_policy: '',
  pets_policy: '',
  house_rules: '',
  payment_hold_minutes: 30,
  contact_phone: '+56 9 8197 5916',
  contact_email: 'altos.cahuil@gmail.com',
  whatsapp: '56981975916',
  instagram: '',
  notify_emails: '',
  email_reminders: true,
  reminder_days: 3,
  email_early_reminders: true,
  early_reminder_days: 7,
  email_thanks: true,
  email_balance: false, // la columna nace encendida: apagado aquí = todavía falta correr el SQL
  email_abandoned: true,
  deposit_percent: 50,
  payment_link_hours: 24,
  paypal_enabled: false,
  paypal_surcharge_percent: 10,
  notice_days: 2,
  notice_hour: 9,
  tv_default_days: 5,
  tv_default_amount: 5000,
  transfer_bank: '',
  transfer_account_type: '',
  transfer_account_number: '',
  transfer_holder: '',
  transfer_rut: '',
  transfer_email: '',
}

/** Configuración del negocio editable desde el panel (una sola fila). */
export const getSettings = cache(async (): Promise<Settings> => {
  try {
    const { data } = await supabaseAdmin().from('settings').select('*').eq('id', 1).maybeSingle()
    return { ...DEFAULT_SETTINGS, ...(data ?? {}) } as Settings
  } catch {
    return DEFAULT_SETTINGS
  }
})

export function phoneHref(s: Settings) {
  return `tel:${s.contact_phone.replace(/[^\d+]/g, '')}`
}
export function whatsappHref(s: Settings, text?: string) {
  const n = s.whatsapp.replace(/\D/g, '')
  return `https://wa.me/${n}${text ? `?text=${encodeURIComponent(text)}` : ''}`
}
export function orConsult(v: string) {
  return v.trim() || 'Consúltanos'
}
