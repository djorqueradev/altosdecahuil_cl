import 'server-only'
import { channelCalendarUrl } from '@/lib/channel-links'
import { diffDays } from '@/lib/dates'
import { supabaseAdmin } from '@/lib/supabase/admin'
import type { Booking } from '@/lib/types'
import { CHANNEL_NAME, type AdminBooking, type BlockCategory, type BlockGuest, type CalItem } from '../_components/model'

type BookingRow = Booking & { cabins: { name: string } | null }

type ExternalRow = { id: string; cabin_id: string; channel: 'booking' | 'airbnb' | 'hospitable'; summary: string | null; start_date: string; end_date: string; orig_start: string; orig_end: string; is_reservation?: boolean | null }

/**
 * ¿El evento importado es una reserva o solo un cierre de fechas?
 * Airbnb lo dice ("Reserved" vs "Not available"). Booking siempre manda "CLOSED - Not available",
 * así que tomamos como cierre lo que dura más de 30 noches.
 */
export function isChannelReservation(e: Pick<ExternalRow, 'channel' | 'summary' | 'orig_start' | 'orig_end'>) {
  if (e.channel === 'hospitable') return true // Hospitable solo exporta reservas
  if (e.channel === 'airbnb') return /reserv/i.test(e.summary ?? '')
  return diffDays(e.orig_start, e.orig_end) <= 30
}

export function toAdminBooking(b: BookingRow): AdminBooking {
  const { cabins, ...rest } = b
  return { ...rest, cabin_name: cabins?.name ?? '' }
}

export function blockItem(k: BlockRow): CalItem {
  const reserva = k.category === 'reserva'
  return {
    key: `k-${k.id}`,
    kind: reserva ? 'offline' : 'block',
    cabinId: k.cabin_id,
    start: k.start_date,
    end: k.end_date,
    label: reserva ? k.guest?.name || k.reason || 'Reserva por fuera' : k.reason,
    blockId: k.id,
    reason: k.reason,
    category: k.category,
    guest: reserva ? k.guest : undefined,
  }
}

/** Todo lo que ocupa noches entre [from, to): reservas vigentes, bloqueos y eventos de Booking/Airbnb. */
export async function loadOccupancy(from: string, to: string) {
  const db = supabaseAdmin()
  const nowIso = new Date().toISOString()
  const [bookings, blocks, external, channelGuests, feeds] = await Promise.all([
    db.from('bookings').select('*, cabins!bookings_cabin_id_fkey(name)').in('status', ['confirmed', 'pending']).lt('check_in', to).gt('check_out', from).order('check_in'),
    loadBlocks(from, to),
    db.from('external_busy').select('id, cabin_id, channel, summary, start_date, end_date, orig_start, orig_end, is_reservation').lt('start_date', to).gt('end_date', from),
    loadChannelGuests(from, to),
    db.from('channel_feeds').select('cabin_id, channel, ical_url'),
  ])
  const live = ((bookings.data ?? []) as BookingRow[]).filter((b) => b.status === 'confirmed' || (b.expires_at && b.expires_at > nowIso))
  const adminBookings = live.map(toAdminBooking)

  const items: CalItem[] = [
    ...adminBookings.map<CalItem>((b) => ({
      key: `b-${b.id}`,
      kind: b.status === 'pending' ? 'pending' : b.source,
      cabinId: b.cabin_id,
      start: b.check_in,
      end: b.check_out,
      label: `${b.guest_first_name} ${b.guest_last_name !== '-' ? b.guest_last_name : ''}`.trim(),
      bookingId: b.id,
    })),
    ...blocks.map(blockItem),
    ...((external.data ?? []) as ExternalRow[]).map<CalItem>((e) => {
      if (e.channel === 'hospitable') {
        const h = parseHospitableSummary(e.summary)
        return {
          key: `e-${e.id}-${e.start_date}`,
          kind: h.source,
          guest: channelGuests.get(e.id),
          cabinId: e.cabin_id,
          start: e.start_date,
          end: e.end_date,
          label: channelGuests.get(e.id)?.name || h.name || CHANNEL_NAME[h.source],
          channel: 'hospitable',
          eventId: e.id,
          code: h.code,
        }
      }
      // La sincronización ya marca los "ecos" (una reserva de Airbnb que vuelve como cierre en Booking y viceversa).
      const reservation = typeof e.is_reservation === 'boolean' ? e.is_reservation : isChannelReservation(e)
      return {
        key: `e-${e.id}-${e.start_date}`,
        kind: reservation ? e.channel : 'closed',
        cabinId: e.cabin_id,
        start: e.start_date,
        end: e.end_date,
        guest: reservation ? channelGuests.get(e.id) : undefined,
        label: reservation ? channelGuests.get(e.id)?.name || CHANNEL_NAME[e.channel] : `Cerrado en ${CHANNEL_NAME[e.channel]}`,
        channel: e.channel,
        eventId: e.id,
        channelUrl: channelCalendarUrl(e.channel, feeds.data?.find((f) => f.cabin_id === e.cabin_id && f.channel === e.channel)?.ical_url),
        code: reservation && e.channel === 'airbnb' ? e.summary?.match(/\((HM[A-Z0-9]+)\)$/)?.[1] : undefined,
      }
    }),
  ]
  return { items, bookings: adminBookings }
}

