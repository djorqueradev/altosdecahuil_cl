import 'server-only'
import { cache } from 'react'
import { channelCalendarUrl } from './channel-links'
import { loadOccupancy } from '@/app/admin/_lib/queries'
import { CHANNEL_NAME, KIND_LABEL, type CalItem } from '@/app/admin/_components/model'
import { chileNowMinutes } from '@/app/admin/_components/cleaning'
import { uncoveredRuns } from '@/app/admin/_components/closures'
import { addDays, diffDays, formatDate, formatDateShort, todayInChile } from './dates'
import { formatCLP } from './money'
import { getSettings } from './settings'
import { supabaseAdmin } from './supabase/admin'
import { tvStatus, type TvRecharge } from './tv'
import { notifyAdmins } from './push'
import { findClashes, type Clash } from '@/app/admin/_components/clashes'
import { logError } from './errors'

/**
 * Avisos del panel: llegadas que se acercan (web, manuales, por fuera, Airbnb, Booking)
 * la recarga de DIRECTV cuando se acaba antes o durante una estadía,
 * y las cabañas cerradas a mano en Airbnb que siguen a la venta en la web y en Booking.
 * Se ven en la campana del panel y los importantes llegan al celular (una sola vez cada uno).
 */
export type Notice = {
  key: string
  type: 'arrival' | 'block' | 'tv' | 'closed' | 'clash' | 'email'
  tone: 'urgent' | 'warn' | 'info'
  /** Fecha del evento (para ordenar y agrupar). */
  date: string
  title: string
  body: string
  href: string
  /** Clave con la que se manda al celular; null = solo dentro del panel. */
  pushKey: string | null
  /** Fechas para el botón "Bloquear" (noches incluidas). */
  block?: { label: string; cabinId: string; firstNight: string; lastNight: string }
  links?: { label: string; href: string; external?: boolean }[]
}

/** Cuánto mirar hacia adelante para los cierres de Airbnb. */
const CLOSED_AHEAD = 365
/** Al liberar una reserva, Airbnb la sigue mostrando cerrada unas horas: no se manda al celular antes de esto. */
const CLOSED_PUSH_AFTER_MS = 3 * 3600_000

const STAYS = new Set(['direct', 'manual', 'offline', 'booking', 'airbnb'])

export async function loadTvRecharges(): Promise<{ rows: TvRecharge[]; missing: boolean }> {
  const since = addDays(todayInChile(), -400)
  const { data, error } = await supabaseAdmin().from('tv_recharges').select('*').gte('recharged_on', since).order('recharged_on', { ascending: false })
  return error ? { rows: [], missing: true } : { rows: (data ?? []) as TvRecharge[], missing: false }
}

function when(today: string, d: string) {
  const n = diffDays(today, d)
  return n === 0 ? 'Hoy' : n === 1 ? 'Mañana' : n === 2 ? 'Pasado mañana' : `El ${formatDate(d)}`
}

function nightsText(a: string, b: string) {
  const n = diffDays(a, b)
  return `${n} ${n === 1 ? 'noche' : 'noches'}`
}

function href(it: CalItem) {
  const id = it.bookingId ?? it.blockId ?? it.eventId
  return `/admin/calendario?mes=${it.start.slice(0, 7)}${id ? `&reserva=${id}` : ''}`
}

/** Quién llega, en palabras ("Juan Pérez", "una reserva de Airbnb"). */
function guestName(it: CalItem, names: Map<string, string>) {
  if (it.bookingId && names.get(it.bookingId)) return names.get(it.bookingId)!
  if (it.kind === 'offline') return it.label || 'una reserva por fuera'
  if (it.channel === 'hospitable' && it.label) return it.label
  const ch = it.kind === 'airbnb' ? CHANNEL_NAME.airbnb : it.kind === 'booking' ? CHANNEL_NAME.booking : KIND_LABEL[it.kind]
  return it.label && it.label !== ch ? it.label : `una reserva de ${ch}`
}

