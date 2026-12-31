'use server'

import { redirect } from 'next/navigation'
import { z } from 'zod'
import { GUEST_TBD, MAX_PETS_PER_CABIN, MIN_AGE } from '@/lib/guests'
import { startLinkPayment } from '@/lib/payments'
import { supabaseAdmin } from '@/lib/supabase/admin'
import type { Booking } from '@/lib/types'

type B = Booking & { cabins: { name: string; slug: string; capacity: number } }

async function load(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null
  const { data } = await supabaseAdmin().from('bookings').select('*, cabins!bookings_cabin_id_fkey(name, slug, capacity)').eq('id', id).maybeSingle()
  return data as B | null
}

const methodOf = (fd: FormData) => (fd.get('method') === 'paypal' ? 'paypal' : 'mercadopago')

const kindOf = (fd: FormData) => {
  const k = String(fd.get('kind') ?? '')
  return k === 'deposit' || k === 'balance' ? k : 'full'
}

/** El huésped eligió cuánto pagar (abono, total o saldo) y con qué: lo mandamos a Mercado Pago o PayPal. */
export async function payLinkAction(id: string, fd: FormData) {
  const b = await load(id)
  if (!b) redirect('/')
  const r = await startLinkPayment(b!, kindOf(fd), methodOf(fd))
  if ('error' in r) redirect(`/reserva/${id}/pagar?error=${encodeURIComponent(r.error)}`)
  redirect(r.url)
}

const GuestData = z.object({
  firstName: z.string().trim().min(1, 'Escribe tu nombre.').max(80),
  lastName: z.string().trim().min(1, 'Escribe tu apellido.').max(80),
  email: z.string().trim().email('Revisa tu correo: parece que tiene un error.').max(160),
  phone: z.string().trim().refine((v) => v.replace(/\D/g, '').length >= 8, 'Escribe tu teléfono / WhatsApp.'),
  document: z.string().trim().max(40).default(''),
  arrivalWindow: z.string().trim().max(60).default(''),
  notes: z.string().trim().max(800).default(''),
  adults: z.coerce.number().int().min(1, 'Tiene que venir al menos un adulto.').max(20),
  children: z.coerce.number().int().min(0).max(20),
  pets: z.coerce.number().int().min(0).max(MAX_PETS_PER_CABIN),
})

export type GuestFormState = { error?: string }

/** Reserva creada con link: el huésped completa sus datos, acepta las condiciones y paga. */
export async function completeAndPayAction(id: string, _prev: GuestFormState, fd: FormData): Promise<GuestFormState> {
  const b = await load(id)
  if (!b) return { error: 'No encontramos esta reserva.' }
  if (b.status !== 'pending') return { error: 'Esta reserva ya no está esperando el pago. Recarga la página.' }
  if (!fd.get('accept')) return { error: 'Debes aceptar las condiciones de reserva.' }
  if (!fd.get('age')) return { error: `Quien hace el check-in debe tener ${MIN_AGE} años o más.` }
  const p = GuestData.safeParse(Object.fromEntries(fd))
  if (!p.success) return { error: p.error.issues[0]?.message ?? 'Revisa tus datos.' }
  const g = p.data
  const guests = g.adults + g.children
  if (guests > (b.cabins.capacity || 20)) return { error: `La cabaña es para ${b.cabins.capacity} personas como máximo.` }

  const db = supabaseAdmin()
  const { error } = await db
    .from('bookings')
    .update({
      guest_first_name: g.firstName,
      guest_last_name: g.lastName,
      guest_email: g.email,
      guest_phone: g.phone,
      guest_document: g.document || null,
      arrival_window: g.arrivalWindow || null,
      notes: g.notes || null,
      guests,
      send_emails: true,
    })
    .eq('id', id)
    .eq('status', 'pending')
  if (error) return { error: 'No pudimos guardar tus datos. Intenta de nuevo.' }
  // Adultos, niños y mascotas por separado (si la base aún no tiene esas columnas, se ignora).
  await db.from('bookings').update({ adults: g.adults, children: g.children, pets: g.pets }).eq('id', id)

  const fresh = await load(id)
  if (!fresh) return { error: 'No encontramos esta reserva.' }
  if (fresh.guest_first_name === GUEST_TBD) return { error: 'Escribe tu nombre.' }
  const r = await startLinkPayment(fresh, kindOf(fd), methodOf(fd))
  if ('error' in r) return { error: r.error }
  redirect(r.url)
}
