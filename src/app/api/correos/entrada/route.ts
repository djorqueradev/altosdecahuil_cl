import { after, NextResponse } from 'next/server'
import { syncChannels } from '@/lib/sync'
import { isEmailInboxToken, processInboundEmail, type InboundMessage, type ProcessResult } from '@/lib/channel-inbox'
import { logError } from '@/lib/errors'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * Recibe los correos de Airbnb y Booking que manda el script de Google (Gmail de las cabañas).
 * Cabecera x-altos-token con la clave del panel. Cuerpo: { messages: [{ id, from, subject, date, text }] }.
 */
export async function POST(req: Request) {
  const token = req.headers.get('x-altos-token') ?? ''
  if (!(await isEmailInboxToken(token))) return NextResponse.json({ error: 'Clave inválida' }, { status: 401 })

  let body: { messages?: unknown }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'JSON inválido' }, { status: 400 })
  }
  const list = Array.isArray(body.messages) ? body.messages.slice(0, 40) : []
  const results: ProcessResult[] = []
  for (const raw of list) {
    const m = raw as Partial<InboundMessage>
    if (!m || typeof m.id !== 'string' || typeof m.subject !== 'string') continue
    const msg: InboundMessage = { id: m.id.slice(0, 200), from: String(m.from ?? '').slice(0, 300), subject: m.subject.slice(0, 500), date: typeof m.date === 'string' ? m.date : undefined, text: String(m.text ?? '').slice(0, 30000) }
    try {
      results.push(await processInboundEmail(msg))
    } catch (e) {
      await logError({ category: 'sincronizacion', message: 'Error leyendo un correo de Airbnb/Booking', error: e, context: { asunto: msg.subject }, key: 'inbox-crash' })
      results.push({ id: msg.id, status: 'fallido', message: 'Error interno' })
    }
  }
  // Llegó algo nuevo de Airbnb/Booking: releer sus calendarios apenas respondemos (sin hacer esperar al script)
  if (results.some((r) => r.status !== 'duplicado')) {
    after(async () => {
      await syncChannels().catch((e) => logError({ category: 'sincronizacion', message: 'No se pudo releer los calendarios tras un correo', error: e, key: 'inbox-sync' }))
    })
  }
  return NextResponse.json({ ok: true, results })
}
