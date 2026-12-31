import 'server-only'
import { notifyChannelBooking, sendAbandonedEmails } from '@/lib/email'
import { addDays, todayInChile } from '@/lib/dates'
import { parseICS } from '@/lib/ical'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { autoResolve, logError } from '@/lib/errors'

type Feed = { id: string; cabin_id: string; channel: 'booking' | 'airbnb' | 'hospitable'; ical_url: string; last_synced_at: string | null }

export type SyncResult = { feedId: string; channel: string; ok: boolean; events: number; error?: string; skipped?: boolean }

/**
 * ¿Es una reserva o solo un cierre manual? Airbnb lo indica ("Reserved" vs "Not available");
 * Booking siempre manda "CLOSED - Not available", así que un cierre de más de 30 noches se toma como cierre.
 * Solo las reservas bloquean la web y se reenvían a los otros canales.
 */
function isReservationEvent(channel: Feed['channel'], summary: string, start: string, end: string) {
  if (channel === 'airbnb') return /reserv/i.test(summary)
  if (channel === 'booking') return (Date.parse(end) - Date.parse(start)) / 86_400_000 <= 30
  return true
}

/**
 * Airbnb no manda el nombre del huésped, pero sí el enlace a la reserva en la descripción.
 * Guardamos su código junto al título ("Reserved (HMABC12345)"), igual que hace Hospitable.
 */
function eventSummary(channel: Feed['channel'], e: { summary: string; description?: string }) {
  const code = channel === 'airbnb' ? e.description?.match(/\/reservations\/details\/(HM[A-Z0-9]+)/i)?.[1] : undefined
  return code ? `${e.summary.slice(0, 150)} (${code.toUpperCase()})` : e.summary.slice(0, 200)
}

