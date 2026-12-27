import { NextResponse } from 'next/server'
import { requireAdmin } from '@/lib/admin-auth'
import { RECEIPTS_BUCKET } from '@/lib/payments'
import { supabaseAdmin } from '@/lib/supabase/admin'

/** Abre un comprobante de transferencia (bucket privado) con un enlace que dura un minuto. */
export async function GET(_req: Request, ctx: RouteContext<'/admin/comprobantes/[id]'>) {
  await requireAdmin()
  const { id } = await ctx.params
  const missing = new NextResponse('No encontramos ese comprobante.', { status: 404 })
  if (!/^[0-9a-f-]{36}$/i.test(id)) return missing
  const db = supabaseAdmin()
  const { data: pay } = await db.from('payments').select('receipt_path').eq('id', id).maybeSingle()
  if (!pay?.receipt_path) return missing
  const { data } = await db.storage.from(RECEIPTS_BUCKET).createSignedUrl(pay.receipt_path, 60)
  if (!data) return missing
  const res = NextResponse.redirect(data.signedUrl)
  res.headers.set('Cache-Control', 'no-store')
  return res
}
