import { NextResponse } from 'next/server'
import { env } from '@/lib/env'
import { syncChannels } from '@/lib/sync'

/**
 * Sincroniza solo los calendarios de Airbnb/Booking (rápido). Lo llama el script de Gmail
 * apenas llega un correo de Airbnb o Booking. Header: Authorization: Bearer <CRON_SECRET>.
 * Si justo hay otra sincronización en curso, esa lectura se salta (no se duplica nada).
 */
async function handle(req: Request) {
  const secret = env.cronSecret()
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'no autorizado' }, { status: 401 })
  }
  const results = await syncChannels()
  return NextResponse.json({
    ok: results.every((r) => r.ok),
    read: results.filter((r) => !r.skipped).length,
    skipped: results.filter((r) => r.skipped).length,
    errors: results.filter((r) => !r.ok).map((r) => r.error),
  })
}

export const POST = handle
export const GET = handle
