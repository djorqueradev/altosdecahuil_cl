import 'server-only'
import { createHash } from 'node:crypto'
import { supabaseAdmin } from '@/lib/supabase/admin'

/**
 * Registro de errores para el panel (Panel → Errores). Cada error queda clasificado, con un resumen
 * claro y el log completo. Los repetidos (mismo tipo y mensaje) se agrupan y se cuentan.
 * Nunca lanza: si la tabla no existe, solo queda en los logs de Vercel.
 */

export type ErrorCategory = 'devolucion' | 'pago' | 'webhook' | 'sincronizacion' | 'correo' | 'notificacion' | 'cron' | 'servidor'

export const ERROR_TITLE: Record<ErrorCategory, string> = {
  devolucion: 'Devolución fallida',
  pago: 'Pago fallido',
  webhook: 'Aviso de Mercado Pago fallido',
  sincronizacion: 'Sincronización fallida',
  correo: 'Correo no enviado',
  notificacion: 'Notificación fallida',
  cron: 'Tarea automática fallida',
  servidor: 'Error del sitio',
}

export type ErrorRow = {
  id: string
  created_at: string
  last_seen_at: string
  category: ErrorCategory
  title: string
  message: string | null
  detail: string | null
  booking_id: string | null
  context: Record<string, unknown> | null
  count: number
  resolved_at: string | null
  resolved_by: string | null
}

/** Texto completo de un error: mensaje, respuesta del proveedor (PayPal, Mercado Pago…), causas y stack. */
export function describeError(err: unknown): string {
  const parts: string[] = []
  let e: unknown = err
  for (let depth = 0; e && depth < 4; depth++) {
    if (e instanceof Error) {
      parts.push(`${depth ? 'Causa: ' : ''}${e.name}: ${e.message}`)
      const extra = e as Error & { status?: number; body?: unknown; digest?: string; code?: string }
      if (extra.status) parts.push(`HTTP ${extra.status}`)
      if (extra.code) parts.push(`Código: ${extra.code}`)
      if (extra.digest) parts.push(`Digest: ${extra.digest}`)
      if (extra.body !== undefined) parts.push(`Respuesta:\n${safeJson(extra.body)}`)
      if (e.stack) parts.push(e.stack.split('\n').slice(1, 9).join('\n'))
      e = (e as Error & { cause?: unknown }).cause
    } else {
      parts.push(typeof e === 'string' ? e : safeJson(e))
      break
    }
  }
  return parts.join('\n')
}

function safeJson(v: unknown) {
  try {
    return JSON.stringify(v, null, 2).slice(0, 6000)
  } catch {
    return String(v)
  }
}

const shortMessage = (err: unknown) => (err instanceof Error ? err.message : typeof err === 'string' ? err : safeJson(err)).split('\n')[0].slice(0, 400)

export async function logError(o: {
  category: ErrorCategory
  /** Resumen claro para el panel (si no, el mensaje del error). */
  message?: string
  error?: unknown
  bookingId?: string | null
  context?: Record<string, unknown>
  /** Para agrupar repetidos (por defecto, el tipo + el mensaje sin números). */
  key?: string
}) {
  const message = (o.message ?? shortMessage(o.error)).slice(0, 500)
  const detail = [o.error !== undefined ? describeError(o.error) : '', o.context ? `Contexto:\n${safeJson(o.context)}` : ''].filter(Boolean).join('\n\n').slice(0, 12000)
  console.error(`[${o.category}] ${message}`, o.error ?? '')
  try {
    const fingerprint = fingerprintOf(o.category, o.key ?? message.replace(/[0-9a-f]{8}-[0-9a-f-]{27}|\d+/gi, '#'))
    const db = supabaseAdmin()
    const since = new Date(Date.now() - 24 * 3600_000).toISOString()
    const { data: prev, error: readErr } = await db
      .from('error_log')
      .select('id, count')
      .eq('fingerprint', fingerprint)
      .is('resolved_at', null)
      .gte('last_seen_at', since)
      .order('last_seen_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (readErr) return
    const now = new Date().toISOString()
    if (prev) {
      await db.from('error_log').update({ count: prev.count + 1, last_seen_at: now, message, detail, booking_id: o.bookingId ?? undefined }).eq('id', prev.id)
    } else {
      await db.from('error_log').insert({
        category: o.category,
        title: ERROR_TITLE[o.category],
        message,
        detail,
        booking_id: o.bookingId ?? null,
        context: o.context ?? null,
        fingerprint,
      })
    }
  } catch (e) {
    console.error('logError', e)
  }
}

const fingerprintOf = (category: ErrorCategory, key: string) => createHash('sha1').update(`${category}|${key}`).digest('hex').slice(0, 20)

/** Marca como resuelto lo que se arregló solo (p. ej. un canal que volvió a sincronizar bien). */
export async function autoResolve(category: ErrorCategory, key: string) {
  try {
    await supabaseAdmin()
      .from('error_log')
      .update({ resolved_at: new Date().toISOString(), resolved_by: 'auto' })
      .eq('fingerprint', fingerprintOf(category, key))
      .is('resolved_at', null)
  } catch {}
}

/** Clasifica un error no controlado según dónde ocurrió (para instrumentation.ts). */
export function categoryForPath(path: string): ErrorCategory {
  if (path.startsWith('/api/mercadopago')) return 'webhook'
  if (path.startsWith('/api/paypal') || path.startsWith('/api/bookings') || path.includes('/pagar')) return 'pago'
  if (path.includes('/gestionar')) return 'devolucion'
  if (path.startsWith('/api/cron')) return 'cron'
  if (path.startsWith('/api/sync') || path.startsWith('/api/ical')) return 'sincronizacion'
  return 'servidor'
}
