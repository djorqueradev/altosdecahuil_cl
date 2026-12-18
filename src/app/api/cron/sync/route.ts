import { NextResponse } from 'next/server'
import { alertChannelBlocks } from '@/lib/channel-blocks'
import { runScheduledEmails } from '@/lib/email'
import { env } from '@/lib/env'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { expirePendingBookings, syncChannels } from '@/lib/sync'

/**
 * Tarea programada: importa los calendarios de Booking/Airbnb libera reservas sin pagar
 * y envía los recordatorios / agradecimientos del día.
 * Llamar con el header  Authorization: Bearer <CRON_SECRET>  (Vercel Cron lo envía solo).
 */
export async function GET(req: Request) {
  const secret = env.cronSecret()
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'no autorizado' }, { status: 401 })
  }
  const expired = await expirePendingBookings()
  // Corre cada minuto (por las alertas), pero Airbnb/Booking se leen como máximo cada ~5 minutos.
  const { data: feeds } = await supabaseAdmin().from('channel_feeds').select('last_synced_at')
  const newest = (feeds ?? []).reduce((m, f) => Math.max(m, f.last_synced_at ? Date.parse(f.last_synced_at) : 0), 0)
  const results = Date.now() - newest >= 270_000 ? await syncChannels() : 'reciente'
  const emails = await runScheduledEmails().catch((e) => ({ error: String(e) }))
  const channelAlerts = await alertChannelBlocks().catch((e) => String(e))
  return NextResponse.json({ ok: true, expired, results, emails, channelAlerts })
}
