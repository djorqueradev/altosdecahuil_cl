import 'server-only'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { loadOccupancy } from '@/app/admin/_lib/queries'
import { CHANNEL_NAME, type AdminBooking, type CalItem } from '@/app/admin/_components/model'
import { addDays, diffDays, formatDate, todayInChile } from '@/lib/dates'
import { env } from '@/lib/env'
import { buildICS, type ICalEvent } from '@/lib/ical'
import { formatCLP } from '@/lib/money'
import { getSettings } from '@/lib/settings'
import { supabaseAdmin } from '@/lib/supabase/admin'

/**
 * Calendario de reservas para suscribirse desde el teléfono (Calendario del iPhone, Google Calendar…).
 * Es una dirección secreta: quien la tenga ve las reservas, así que se puede cambiar desde el panel.
 * La clave vive en Supabase (tabla app_secrets, clave "calendar_feed").
 */

const KEY = 'calendar_feed'

async function readToken(): Promise<string | null | undefined> {
  const { data, error } = await supabaseAdmin().from('app_secrets').select('value').eq('key', KEY).maybeSingle()
  if (error) return undefined // la tabla no existe
  return data?.value ?? null
}

const newToken = () => randomBytes(18).toString('base64url')

/** Clave actual (la crea la primera vez). null si falta la tabla app_secrets. */
export async function calendarFeedToken(): Promise<string | null> {
  const t = await readToken()
  if (t === undefined) return null
  if (t) return t
  await supabaseAdmin().from('app_secrets').insert({ key: KEY, value: newToken() }) // si otro la creó antes, falla y leemos esa
  return (await readToken()) ?? null
}

/** Cambia la clave: los teléfonos suscritos con el enlace anterior dejan de recibir reservas. */
export async function rotateCalendarFeedToken(): Promise<string | null> {
  const value = newToken()
  const { error } = await supabaseAdmin().from('app_secrets').upsert({ key: KEY, value }, { onConflict: 'key' })
  return error ? null : value
}

export async function isCalendarFeedToken(candidate: string): Promise<boolean> {
  const t = await readToken()
  if (!t || !candidate) return false
  const a = Buffer.from(t)
  const b = Buffer.from(candidate)
  return a.length === b.length && timingSafeEqual(a, b)
}

