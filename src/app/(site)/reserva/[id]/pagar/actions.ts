'use server'

import { redirect } from 'next/navigation'
import { startLinkPayment } from '@/lib/payments'
import { supabaseAdmin } from '@/lib/supabase/admin'
import type { Booking } from '@/lib/types'

/** El huésped eligió cuánto pagar (abono, total o saldo): lo mandamos a Mercado Pago. */
export async function payLinkAction(id: string, fd: FormData) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) redirect('/')
  const kind = String(fd.get('kind') ?? '')
  const { data } = await supabaseAdmin().from('bookings').select('*, cabins(name, slug)').eq('id', id).maybeSingle()
  if (!data) redirect('/')
  const r = await startLinkPayment(data as Booking & { cabins: { name: string; slug: string } }, kind === 'deposit' || kind === 'balance' ? kind : 'full')
  if ('error' in r) redirect(`/reserva/${id}/pagar?error=${encodeURIComponent(r.error)}`)
  redirect(r.url)
}
