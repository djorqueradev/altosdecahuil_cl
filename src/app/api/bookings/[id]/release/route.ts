import { NextResponse } from 'next/server'
import { processOrder } from '@/lib/confirm'
import { getOrder } from '@/lib/mercadopago'
import { finishPayPalPayment } from '@/lib/payments'
import { supabaseAdmin } from '@/lib/supabase/admin'

// El huésped volvió desde Mercado Pago sin pagar (botón "atrás"): liberamos sus fechas al tiro.
// Antes revisamos que de verdad no haya pagado; si pagó, confirmamos y le avisamos a la página.
export async function POST(_req: Request, ctx: RouteContext<'/api/bookings/[id]/release'>) {
  const { id } = await ctx.params
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'not_found' }, { status: 404 })
  const db = supabaseAdmin()
  const { data: b } = await db.from('bookings').select('id, status, source, mp_order_id, expires_at').eq('id', id).maybeSingle()
  if (!b) return NextResponse.json({ error: 'not_found' }, { status: 404 })
  if (b.status === 'confirmed') return NextResponse.json({ confirmed: true })
  if (b.status !== 'pending' || b.source !== 'direct') return NextResponse.json({ released: true })

  if (b.mp_order_id) {
    const order = await getOrder(b.mp_order_id).catch(() => null)
    if (order) {
      const confirmed = await processOrder(order.id, order).catch(() => null)
      if (confirmed?.status === 'confirmed') return NextResponse.json({ confirmed: true })
      const inFlight =
        order.status === 'processing' ||
        !!order.transactions?.payments?.some((p) => ['processing', 'pending', 'in_process', 'action_required'].includes(p.status))
      if (inFlight) return NextResponse.json({ pending: true })
    }
  }
  // ¿Pagó con PayPal? (si la base aún no tiene las columnas de PayPal, no hay nada que revisar)
  const { data: pp } = await db.from('payments').select('id').eq('booking_id', id).eq('method', 'paypal').eq('status', 'pending').not('paypal_order_id', 'is', null)
  for (const row of pp ?? []) {
    const r = await finishPayPalPayment(row.id).catch(() => null)
    if (r?.status === 'paid') return NextResponse.json({ confirmed: true })
    if (r?.status === 'pending') return NextResponse.json({ pending: true })
  }
  const now = new Date().toISOString()
  await db.from('bookings').update({ expires_at: now }).eq('id', id).eq('status', 'pending')
  // Si era de las dos cabañas a la vez, soltamos también la otra.
  if (b.mp_order_id) await db.from('bookings').update({ expires_at: now }).eq('mp_order_id', b.mp_order_id).eq('status', 'pending')
  return NextResponse.json({ released: true })
}