/** Reservas que se cruzan desde hoy hasta un año más. */
export const loadClashes = cache(async (): Promise<{ clashes: Clash[]; items: CalItem[]; cabins: { id: string; name: string }[] }> => {
  const today = todayInChile()
  const [{ items }, { data: cabins }] = await Promise.all([
    loadOccupancy(today, addDays(today, 400)),
    supabaseAdmin().from('cabins').select('id, name').eq('active', true).order('sort_order'),
  ])
  const list = (cabins ?? []) as { id: string; name: string }[]
  return { clashes: findClashes(items, list.map((c) => c.id), today), items, cabins: list }
})

/** Avisos de hoy (una sola consulta por render, aunque los pidan el layout y la página). */
export const getNotices = cache(() => buildNotices())

export async function buildNotices(): Promise<Notice[]> {
  const today = todayInChile()
  const settings = await getSettings()
  const days = Math.max(0, Math.min(7, settings.notice_days ?? 2))
  const horizon = addDays(today, Math.max(days, 1))
  const [{ items, bookings }, tv, cabinsRes, feeds, seen] = await Promise.all([
    loadOccupancy(addDays(today, -30), addDays(today, CLOSED_AHEAD)),
    loadTvRecharges(),
    supabaseAdmin().from('cabins').select('id, name, slug').eq('active', true).order('sort_order'),
    supabaseAdmin().from('channel_feeds').select('cabin_id').eq('channel', 'booking'),
    supabaseAdmin().from('external_events').select('id, first_seen_at').eq('channel', 'airbnb').eq('is_reservation', false).gt('end_date', today),
  ])
  const cabins = cabinsRes.data ?? []
  const cabinName = new Map(cabins.map((c) => [c.id, c.name as string]))
  const byId = new Map(bookings.map((b) => [b.id, b]))
  const names = new Map(bookings.map((b) => [b.id, `${b.guest_first_name} ${b.guest_last_name !== '-' ? b.guest_last_name : ''}`.trim()]))
  const notices: Notice[] = []

  // Llegadas y bloqueos que empiezan dentro del aviso
  for (const it of items) {
    if (it.kind === 'pending' || it.kind === 'closed') continue
    if (it.start < today || it.start > addDays(today, days)) continue
    const cabin = cabinName.get(it.cabinId) ?? 'Cabaña'
    const n = diffDays(today, it.start)
    if (it.kind === 'block') {
      notices.push({
        key: `blk:${it.key}`,
        type: 'block',
        tone: 'info',
        date: it.start,
        title: `${when(today, it.start)} empieza un bloqueo`,
        body: `${cabin} · ${it.reason || 'Bloqueado'} · ${nightsText(it.start, it.end)}`,
        href: href(it),
        pushKey: null,
      })
      continue
    }
    const b = it.bookingId ? byId.get(it.bookingId) : undefined
    const guests = b?.guests ?? it.guest?.guests
    const total = b?.total ?? it.guest?.total ?? 0
    const paid = b?.amount_paid ?? it.guest?.paid ?? 0
    const time = b?.arrival_window || it.guest?.arrivalTime
    const source = it.channel === 'hospitable' ? `${CHANNEL_NAME[it.kind as 'airbnb' | 'booking'] ?? 'Airbnb/Booking'}` : KIND_LABEL[it.kind]
    const body = [
      cabin,
      nightsText(it.start, it.end),
      source,
      guests ? `${guests} pers.` : '',
      time ? `llega ${time}` : '',
      total > paid ? `saldo ${formatCLP(total - paid)}` : '',
    ].filter(Boolean).join(' · ')
    notices.push({
      key: `arr:${it.key}:${it.start}`,
      type: 'arrival',
      tone: n === 0 ? 'urgent' : n === 1 ? 'warn' : 'info',
      date: it.start,
      title: `${when(today, it.start)} llega ${guestName(it, names)}`,
      body,
      href: href(it),
      pushKey: `arr:${it.key}:${it.start}:${n === 0 ? 'hoy' : 'pronto'}`,
    })
  }

  // DIRECTV: solo cabañas con recargas registradas
  for (const c of cabins) {
    const s = tvStatus(c.id, tv.rows, today)
    if (!s.expiry || s.daysLeft === null) continue
    const stays = items.filter((it) => it.cabinId === c.id && STAYS.has(it.kind) && it.end > today && it.start <= horizon)
    const hit = stays.find((it) => it.end > s.expiry!) // ocupa la noche en que ya no hay señal, o después
    const lastDay = formatDate(s.lastDay!)
    if (hit) {
      const who = guestName(hit, names)
      const inHouse = hit.start <= today
      const body =
        s.daysLeft <= 0
          ? `Está sin señal desde el ${formatDate(s.expiry)}${inHouse ? ` y ${who} está alojando.` : ` y ${who} llega el ${formatDate(hit.start)}.`}`
          : `Tiene señal hasta el ${lastDay}${inHouse ? `, pero ${who} se queda hasta el ${formatDate(hit.end)}.` : ` y ${who} llega el ${formatDate(hit.start)} (hasta el ${formatDate(hit.end)}).`}`
      notices.push({
        key: `tv:${c.id}:${s.expiry}`,
        type: 'tv',
        tone: s.daysLeft <= 1 ? 'urgent' : 'warn',
        date: s.expiry < today ? today : s.lastDay!,
        title: `Recargar DIRECTV · ${c.name}`,
        body,
        href: '/admin#tv',
        pushKey: `tv:${c.id}:${s.expiry}:recargar`,
      })
    } else if (s.daysLeft <= 2 && s.daysLeft > -3) {
      notices.push({
        key: `tv:${c.id}:${s.expiry}`,
        type: 'tv',
        tone: 'info',
        date: s.expiry < today ? today : s.lastDay!,
        title: `DIRECTV · ${c.name}: ${s.daysLeft <= 0 ? 'sin señal' : s.daysLeft === 1 ? 'hoy es el último día' : 'mañana es el último día'}`,
        body: 'No hay huéspedes en los próximos días, así que puedes esperar para recargar.',
        href: '/admin#tv',
        pushKey: null,
      })
    }
  }

  // Cerrada a mano en Airbnb y abierta en lo demás. Los cierres de más de 30 noches son la ventana de disponibilidad
  // del anuncio, no un bloqueo puntual: esos se muestran en Booking / Airbnb.
  for (const it of items) {
    if (it.kind !== 'closed' || it.channel !== 'airbnb' || diffDays(it.start, it.end) > 30) continue
    const cabin = cabins.find((c) => c.id === it.cabinId)
    if (!cabin) continue
    const since = seen.data?.find((e) => e.id === it.eventId)?.first_seen_at
    for (const run of uncoveredRuns(it, items)) {
      if (run.end <= addDays(today, 1)) continue // solo queda esta noche
      const last = addDays(run.end, -1)
      const n = diffDays(run.start, run.end)
      const closedOnBooking = items.some((x) => x.kind === 'closed' && x.channel === 'booking' && x.cabinId === cabin.id && x.start < run.end && x.end > run.start)
      const onBooking = !closedOnBooking && !!feeds.data?.some((f) => f.cabin_id === cabin.id)
      const calendar = (c: { slug: string }, x: CalItem) => `/admin/calendario?mes=${run.start.slice(0, 7)}&vista=${c.slug}&reserva=${x.eventId}`
      // Mismas fechas exactas ocupadas por Booking en otra cabaña: puede ser un cierre puesto en la cabaña equivocada.
      const twin = items.find((x) => x.kind === 'booking' && !x.guest && x.cabinId !== cabin.id && x.start === it.start && x.end === it.end)
      const twinCabin = twin && cabins.find((c) => c.id === twin.cabinId)
      const key = `closed:${cabin.id}:${run.start}:${run.end}`
      notices.push({
        key,
        type: 'closed',
        tone: 'warn',
        date: today,
        title: `${cabin.name} está cerrada solo en Airbnb`,
        body: [
          n === 1 ? `Noche del ${formatDateShort(run.start)}.` : `Noches del ${formatDateShort(run.start)} al ${formatDateShort(last)} (${n}).`,
          `En la web${onBooking ? ' y en Booking' : ''} sigue a la venta: bloquéala aquí, o ábrela en Airbnb si fue un error.`,
          twinCabin ? `Ojo: en las mismas fechas Booking tiene ocupada la ${twinCabin.name}. Revisa que no se hayan equivocado de cabaña.` : '',
        ].filter(Boolean).join(' '),
        href: calendar(cabin, it),
        pushKey: since && Date.now() - Date.parse(since) >= CLOSED_PUSH_AFTER_MS ? key : null,
        block: { label: `Bloquear ${cabin.name}`, cabinId: cabin.id, firstNight: run.start < today ? today : run.start, lastNight: last },
        links: [
          { label: `${cabin.name} en Airbnb`, href: it.channelUrl ?? channelCalendarUrl('airbnb'), external: true },
          { label: `${cabin.name} en el calendario`, href: calendar(cabin, it) },
          ...(twin && twinCabin ? [{ label: `${twinCabin.name} en el calendario`, href: calendar(twinCabin, twin) }] : []),
          ...(onBooking || twin ? [{ label: 'Booking', href: channelCalendarUrl('booking'), external: true }] : []),
        ],
      })
    }
  }

  // Reservas cruzadas (desde hoy hasta un año más)
  const { clashes, cabins: allCabins } = await loadClashes()
  const nameOfCabin = new Map(allCabins.map((c) => [c.id, c.name]))
  const who = (it: CalItem) => `${guestName(it, names)} (${KIND_LABEL[it.kind]})`
  for (const c of clashes) {
    const free = c.freeCabinId ? nameOfCabin.get(c.freeCabinId) : null
    const target = c.move?.item ?? c.b
    notices.push({
      key: `clash:${c.key}`,
      type: 'clash',
      tone: 'urgent',
      date: c.start < today ? today : c.start,
      title: `⚠ Reservas cruzadas en ${nameOfCabin.get(c.cabinId) ?? 'una cabaña'}`,
      body: `${who(c.a)} y ${who(c.b)} se cruzan del ${formatDate(c.start)} al ${formatDate(c.end)}. ${
        c.move ? `${nameOfCabin.get(c.move.toCabinId)} está libre: puedes mover a ${guestName(c.move.item, names)} desde el panel.` : free ? `${free} está libre esas noches: ofrécele el cambio a uno de los huéspedes.` : 'No hay otra cabaña libre: habla con uno de los huéspedes.'
      }`,
      href: href(target),
      pushKey: `clash:${c.key}`,
    })
  }

  // Correos de Airbnb/Booking que no se pudieron registrar (últimos 7 días)
  const db = supabaseAdmin()
  const { data: failed } = await db.from('inbound_emails').select('id, subject, channel, error, created_at').eq('status', 'fallido').gte('created_at', new Date(Date.now() - 7 * 86_400_000).toISOString()).order('created_at', { ascending: false }).limit(5)
  for (const f of failed ?? []) {
    notices.push({
      key: `email:${f.id}`,
      type: 'email',
      tone: 'urgent',
      date: today,
      title: `No pude registrar un correo de ${f.channel === 'booking' ? 'Booking.com' : 'Airbnb'}`,
      body: `${f.error ?? 'Revísalo'} · «${String(f.subject ?? '').slice(0, 70)}». Mientras, se usa la sincronización por calendario.`,
      href: '/admin/canales#correos',
      pushKey: null,
    })
  }

  // Reservas leídas del correo que ya no aparecen en el calendario de su canal: ¿se canceló?
  const { data: feedRows } = await db.from('channel_feeds').select('cabin_id, channel, last_synced_at, last_status')
  const { data: emailed } = await db
    .from('bookings')
    .select('id, cabin_id, channel_cabin_id, source, check_in, check_out, guest_first_name, guest_last_name, channel_code, channel_seen_at, created_at')
    .in('source', ['airbnb', 'booking'])
    .eq('status', 'confirmed')
    .gt('check_out', today)
    .limit(50)
  for (const b of emailed ?? []) {
    const feed = (feedRows ?? []).find((f) => f.cabin_id === (b.channel_cabin_id ?? b.cabin_id) && f.channel === b.source)
    if (!feed?.last_synced_at || feed.last_status !== 'ok') continue
    const synced = Date.parse(feed.last_synced_at)
    const seenAt = b.channel_seen_at ? Date.parse(b.channel_seen_at) : 0
    const created = Date.parse(b.created_at)
    if (synced - created < 6 * 3600_000) continue // todavía puede no haber llegado al calendario
    if (seenAt && synced - seenAt < 3 * 3600_000) continue
    const ch = b.source === 'airbnb' ? 'Airbnb' : 'Booking.com'
    notices.push({
      key: `gone:${b.id}`,
      type: 'email',
      tone: 'warn',
      date: b.check_in,
      title: `¿Se canceló en ${ch}? ${b.guest_first_name} ${b.guest_last_name !== '-' ? b.guest_last_name : ''}`.trim(),
      body: `La reserva ${b.channel_code ?? ''} (${formatDate(b.check_in)} → ${formatDate(b.check_out)}) ya no aparece en el calendario de ${ch}. Revísala allá y, si se canceló, cancélala en el panel para liberar las fechas.`,
      href: `/admin/calendario?mes=${b.check_in.slice(0, 7)}&reserva=${b.id}`,
      pushKey: `gone:${b.id}`,
    })
  }

  const rank = { urgent: 0, warn: 1, info: 2 }
  return notices.sort((a, b) => a.date.localeCompare(b.date) || rank[a.tone] - rank[b.tone] || (a.type === 'tv' ? -1 : 1))
}

