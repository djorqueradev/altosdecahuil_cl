'use server'

import { randomUUID } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { sendOwnerAlert } from '@/lib/email'
import { GUEST_TBD } from '@/lib/guests'
import { formatCLP } from '@/lib/money'
import { payViaOf, RECEIPT_MAX_BYTES, RECEIPT_TYPES, transferReady } from '@/lib/pay-via'
import { linkPayable, listPayments, paymentOptions, receiptInReview, RECEIPTS_BUCKET, submitReceipt } from '@/lib/payments'
import { missingReceiptOf } from '@/lib/receipts'
import { getSettings } from '@/lib/settings'
import { supabaseAdmin } from '@/lib/supabase/admin'
import type { Booking } from '@/lib/types'

type Fail = { error: string }
const RETRY = 'No pudimos recibir tu comprobante. Intenta de nuevo en un momento.'
/** Tope de archivos por reserva, para que el link no sirva de almacenamiento. */
const MAX_FILES = 20

/** La reserva, solo si en este momento puede recibir un comprobante. */
async function receiptTarget(id: string) {
  if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) return { error: 'No encontramos esta reserva.' }
  const { data } = await supabaseAdmin().from('bookings').select('*, cabins!bookings_cabin_id_fkey(name, slug)').eq('id', id).maybeSingle()
  const b = data as (Booking & { cabins: { name: string; slug: string } | null }) | null
  if (!b) return { error: 'No encontramos esta reserva.' }
  if (!linkPayable(b) || (b.status === 'pending' && b.expires_at && new Date(b.expires_at) <= new Date())) return { error: 'El plazo para pagar esta reserva ya terminó. Escríbenos y la reactivamos.' }
  if (b.guest_first_name === GUEST_TBD) return { error: 'Primero completa tus datos.' }
  if (await receiptInReview(b.id)) return { error: 'Ya tenemos un comprobante tuyo en revisión.' }
  const attach = missingReceiptOf(b, await listPayments(b.id))
  if (!attach) {
    if (paymentOptions(b).due <= 0) return { error: 'Esta reserva ya está pagada.' }
    if (payViaOf(b, transferReady(await getSettings())) !== 'transferencia') return { error: 'Esta reserva no se paga por transferencia. Recarga la página.' }
  }
  return { booking: b, attach }
}

/** Paso 1: permiso de un solo uso para subir el archivo directo al bucket privado. */
export async function prepareReceiptAction(id: string, file: { type: string; size: number }): Promise<{ path: string; token: string } | Fail> {
  const t = await receiptTarget(id)
  if ('error' in t) return { error: t.error! }
  const ext = Object.hasOwn(RECEIPT_TYPES, String(file?.type)) ? RECEIPT_TYPES[file.type] : null
  if (!ext) return { error: 'Sube una foto (JPG, PNG) o un PDF.' }
  if (!(file.size > 0) || file.size > RECEIPT_MAX_BYTES) return { error: 'El archivo es muy pesado: el máximo son 10 MB.' }
  const bucket = supabaseAdmin().storage.from(RECEIPTS_BUCKET)
  const { data: files } = await bucket.list(t.booking.id, { limit: MAX_FILES })
  if ((files?.length ?? 0) >= MAX_FILES) return { error: 'Ya subiste muchos archivos. Escríbenos por WhatsApp y lo revisamos.' }
  const { data, error } = await bucket.createSignedUploadUrl(`${t.booking.id}/${randomUUID()}.${ext}`)
  if (error || !data) {
    console.error('comprobante', error)
    return { error: RETRY }
  }
  return { path: data.path, token: data.token }
}

/** Paso 2: el archivo ya está arriba; queda en revisión (o se adjunta al pago que ya estaba acreditado). */
export async function sendReceiptAction(id: string, input: { path: string; name: string; kind: string }): Promise<{ ok: true } | Fail> {
  const t = await receiptTarget(id)
  if ('error' in t) return { error: t.error! }
  const { booking: b, attach } = t
  const path = String(input?.path ?? '')
  const name = String(input?.name ?? '').slice(0, 160)
  const [folder, file, ...rest] = path.split('/')
  if (folder !== b.id || rest.length || !/^[0-9a-f-]{36}\.(jpg|png|webp|pdf)$/.test(file ?? '')) return { error: RETRY }
  const db = supabaseAdmin()
  const { error: missing } = await db.storage.from(RECEIPTS_BUCKET).info(path)
  if (missing) return { error: RETRY }

  if (attach) {
    const { error } = await db.from('payments').update({ receipt_path: path, receipt_name: name, receipt_at: new Date().toISOString() }).eq('id', attach.id)
    if (error) return { error: RETRY }
    await sendOwnerAlert(`${b.guest_first_name} adjuntó su comprobante (${b.code})`, `La reserva ya estaba pagada por transferencia (${formatCLP(b.amount_paid)}). El comprobante quedó en el detalle de la reserva, junto al pago.`, b).catch(() => null)
  } else {
    const { choices } = paymentOptions(b)
    const opt = choices.find((c) => c.kind === input.kind) ?? choices[0]
    if (!opt) return { error: 'Esta reserva ya está pagada.' }
    const r = await submitReceipt(b, { kind: opt.kind, amount: opt.amount, path, name })
    if ('error' in r) return r
  }
  revalidatePath(`/reserva/${b.id}`, 'layout')
  return { ok: true }
}