async function syncFeed(feed: Feed): Promise<SyncResult> {
  const db = supabaseAdmin()
  const startedAt = new Date().toISOString()

  // Candado por calendario: si otra sincronización (cada 5 min, correo o botón) ya lo está leyendo,
  // esta se salta, así nunca se pisan ni mandan dos veces el mismo aviso. Vence solo en 45 s.
  const { data: got, error: lockErr } = await db
    .from('channel_feeds')
    .update({ sync_lock_until: new Date(Date.now() + 45_000).toISOString() })
    .eq('id', feed.id)
    .or(`sync_lock_until.is.null,sync_lock_until.lt.${startedAt}`)
    .select('id')
  if (!lockErr && !got?.length) return { feedId: feed.id, channel: feed.channel, ok: true, events: 0, skipped: true }
  const locked = !lockErr

  try {
    const res = await fetch(feed.ical_url, {
      headers: { 'User-Agent': 'AltosDeCahuil-CalendarSync/1.0' },
      cache: 'no-store',
      signal: AbortSignal.timeout(12_000),
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const text = await res.text()
    if (!text.includes('BEGIN:VCALENDAR')) throw new Error('La URL no devolvió un calendario iCal')

    const minDate = addDays(todayInChile(), -1)
    let events = parseICS(text).filter((e) => e.end >= minDate)
    // ¿Este canal ya bloqueó las fechas de nuestras reservas web/manuales? (sus noches aparecen como no disponibles)
    if (feed.channel === 'airbnb' || feed.channel === 'booking') await markChannelBlocks(feed, events).catch((e) => console.error('markChannelBlocks', e))

    // Los canales nos devuelven nuestras propias reservas/bloqueos (los importan desde nuestra web):
    // se descartan los que coinciden exactamente con algo que ya tenemos, para no reenviarlos al otro canal.
    if (events.length) {
      const [{ data: own }, { data: blocks }] = await Promise.all([
        db.from('bookings').select('check_in, check_out').eq('cabin_id', feed.cabin_id).in('status', ['confirmed', 'pending']).gte('check_out', minDate),
        db.from('blocks').select('start_date, end_date').eq('cabin_id', feed.cabin_id).gte('end_date', minDate),
      ])
      const mine = new Set([...(own ?? []).map((b) => `${b.check_in}|${b.check_out}`), ...(blocks ?? []).map((k) => `${k.start_date}|${k.end_date}`)])
      events = events.filter((e) => !mine.has(`${e.start}|${e.end}`) && !/altosdecahuil/i.test(e.uid))
    }

    // "Eco": una reserva de otro canal que nosotros le publicamos a este y que vuelve en su calendario
    // con las mismas fechas (Booking marca todo como "CLOSED"). No es una reserva nueva: se guarda como cierre.
    const { data: others } = await db
      .from('external_events')
      .select('start_date, end_date')
      .eq('cabin_id', feed.cabin_id)
      .neq('channel', feed.channel)
      .eq('is_reservation', true)
      .gte('end_date', minDate)
    const otherRes = new Set((others ?? []).map((o) => `${o.start_date}|${o.end_date}`))
    // Si en el panel le pusieron huésped a un cierre, es una reserva de verdad: bloquea la web y el otro canal.
    const withGuest = await relinkChannelGuests(feed, events, minDate)
    // Un "Reserved" de Airbnb nunca es un eco (los devuelve como "Not available"). Sin esta excepción, los dos canales
    // se descartan entre sí al leerse a la vez y la reserva deja de bloquear.
    const isRes = (e: (typeof events)[number]) => {
      const reservation = isReservationEvent(feed.channel, e.summary, e.start, e.end)
      if (feed.channel === 'airbnb' && reservation) return true
      return (reservation || withGuest.has(e.uid)) && !otherRes.has(`${e.start}|${e.end}`)
    }

    // Reservas que aparecen por primera vez (no en la primera lectura del calendario): aviso al celular.
    let fresh: typeof events = []
    if (events.length && feed.last_synced_at) {
      const { data: known } = await db.from('external_events').select('uid').eq('feed_id', feed.id)
      const seen = new Set((known ?? []).map((k) => k.uid))
      const today = todayInChile()
      fresh = events.filter((e) => !seen.has(e.uid) && e.end > today && isRes(e)).slice(0, 5)
    }

    if (events.length) {
      const { error } = await db.from('external_events').upsert(
        events.map((e) => ({
          feed_id: feed.id,
          cabin_id: feed.cabin_id,
          channel: feed.channel,
          uid: e.uid,
          start_date: e.start,
          end_date: e.end,
          summary: eventSummary(feed.channel, e),
          is_reservation: isRes(e),
          last_seen_at: startedAt,
        })),
        { onConflict: 'feed_id,uid' },
      )
      if (error) throw error
    }
    // Lo que ya no viene en el calendario se canceló en el canal: se borra.
    const { error: delErr } = await db.from('external_events').delete().eq('feed_id', feed.id).lt('last_seen_at', startedAt)
    if (delErr) throw delErr

    await db
      .from('channel_feeds')
      .update({ last_synced_at: startedAt, last_status: 'ok', last_event_count: events.length })
      .eq('id', feed.id)
    if (fresh.length) {
      const { data: cab } = await db.from('cabins').select('name').eq('id', feed.cabin_id).maybeSingle()
      for (const e of fresh) await notifyChannelBooking(feed.channel, cab?.name ?? 'Cabaña', e.start, e.end)
    }
    await autoResolve('sincronizacion', `feed-${feed.id}`)
    return { feedId: feed.id, channel: feed.channel, ok: true, events: events.length }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    const name = feed.channel === 'airbnb' ? 'Airbnb' : feed.channel === 'booking' ? 'Booking' : feed.channel
    await logError({ category: 'sincronizacion', message: `${name}: no se pudo leer el calendario — ${msg}`.slice(0, 400), error: e, context: { feed: feed.id, canal: feed.channel, cabaña: feed.cabin_id }, key: `feed-${feed.id}` })
    await db.from('channel_feeds').update({ last_synced_at: startedAt, last_status: `error: ${msg}`.slice(0, 300) }).eq('id', feed.id)
    return { feedId: feed.id, channel: feed.channel, ok: false, events: 0, error: msg }
  } finally {
    if (locked) await db.from('channel_feeds').update({ sync_lock_until: null }).eq('id', feed.id)
  }
}

/**
 * Datos de huéspedes puestos en el panel (channel_guests): devuelve los uid que tienen huésped.
 * Los canales a veces cambian el uid o las fechas de un evento; aquí se vuelve a enlazar para no perder los datos.
 */
async function relinkChannelGuests(feed: Feed, events: { uid: string; start: string; end: string }[], minDate: string): Promise<Set<string>> {
  const db = supabaseAdmin()
  const { data, error } = await db.from('channel_guests').select('id, uid, start_date, end_date').eq('cabin_id', feed.cabin_id).eq('channel', feed.channel).gte('end_date', minDate)
  if (error || !data?.length) return new Set() // (o falta correr el SQL)
  const byUid = new Map(events.map((e) => [e.uid, e]))
  const linked = new Set(data.filter((g) => byUid.has(g.uid)).map((g) => g.uid as string))
  for (const g of data) {
    const same = byUid.get(g.uid)
    if (same) {
      if (same.start !== g.start_date || same.end !== g.end_date) await db.from('channel_guests').update({ start_date: same.start, end_date: same.end }).eq('id', g.id)
      continue
    }
    const moved = events.find((e) => e.start === g.start_date && e.end === g.end_date && !linked.has(e.uid))
    if (!moved) continue
    const { error: upErr } = await db.from('channel_guests').update({ uid: moved.uid }).eq('id', g.id)
    if (!upErr) linked.add(moved.uid)
  }
  return linked
}

/** Sincroniza los calendarios de Booking/Airbnb (de una cabaña o de todas). */
export async function syncChannels(cabinId?: string): Promise<SyncResult[]> {
  let q = supabaseAdmin().from('channel_feeds').select('id, cabin_id, channel, ical_url, last_synced_at')
  if (cabinId) q = q.eq('cabin_id', cabinId)
  const { data, error } = await q
  if (error) throw error
  return Promise.all(((data ?? []) as Feed[]).map(syncFeed))
}

/** Marca como vencidas las reservas pendientes cuyo plazo de pago terminó. */
export async function expirePendingBookings() {
  const { data, error } = await supabaseAdmin()
    .from('bookings')
    .update({ status: 'expired' })
    .eq('status', 'pending')
    .lt('expires_at', new Date().toISOString())
    .select('*, cabins!bookings_cabin_id_fkey(name, slug)')
  if (error) throw error
  if (data?.length) await sendAbandonedEmails(data).catch((e) => console.error(e))
  return data?.length ?? 0
}

/** Marca las reservas propias cuyas noches (de hoy en adelante) ya aparecen ocupadas en el calendario del canal. */
async function markChannelBlocks(feed: Feed, events: { start: string; end: string }[]) {
  const col = feed.channel === 'airbnb' ? 'airbnb_blocked_at' : 'booking_blocked_at'
  const db = supabaseAdmin()
  const today = todayInChile()
  const { data, error } = await db
    .from('bookings')
    .select('id, check_in, check_out')
    .eq('cabin_id', feed.cabin_id)
    .eq('status', 'confirmed')
    .in('source', ['direct', 'manual', 'airbnb', 'booking'])
    .gt('check_out', today)
    .is(col, null)
  const covered = (d: string) => events.some((e) => e.start <= d && e.end > d)
  // Reservas que vinieron del correo de este mismo canal: anotar que siguen apareciendo en su calendario
  const { data: mine } = await db
    .from('bookings')
    .select('id, check_in, check_out')
    .eq('source', feed.channel)
    .eq('channel_cabin_id', feed.cabin_id)
    .eq('status', 'confirmed')
    .gt('check_out', today)
  const seen = (mine ?? []).filter((b) => events.some((e) => e.start <= (b.check_in > today ? b.check_in : today) && e.end >= b.check_out)).map((b) => b.id)
  if (seen.length) await db.from('bookings').update({ channel_seen_at: new Date().toISOString() }).in('id', seen)
  if (error || !data?.length) return
  const done: string[] = []
  for (const b of data) {
    let ok = true
    for (let d = b.check_in > today ? b.check_in : today; d < b.check_out; d = addDays(d, 1)) {
      if (!covered(d)) {
        ok = false
        break
      }
    }
    if (ok) done.push(b.id)
  }
  if (done.length) await db.from('bookings').update({ [col]: new Date().toISOString() }).in('id', done)
}