/** Datos del huésped puestos en el panel a eventos de Airbnb/Booking, por id del evento (vacío si falta el SQL). */
async function loadChannelGuests(from: string, to: string): Promise<Map<string, BlockGuest>> {
  const db = supabaseAdmin()
  const out = new Map<string, BlockGuest>()
  const { data, error } = await db.from('channel_guests').select('*').lt('start_date', to).gt('end_date', from)
  if (error || !data?.length) return out
  const { data: events } = await db.from('external_events').select('id, cabin_id, channel, uid').in('uid', data.map((g) => g.uid))
  for (const e of events ?? []) {
    const g = data.find((x) => x.uid === e.uid && x.cabin_id === e.cabin_id && x.channel === e.channel)
    if (!g) continue
    out.set(e.id, {
      name: g.guest_name,
      phone: g.guest_phone ?? '',
      email: g.guest_email ?? '',
      guests: g.guests ?? null,
      channel: '',
      arrivalTime: g.arrival_time ?? '',
      total: g.total ?? 0,
      paid: g.amount_paid ?? 0,
      notes: g.notes ?? '',
    })
  }
  return out
}

export type BlockRow = { id: string; cabin_id: string; start_date: string; end_date: string; reason: string; category: BlockCategory; guest?: BlockGuest; created_at?: string }

const BLOCK_FULL = 'id, cabin_id, start_date, end_date, reason, category, guest_name, guest_phone, guest_email, guests, contact_channel, arrival_time, total, amount_paid, notes, created_at'

/** Bloqueos entre [from, to). Si aún no se aplicó el SQL de avisos, se leen sin los datos del cliente. */
export async function loadBlocks(from: string, to: string): Promise<BlockRow[]> {
  const db = supabaseAdmin()
  const full = await db.from('blocks').select(BLOCK_FULL).lt('start_date', to).gt('end_date', from)
  if (!full.error) {
    return (full.data ?? []).map((k) => ({
      id: k.id,
      cabin_id: k.cabin_id,
      start_date: k.start_date,
      end_date: k.end_date,
      reason: k.reason,
      category: (k.category ?? 'otro') as BlockCategory,
      created_at: k.created_at,
      guest: {
        name: k.guest_name ?? '',
        phone: k.guest_phone ?? '',
        email: k.guest_email ?? '',
        guests: k.guests ?? null,
        channel: k.contact_channel ?? '',
        arrivalTime: k.arrival_time ?? '',
        total: k.total ?? 0,
        paid: k.amount_paid ?? 0,
        notes: k.notes ?? '',
      },
    }))
  }
  const { data } = await db.from('blocks').select('id, cabin_id, start_date, end_date, reason').lt('start_date', to).gt('end_date', from)
  return (data ?? []).map((k) => ({ ...k, category: (/reserva/i.test(k.reason) ? 'reserva' : 'otro') as BlockCategory }))
}

/** "Nombre Apellido (HMABC12345)" → nombre, código y plataforma de origen. */
export function parseHospitableSummary(summary: string | null) {
  const s = (summary ?? '').trim()
  const m = s.match(/^(.*?)\s*\(([^)]+)\)\s*$/)
  const name = (m ? m[1] : s).trim()
  const code = m ? m[2].trim() : ''
  const source: 'airbnb' | 'booking' = /^HM[A-Z0-9]+$/i.test(code) ? 'airbnb' : 'booking'
  return { name, code, source }
}

/** Noches ocupadas por cabaña y por tipo, dentro de [from, to). */
export function nightsBreakdown(items: CalItem[], from: string, to: string) {
  const byKind: Record<string, number> = {}
  let sold = 0
  let blocked = 0
  for (const it of items) {
    if (it.kind === 'pending') continue
    const s = it.start > from ? it.start : from
    const e = it.end < to ? it.end : to
    const n = Math.max(0, Math.round((Date.parse(e) - Date.parse(s)) / 86_400_000))
    if (!n) continue
    byKind[it.kind] = (byKind[it.kind] ?? 0) + n
    if (it.kind === 'block' || it.kind === 'closed') blocked += n
    else sold += n
  }
  return { byKind, sold, blocked }
}

/** Última vez que se leyó algún calendario de Booking/Airbnb (para el botón de sincronizar). */
export async function lastChannelSync(): Promise<string | null> {
  const { data } = await supabaseAdmin().from('channel_feeds').select('last_synced_at').order('last_synced_at', { ascending: false, nullsFirst: false }).limit(1)
  return (data?.[0]?.last_synced_at as string | null) ?? null
}

/** Marcas de "limpia" de los últimos 90 días (vacío si aún no existe la tabla). */
export async function loadCleanings(): Promise<{ cabin_id: string; cleaned_at: string }[]> {
  const since = new Date(Date.now() - 90 * 86_400_000).toISOString()
  const { data, error } = await supabaseAdmin().from('cabin_cleanings').select('cabin_id, cleaned_at').gte('cleaned_at', since)
  return error ? [] : data ?? []
}

/** Errores sin revisar (null si aún no existe la tabla error_log). */
export async function openErrorCount(): Promise<number | null> {
  const { count, error } = await supabaseAdmin().from('error_log').select('id', { count: 'exact', head: true }).is('resolved_at', null)
  return error ? null : (count ?? 0)
}

/** Lista para Panel → Errores. */
export async function loadErrors(all: boolean): Promise<{ rows: import('@/lib/errors').ErrorRow[]; missing: boolean }> {
  let q = supabaseAdmin().from('error_log').select('*').order('last_seen_at', { ascending: false }).limit(200)
  if (!all) q = q.is('resolved_at', null)
  const { data, error } = await q
  if (error) return { rows: [], missing: true }
  return { rows: (data ?? []) as import('@/lib/errors').ErrorRow[], missing: false }
}
