import 'server-only'
import { todayInChile } from '@/lib/dates'
import { sendOwnerAlert } from '@/lib/email'
import { notifyAdmins } from '@/lib/push'
import { supabaseAdmin } from '@/lib/supabase/admin'
import type { Booking } from '@/lib/types'

/**
 * Reservas web/manuales que Airbnb o Booking todavía no bloquean en su calendario.
 * Airbnb y Booking leen nuestro calendario cada 1–4 horas; esto avisa para no esperar.
 */

export type ChannelLink = { channel: 'airbnb' | 'booking'; url: string; steps: string }
export type PendingBlock = {
  booking: Booking & { cabins: { name: string } | null }
  missing: ('airbnb' | 'booking')[]
  links: ChannelLink[]
}

const NAME = { airbnb: 'Airbnb', booking: 'Booking.com' } as const

function linkFor(channel: 'airbnb' | 'booking', icalUrl: string): ChannelLink {
  if (channel === 'airbnb') {
    const id = /ical\/(\d+)\.ics/.exec(icalUrl)?.[1]
    return {
      channel,
      url: id ? `https://www.airbnb.cl/multicalendar/${id}` : 'https://www.airbnb.cl/multicalendar',
      steps: 'Disponibilidad → Conectar calendarios → el de Altos de Cahuil → Actualizar calendario',
    }
  }
  return { channel, url: 'https://admin.booking.com/', steps: 'Tarifas y disponibilidad → Sincronizar calendarios → Importar ahora' }
}

/** Lista para "Hoy": cada reserva con los canales que aún no la bloquean y cómo forzarlo. */
export async function pendingChannelBlocks(): Promise<PendingBlock[]> {
  const db = supabaseAdmin()
  const [{ data: feeds }, { data: rows, error }] = await Promise.all([
    db.from('channel_feeds').select('cabin_id, channel, ical_url').in('channel', ['airbnb', 'booking']),
    db
      .from('bookings')
      .select('*, cabins(name)')
      .eq('status', 'confirmed')
      .in('source', ['direct', 'manual'])
      .gt('check_out', todayInChile())
      .or('airbnb_blocked_at.is.null,booking_blocked_at.is.null')
      .order('check_in')
      .limit(30),
  ])
  if (error || !rows?.length) return [] // (o falta correr el SQL de estas columnas)
  const out: PendingBlock[] = []
  for (const b of rows as PendingBlock['booking'][]) {
    const connected = (feeds ?? []).filter((f) => f.cabin_id === b.cabin_id) as { channel: 'airbnb' | 'booking'; ical_url: string }[]
    const missing = connected.filter((f) => (f.channel === 'airbnb' ? !b.airbnb_blocked_at : !b.booking_blocked_at))
    if (missing.length) out.push({ booking: b, missing: missing.map((m) => m.channel), links: missing.map((m) => linkFor(m.channel, m.ical_url)) })
  }
  return out
}

/** Avisos escalonados si alguna reserva sigue sin bloquear: a los 5 y 15 min al celular; a los 30, celular y correo. */
const STAGES = [5, 15, 30]

export async function alertChannelBlocks() {
  let sent = 0
  for (const p of await pendingChannelBlocks()) {
    const b = p.booking
    const count = b.channel_alert_count ?? (b.channel_alerted_at ? STAGES.length : 0)
    if (count >= STAGES.length) continue
    const minutes = (Date.now() - Date.parse(b.paid_at ?? b.created_at)) / 60_000
    if (minutes < STAGES[count]) continue
    // Solo reservas confirmadas en las últimas 24 h: las antiguas no disparan avisos (siguen visibles en "Hoy").
    if (minutes > 24 * 60) continue
    // Si pasó mucho tiempo (por ejemplo, la tarea estuvo detenida), se salta a la etapa que corresponde.
    let stage = count
    while (stage + 1 < STAGES.length && minutes >= STAGES[stage + 1]) stage++

    const names = p.missing.map((m) => NAME[m]).join(' y ')
    const who = `${b.guest_first_name} ${b.guest_last_name === '-' ? '' : b.guest_last_name}`.trim()
    const mins = STAGES[stage]
    const how = p.links.map((l) => `${NAME[l.channel]}: ${l.steps}`).join(' · ')
    const title = `${stage === STAGES.length - 1 ? 'URGENTE · ' : ''}${mins} min sin bloquear en ${names}: ${who}`
    const body = `${b.cabins?.name ?? 'Cabaña'}, ${b.check_in} → ${b.check_out}. Fuérzalo ahora: ${how}.`
    if (stage === STAGES.length - 1) await sendOwnerAlert(title, `${body} El panel lo marca solo cuando ya esté bloqueada.`, b).catch((e) => console.error(e))
    else await notifyAdmins({ title, body, url: '/admin', tag: `bloqueo-${b.id}` })

    const now = new Date().toISOString()
    const { error } = await supabaseAdmin().from('bookings').update({ channel_alert_count: stage + 1, channel_alerted_at: now }).eq('id', b.id)
    // Si aún no existe la columna del contador, se marca como avisada para no repetir cada minuto.
    if (error) await supabaseAdmin().from('bookings').update({ channel_alerted_at: now }).eq('id', b.id)
    sent++
  }
  return sent
}
