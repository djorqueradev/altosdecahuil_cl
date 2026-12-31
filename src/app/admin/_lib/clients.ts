// Clientes: se arman a partir de las reservas (web, manuales y por fuera), agrupando por correo
// (o por teléfono si no hay correo). No hay una tabla aparte: siempre está al día.
import 'server-only'
import { clientId, clientKey as keyOf, isEmail } from '@/lib/client-key'
import { bookingParty, partyLabel } from '@/lib/guests'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { diffDays } from '@/lib/dates'
import type { Booking } from '@/lib/types'
import type { CalItem } from '../_components/model'
import { blockItem, loadBlocks, type BlockRow } from './queries'

/** offline: es una "reserva por fuera" (un bloqueo con datos del cliente), no una fila de bookings. */
export type ClientBooking = Booking & { cabins: { name: string } | null; offline?: CalItem }

export type Client = {
  id: string
  name: string
  email: string
  phone: string
  document: string | null
  bookings: ClientBooking[]
  stays: number
  nights: number
  spent: number
  cancelled: number
  attempts: number
  firstStay: string | null
  lastStay: string | null
  nextStay: ClientBooking | null
  current: ClientBooking | null
  pets: boolean
  usualParty: string | null
  since: string
}

const digits = (s: string) => s.replace(/\D/g, '')

/** Una reserva por fuera, con la misma forma que las demás para sumarla al historial. */
function offlineBooking(k: BlockRow, cabinName: string): ClientBooking {
  const g = k.guest!
  const nights = diffDays(k.start_date, k.end_date)
  return {
    id: k.id,
    code: 'Por fuera',
    cabin_id: k.cabin_id,
    check_in: k.start_date,
    check_out: k.end_date,
    guests: g.guests ?? 1,
    guest_first_name: g.name.trim(),
    guest_last_name: '',
    guest_email: g.email,
    guest_phone: g.phone,
    guest_document: null,
    arrival_window: g.arrivalTime || null,
    notes: null,
    nights,
    price_per_night: Math.round(g.total / nights),
    subtotal: g.total,
    cleaning_fee: 0,
    total: g.total,
    status: 'confirmed',
    source: 'manual',
    expires_at: null,
    mp_order_id: null,
    mp_payment_id: null,
    paid_at: null,
    admin_alert: null,
    amount_paid: g.paid,
    payment_method: null,
    internal_notes: g.notes || null,
    created_at: k.created_at ?? `${k.start_date}T12:00:00Z`,
    cabins: { name: cabinName },
    offline: blockItem(k),
  }
}

/** Un grupo que toma ambas cabañas en las mismas fechas es una sola estadía. */
export const stayKey = (b: Pick<Booking, 'check_in' | 'check_out'>) => `${b.check_in}|${b.check_out}`

export async function loadClients(today: string): Promise<Client[]> {
  const db = supabaseAdmin()
  const [{ data }, blocks, { data: cabins }] = await Promise.all([
    db.from('bookings').select('*, cabins!bookings_cabin_id_fkey(name)').order('created_at', { ascending: true }).limit(5000),
    loadBlocks('2000-01-01', '2100-01-01'),
    db.from('cabins').select('id, name'),
  ])
  const offline = blocks
    .filter((k) => k.category === 'reserva' && k.guest?.name.trim())
    .map((k) => offlineBooking(k, cabins?.find((c) => c.id === k.cabin_id)?.name ?? 'Cabaña'))
  // Mismo grupo en ambas cabañas con el teléfono o correo escrito en una sola: es la misma persona.
  for (const b of offline) {
    if (!keyOf(b).startsWith('n:')) continue
    const twin = offline.find((o) => !keyOf(o).startsWith('n:') && stayKey(o) === stayKey(b) && o.guest_first_name.toLowerCase() === b.guest_first_name.toLowerCase())
    if (twin) Object.assign(b, { guest_email: twin.guest_email, guest_phone: twin.guest_phone })
  }
  const all = [...((data ?? []) as ClientBooking[]), ...offline].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))
  const groups = new Map<string, ClientBooking[]>()
  for (const b of all) {
    const k = keyOf(b)
    const list = groups.get(k)
    if (list) list.push(b)
    else groups.set(k, [b])
  }

  const clients: Client[] = []
  for (const [key, list] of groups) {
    const latest = list[list.length - 1]
    const confirmed = list.filter((b) => b.status === 'confirmed')
    const stays = [...new Map(confirmed.map((b) => [stayKey(b), b])).values()]
    const past = confirmed.filter((b) => b.check_out <= today)
    const future = confirmed.filter((b) => b.check_in > today).sort((a, b) => a.check_in.localeCompare(b.check_in))
    const current = confirmed.find((b) => b.check_in <= today && b.check_out > today) ?? null
    const withParty = [...confirmed].reverse().find((b) => b.adults != null) ?? confirmed[confirmed.length - 1]
    clients.push({
      id: clientId(key),
      name: `${latest.guest_first_name} ${latest.guest_last_name}`.trim(),
      email: isEmail(latest.guest_email ?? '') ? latest.guest_email : '',
      phone: [...list].reverse().find((b) => digits(b.guest_phone ?? '').length >= 8)?.guest_phone ?? '',
      document: [...list].reverse().find((b) => b.guest_document)?.guest_document ?? null,
      bookings: [...list].sort((a, b) => b.check_in.localeCompare(a.check_in)),
      stays: stays.length,
      nights: stays.reduce((n, b) => n + b.nights, 0),
      spent: confirmed.reduce((n, b) => n + b.amount_paid, 0),
      cancelled: list.filter((b) => b.status === 'cancelled' && (b.amount_paid > 0 || b.paid_at)).length,
      attempts: list.filter((b) => b.status === 'expired' || (b.status === 'cancelled' && !b.paid_at && b.amount_paid === 0)).length,
      firstStay: confirmed.map((b) => b.check_in).sort()[0] ?? null,
      lastStay: past.map((b) => b.check_in).sort().pop() ?? null,
      nextStay: future[0] ?? null,
      current,
      pets: confirmed.some((b) => (b.pets ?? 0) > 0),
      usualParty: withParty ? partyLabel(bookingParty(withParty)) : null,
      since: list[0].created_at,
    })
  }
  return clients
}

export async function loadClient(id: string, today: string): Promise<Client | null> {
  return (await loadClients(today)).find((c) => c.id === id) ?? null
}

export function whatsappLink(phone: string, text = ''): string | null {
  let d = digits(phone)
  if (d.length === 9 && d.startsWith('9')) d = `56${d}`
  if (d.length < 10) return null
  return `https://wa.me/${d}${text ? `?text=${encodeURIComponent(text)}` : ''}`
}