/** base: dominio desde donde se abre el panel (el que no redirige), si no, el del sitio. */
export function calendarFeedUrls(token: string, cabinSlug?: string, base = env.siteUrl()) {
  const https = `${base}/api/calendario/${token}.ics${cabinSlug ? `?cabana=${encodeURIComponent(cabinSlug)}` : ''}`
  const webcal = https.replace(/^https?:\/\//, 'webcal://')
  return { https, webcal, google: `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}` }
}

const SOURCE: Record<string, string> = { direct: 'Web (Mercado Pago)', manual: 'Manual', airbnb: 'Airbnb (leída del correo)', booking: 'Booking.com (leída del correo)' }
const nightsText = (a: string, b: string) => {
  const n = diffDays(a, b)
  return `${n} ${n === 1 ? 'noche' : 'noches'}`
}

/** Arma el .ics con las reservas (web, manuales, Airbnb, Booking) y los bloqueos. */
export async function buildCalendarFeed(cabinSlug?: string): Promise<string> {
  const today = todayInChile()
  const from = addDays(today, -120)
  const to = addDays(today, 550)
  const [{ items, bookings }, settings, cabinsRes] = await Promise.all([
    loadOccupancy(from, to),
    getSettings(),
    supabaseAdmin().from('cabins').select('id, slug, name').order('sort_order'),
  ])
  const cabins = cabinsRes.data ?? []
  const only = cabinSlug ? cabins.find((c) => c.slug === cabinSlug) : undefined
  const cabinName = (id: string) => cabins.find((c) => c.id === id)?.name ?? 'Cabaña'
  const byId = new Map<string, AdminBooking>(bookings.map((b) => [b.id, b]))
  const checkIn = settings.check_in_from || '14:00'
  const checkOut = settings.check_out_until || '12:00'
  const site = env.siteUrl()

  const keep = (it: CalItem) => (it.kind === 'direct' || it.kind === 'manual' || it.kind === 'booking' || it.kind === 'airbnb' || it.kind === 'block' || it.kind === 'offline') && (!only || it.cabinId === only.id)

  const events: ICalEvent[] = items.filter(keep).map((it) => {
    const cabin = cabinName(it.cabinId)
    const prefix = only ? '' : `${cabin} · `
    const nights = nightsText(it.start, it.end)
    const stay = [`Llega: ${formatDate(it.start)} desde las ${checkIn}`, `Sale: ${formatDate(it.end)} hasta las ${checkOut}`, `${cabin} · ${nights}`]
    const panel = `${site}/admin/calendario?mes=${it.start.slice(0, 7)}${it.bookingId ? `&reserva=${it.bookingId}` : it.blockId ? `&reserva=${it.blockId}` : ''}`

    if (it.kind === 'offline') {
      const g = it.guest
      const balance = g ? Math.max(0, g.total - g.paid) : 0
      return {
        uid: `cal-${it.key}@altosdecahuil`,
        start: it.start,
        end: it.end,
        summary: `${prefix}${it.label || 'Reserva'} (${nights})${balance ? ` · saldo ${formatCLP(balance)}` : ''}`,
        description: [
          ...stay,
          g?.guests ? `Huéspedes: ${g.guests}` : '',
          g?.phone ? `Teléfono: ${g.phone}` : '',
          g?.arrivalTime ? `Llegada: ${g.arrivalTime}` : '',
          'Origen: reserva por fuera (bloqueo con datos)',
          g?.total ? `Total ${formatCLP(g.total)} · pagado ${formatCLP(g.paid)}${balance ? ` · saldo ${formatCLP(balance)}` : ' · pagada'}` : '',
          g?.notes ? `Notas: ${g.notes}` : '',
          `Panel: ${panel}`,
        ].filter(Boolean).join('\n'),
        url: panel,
      }
    }

    if (it.kind === 'block') {
      return {
        uid: `cal-${it.key}@altosdecahuil`,
        start: it.start,
        end: it.end,
        summary: `${prefix}Bloqueado${it.reason ? `: ${it.reason}` : ''}`,
        description: [...stay, `Bloqueo hecho en el panel${it.reason ? ` (${it.reason})` : ''}.`, `Panel: ${panel}`].join('\n'),
        url: panel,
      }
    }

    const b = it.bookingId ? byId.get(it.bookingId) : undefined
    if (b) {
      const balance = Math.max(0, b.total - b.amount_paid)
      const money = b.total > 0 ? `Total ${formatCLP(b.total)} · pagado ${formatCLP(b.amount_paid)}${balance ? ` · saldo ${formatCLP(balance)}` : ' · pagada'}` : ''
      return {
        uid: `cal-${it.key}@altosdecahuil`,
        start: it.start,
        end: it.end,
        summary: `${prefix}${it.label || 'Reserva'} (${nights})${balance && b.total > 0 ? ` · saldo ${formatCLP(balance)}` : ''}`,
        description: [
          ...stay,
          `Huéspedes: ${b.guests}`,
          b.guest_phone ? `Teléfono: ${b.guest_phone}` : '',
          `Origen: ${SOURCE[b.source] ?? b.source}`,
          money,
          b.code ? `Código: ${b.code}` : '',
          b.notes ? `Notas del huésped: ${b.notes}` : '',
          `Panel: ${panel}`,
        ]
          .filter(Boolean)
          .join('\n'),
        url: panel,
      }
    }

    // Airbnb / Booking (el iCal del canal no trae nombre ni teléfono; pueden agregarse en el panel)
    const channel = it.kind === 'airbnb' ? CHANNEL_NAME.airbnb : CHANNEL_NAME.booking
    const name = it.label && it.label !== channel ? it.label : ''
    const g = it.guest
    const balance = g ? Math.max(0, g.total - g.paid) : 0
    return {
      uid: `cal-${it.key}@altosdecahuil`,
      start: it.start,
      end: it.end,
      summary: `${prefix}${channel}${name ? ` · ${name}` : ''} (${nights})`,
      description: [
        ...stay,
        g?.guests ? `Huéspedes: ${g.guests}` : '',
        g?.phone ? `Teléfono: ${g.phone}` : '',
        g?.arrivalTime ? `Llegada: ${g.arrivalTime}` : '',
        `Reserva de ${channel}${it.code ? ` · código ${it.code}` : ''}.${g ? '' : ` Los datos del huésped están en ${channel}.`}`,
        g?.total ? `Total ${formatCLP(g.total)} · pagado ${formatCLP(g.paid)}${balance ? ` · saldo ${formatCLP(balance)}` : ' · pagada'}` : '',
        g?.notes ? `Notas: ${g.notes}` : '',
        `Panel: ${panel}`,
      ].filter(Boolean).join('\n'),
      url: panel,
    }
  })

  const title = only ? `Altos de Cahuil · ${only.name}` : 'Altos de Cahuil · Reservas'
  return buildICS(title, events, {
    refreshMinutes: 15,
    timezone: 'America/Santiago',
    description: 'Reservas de la web, manuales, Airbnb y Booking. Cada evento cubre las noches de la estadía.',
  })
}
