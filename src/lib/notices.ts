import 'server-only'
import { cache } from 'react'
import { loadOccupancy } from '@/app/admin/_lib/queries'
import { CHANNEL_NAME, KIND_LABEL, type CalItem } from '@/app/admin/_components/model'
import { chileNowMinutes } from '@/app/admin/_components/cleaning'
import { addDays, diffDays, formatDate, todayInChile } from './dates'
import { formatCLP } from './money'
import { getSettings } from './settings'
import { supabaseAdmin } from './supabase/admin'
import { tvStatus, type TvRecharge } from './tv'
import { notifyAdmins } from './push'
import { logError } from './errors'

/**
 * Avisos del panel: llegadas que se acercan (web, manuales, por fuera, Airbnb, Booking)
 * y la recarga de DIRECTV cuando se acaba antes o durante una estadía.
 * Se ven en la campana del panel y los importantes llegan al celular (una sola vez cada uno).
 */
export type Notice = {
  key: string
  type: 'arrival' | 'block' | 'tv'
  tone: 'urgent' | 'warn' | 'info'
  /** Fecha del evento (para ordenar y agrupar). */
  date: string
  title: string
  body: string
  href: string
  /** Clave con la que se manda al celular; null = solo dentro del panel. */
  pushKey: string | null
}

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

/** Avisos de hoy (una sola consulta por render, aunque los pidan el layout y la página). */
export const getNotices = cache(() => buildNotices())

export async function buildNotices(): Promise<Notice[]> {
  const today = todayInChile()
  const settings = await getSettings()
  const days = Math.max(0, Math.min(7, settings.notice_days ?? 2))
  const horizon = addDays(today, Math.max(days, 1))
  const [{ items, bookings }, tv, cabinsRes] = await Promise.all([
    loadOccupancy(addDays(today, -30), addDays(horizon, 1)),
    loadTvRecharges(),
    supabaseAdmin().from('cabins').select('id, name').eq('active', true).order('sort_order'),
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
  if (hour < (settings.notice_hour ?? 9) || hour >= 23) return 'fuera de horario'
  const notices = (await buildNotices()).filter((n) => n.pushKey)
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
    const arr = toSend.filter((n) => n.type === 'arrival')
    await notifyAdmins({
      title: `${toSend.length} avisos para los próximos días`,
      body: [...tv.map((n) => n.title), ...arr.map((n) => n.title)].slice(0, 5).join(' · '),
      url: '/admin?avisos=1',
      tag: 'avisos',
    })
  } else {
    for (const n of toSend) await notifyAdmins({ title: n.title, body: n.body, url: n.href, tag: n.key })
  }
  return toSend.length
}
