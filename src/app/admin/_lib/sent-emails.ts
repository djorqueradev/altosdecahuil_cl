// Correos enviados: se leen directo de Resend (incluye si se entregó, se abrió o rebotó).
import 'server-only'
import { env } from '@/lib/env'

export type SentEmail = {
  id: string
  to: string[]
  subject: string
  created_at: string
  last_event: string | null
}

export type SentEmailFull = SentEmail & { html: string | null; text: string | null; from: string }

export const EVENT: Record<string, { label: string; tone: 'green' | 'amber' | 'red' | 'gray' | 'blue' }> = {
  opened: { label: 'Abierto', tone: 'green' },
  clicked: { label: 'Abrió un enlace', tone: 'green' },
  delivered: { label: 'Entregado', tone: 'blue' },
  sent: { label: 'Enviado', tone: 'gray' },
  queued: { label: 'En cola', tone: 'gray' },
  scheduled: { label: 'Programado', tone: 'gray' },
  delivery_delayed: { label: 'Demorado', tone: 'amber' },
  bounced: { label: 'Rebotó', tone: 'red' },
  complained: { label: 'Marcado como spam', tone: 'red' },
  failed: { label: 'Falló', tone: 'red' },
  canceled: { label: 'Cancelado', tone: 'gray' },
}

async function resend<T>(path: string): Promise<T> {
  const key = env.resendApiKey()
  if (!key) throw new Error('Falta configurar RESEND_API_KEY en Vercel.')
  const res = await fetch(`https://api.resend.com${path}`, { headers: { Authorization: `Bearer ${key}` }, cache: 'no-store' })
  if (!res.ok) {
    const body = await res.text().catch(() => '')
    if (res.status === 401 || /restricted/i.test(body))
      throw new Error('La clave de Resend que está en Vercel solo permite enviar. Para ver los correos enviados, crea en Resend una clave con "Full access" y reemplázala en RESEND_API_KEY.')
    throw new Error(`Resend respondió ${res.status}`)
  }
  return res.json() as Promise<T>
}

/** Los últimos correos enviados (hasta `max`, de 100 en 100). */
export async function listSentEmails(max = 400): Promise<SentEmail[]> {
  const out: SentEmail[] = []
  let after: string | undefined
  while (out.length < max) {
    const page = await resend<{ data: SentEmail[]; has_more?: boolean }>(`/emails?limit=100${after ? `&after=${after}` : ''}`)
    out.push(...(page.data ?? []))
    if (!page.has_more || !page.data?.length) break
    after = page.data[page.data.length - 1].id
  }
  return out
}

export function getSentEmail(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error('Correo no encontrado')
  return resend<SentEmailFull>(`/emails/${id}`)
}
