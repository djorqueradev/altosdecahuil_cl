// Clientes: se arman a partir de las reservas (web y manuales), agrupando por correo
// (o por teléfono si no hay correo). No hay una tabla aparte: siempre está al día.
import 'server-only'
import { clientId, clientKey as keyOf, isEmail } from '@/lib/client-key'
import { bookingParty, partyLabel } from '@/lib/guests'
import { supabaseAdmin } from '@/lib/supabase/admin'
import type { Booking } from '@/lib/types'

export type ClientBooking = Booking & { cabins: { name: string } | null }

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

export async function loadClients(today: string): Promise<Client[]> {
  const { data } = await supabaseAdmin()
    .from('bookings')
    .select('*, cabins(name)')
    .order('created_at', { ascending: true })
    .limit(5000)
  const groups = new Map<string, ClientBooking[]>()
  for (const b of (data ?? []) as ClientBooking[]) {
    const k = keyOf(b)
    const list = groups.get(k)
    if (list) list.push(b)
    else groups.set(k, [b])
  }

  const clients: Client[] = []
  for (const [key, list] of groups) {
    const latest = list[list.length - 1]
    const confirmed = list.filter((b) => b.status === 'confirmed')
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
      stays: confirmed.length,
      nights: confirmed.reduce((n, b) => n + b.nights, 0),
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
