import { NextResponse } from 'next/server'
import { alertChannelBlocks } from '@/lib/channel-blocks'
import { runScheduledEmails } from '@/lib/email'
import { reconcilePayPal } from '@/lib/payments'
import { env } from '@/lib/env'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { expirePendingBookings, syncChannels } from '@/lib/sync'
import { logError } from '@/lib/errors'
import { sendDueNotices } from '@/lib/notices'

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
  // Antes de vencer reservas: cobra los pagos de PayPal aprobados en que el huésped no volvió al sitio.
  const fail = (task: string) => async (e: unknown) => (await logError({ category: 'cron', message: `Falló: ${task}`, error: e, key: `cron-${task}` }), String(e))
  const paypal = await reconcilePayPal().catch(fail('revisar pagos de PayPal'))
  const expired = await expirePendingBookings()
  // Corre cada minuto (por las alertas), pero Airbnb/Booking se leen como máximo cada ~5 minutos.
  const { data: feeds } = await supabaseAdmin().from('channel_feeds').select('last_synced_at')
  const newest = (feeds ?? []).reduce((m, f) => Math.max(m, f.last_synced_at ? Date.parse(f.last_synced_at) : 0), 0)
  const results = Date.now() - newest >= 270_000 ? await syncChannels() : 'reciente'
  const emails = await runScheduledEmails().catch(async (e) => ({ error: await fail('correos programados')(e) }))
  const channelAlerts = await alertChannelBlocks().catch(fail('alertas de bloqueo en canales'))
  const notices = await sendDueNotices().catch(fail('avisos de llegadas y DIRECTV'))
  return NextResponse.json({ ok: true, paypal, expired, results, emails, channelAlerts, notices })
}