/**
 * Cron: manda al celular los avisos que aún no se enviaron, desde la hora configurada (Chile).
 * Cada aviso se manda una sola vez (tabla notice_log). Sin la tabla no manda nada.
 */
export async function sendDueNotices() {
  const settings = await getSettings()
  const hour = Math.floor(chileNowMinutes() / 60)
  const inHours = hour >= (settings.notice_hour ?? 9) && hour < 23
  // Las reservas cruzadas se avisan a cualquier hora; lo demás, desde la hora configurada
  const notices = (await buildNotices()).filter((n) => n.pushKey && (inHours || n.type === 'clash'))
  if (!notices.length) return 0
  const db = supabaseAdmin()
  const { data, error } = await db
    .from('notice_log')
    .upsert(notices.map((n) => ({ key: n.pushKey! })), { onConflict: 'key', ignoreDuplicates: true })
    .select('key')
  if (error) {
    if (!/notice_log|does not exist|schema cache/i.test(error.message)) await logError({ category: 'notificacion', message: 'No se pudieron registrar los avisos de llegadas', error, key: 'notices-log' })
    return 'sin tabla'
  }
  const fresh = new Set((data ?? []).map((r) => r.key as string))
  const toSend = notices.filter((n) => fresh.has(n.pushKey!))
  if (!toSend.length) return 0
  if (toSend.length > 3) {
    const tv = toSend.filter((n) => n.type === 'tv')
    const closed = toSend.filter((n) => n.type === 'closed')
    const arr = toSend.filter((n) => n.type === 'arrival')
    await notifyAdmins({
      title: `${toSend.length} avisos para los próximos días`,
      body: [...closed.map((n) => n.title), ...tv.map((n) => n.title), ...arr.map((n) => n.title)].slice(0, 5).join(' · '),
      url: '/admin?avisos=1',
      tag: 'avisos',
    })
  } else {
    for (const n of toSend) await notifyAdmins({ title: n.title, body: n.body, url: n.href, tag: n.key })
  }
  return toSend.length
}
