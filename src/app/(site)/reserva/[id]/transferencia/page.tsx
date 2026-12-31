import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { IconCheck } from '@/components/icons'
import { nightsText } from '@/lib/cancellation'
import { formatDateShort } from '@/lib/dates'
import { GUEST_TBD } from '@/lib/guests'
import { formatCLP } from '@/lib/money'
import { payViaOf, transferReady, transferRows } from '@/lib/pay-via'
import { linkPayable, listPayments, payChoices, paymentOptions } from '@/lib/payments'
import { missingReceiptOf } from '@/lib/receipts'
import { getSettings, whatsappHref } from '@/lib/settings'
import { supabaseAdmin } from '@/lib/supabase/admin'
import type { Booking } from '@/lib/types'
import { ReceiptForm } from './receipt-form'
import { TransferData } from './transfer-data'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Pagar por transferencia', robots: { index: false } }

export default async function TransferPage(props: PageProps<'/reserva/[id]/transferencia'>) {
  const { id } = await props.params
  const sp = await props.searchParams
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound()
  const { data } = await supabaseAdmin().from('bookings').select('*, cabins!bookings_cabin_id_fkey(name, slug)').eq('id', id).maybeSingle()
  const b = data as (Booking & { cabins: { name: string; slug: string } }) | null
  if (!b) notFound()

  const [s, payments] = await Promise.all([getSettings(), listPayments(b.id)])
  const ready = transferReady(s)
  const live = linkPayable(b) && !(b.status === 'pending' && !!b.expires_at && new Date(b.expires_at) <= new Date())
  const { due } = paymentOptions(b)
  const review = live ? payments.find((p) => p.status === 'review') : undefined
  const attach = missingReceiptOf(b, payments)
  const paidFull = b.status === 'confirmed' && due <= 0
  // Cambiaron el medio de pago en el panel, o faltan sus datos: eso se resuelve en la página de pago.
  if (live && !review && !paidFull && (payViaOf(b, ready) !== 'transferencia' || b.guest_first_name === GUEST_TBD)) redirect(`/reserva/${b.id}/pagar`)

  const state = review ? 'review' : attach ? 'attach' : paidFull ? 'paid' : !live ? 'closed' : ready ? 'pay' : 'soon'
  // El último comprobante que rechazaron, si todavía no manda otro.
  const last = payments.filter((p) => p.receipt_path).at(-1)
  const rejected = state === 'pay' && last?.status === 'failed' ? last : null
  const deadline =
    b.status === 'pending' && b.expires_at && state === 'pay'
      ? new Date(b.expires_at).toLocaleString('es-CL', { timeZone: 'America/Santiago', weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      : null
  const wa = whatsappHref(s, state === 'soon' ? `Hola, necesito los datos para transferir el pago de mi reserva ${b.code}` : `Hola, tengo una consulta sobre el pago de mi reserva ${b.code}`)

  const text = {
    review: { eyebrow: 'Comprobante recibido', title: `Gracias, ${b.guest_first_name}`, sub: b.status === 'pending' ? 'Estamos revisando tu transferencia. Tus fechas siguen apartadas y te llega la confirmación por correo apenas quede acreditada.' : 'Estamos revisando tu transferencia. Tu reserva sigue confirmada y te avisamos por correo apenas quede acreditada.' },
    attach: { eyebrow: 'Reserva pagada', title: 'Adjunta tu comprobante', sub: 'Tu reserva ya está pagada. Para dejar todo en orden, sube aquí el comprobante de tu transferencia.' },
    paid: { eyebrow: 'Reserva pagada', title: '¡Tu reserva está pagada!', sub: 'No queda nada por pagar. Te esperamos.' },
    closed: { eyebrow: 'Pagar mi reserva', title: 'Este link ya no está activo', sub: b.status === 'cancelled' ? 'Esta reserva fue cancelada.' : 'El plazo para pagar terminó y las fechas se liberaron. Escríbenos y vemos si siguen disponibles.' },
    pay: {
      eyebrow: b.amount_paid > 0 ? 'Saldo de tu reserva' : 'Pagar mi reserva',
      title: b.status === 'pending' ? `¡Ya casi, ${b.guest_first_name}!` : `Hola, ${b.guest_first_name}`,
      sub: `Transfiere a esta cuenta y sube aquí mismo el comprobante. ${b.status === 'pending' ? 'Apenas lo validemos, tu reserva queda confirmada.' : 'Apenas lo validemos, te avisamos por correo.'}`,
    },
    soon: { eyebrow: 'Pagar mi reserva', title: `Hola, ${b.guest_first_name}`, sub: 'Escríbenos por WhatsApp y te mandamos los datos para transferir.' },
  }[state]

  return (
    <main className="relative min-h-[100dvh] overflow-hidden px-5 py-16 md:py-24">
      <Image src="/fotos/dusk_sea.jpg" alt="" aria-hidden fill sizes="100vw" className="object-cover" />
      <div aria-hidden="true" className="absolute inset-0 bg-ink/80" />

      <div className="fx-up relative mx-auto flex w-full max-w-[600px] flex-col gap-6">
        <div>
          <p className="text-[12px] font-semibold uppercase tracking-[3px] text-amber">{text.eyebrow}</p>
          <h1 className="mt-3 font-display text-[clamp(38px,4.4vw,56px)] font-medium leading-none">{text.title}</h1>
          <p className="mt-3 text-[16px] leading-relaxed text-sub">{text.sub}</p>
        </div>

        <div className="grid grid-cols-2 gap-4 rounded-[18px] border border-cream/12 bg-surface/90 p-5 backdrop-blur-md md:p-6">
          <div><p className="text-[11px] uppercase tracking-[2px] text-muted">Código</p><p className="mt-1 text-[17px] font-bold text-amber">{b.code}</p></div>
          <div><p className="text-[11px] uppercase tracking-[2px] text-muted">Cabaña</p><p className="mt-1 text-[17px] font-semibold">{b.cabins.name}</p></div>
          <div><p className="text-[11px] uppercase tracking-[2px] text-muted">Fechas</p><p className="mt-1 text-[17px] font-semibold">{formatDateShort(b.check_in)} → {formatDateShort(b.check_out)}</p><p className="text-[13px] text-muted">{nightsText(b.nights)}</p></div>
          <div>
            <p className="text-[11px] uppercase tracking-[2px] text-muted">Total</p>
            <p className="mt-1 text-[17px] font-semibold">{formatCLP(b.total)}</p>
            {b.amount_paid > 0 && <p className="text-[13px] text-[#A7E3BC]">Pagado {formatCLP(b.amount_paid)}</p>}
            {b.status === 'confirmed' && b.amount_paid > 0 && due > 0 && <p className="text-[13px] text-amber-light">Saldo {formatCLP(due)}</p>}
          </div>
        </div>

        {rejected && (
          <p role="alert" className="rounded-xl border border-[#e07a6a]/50 bg-[#e07a6a]/10 px-4 py-3 text-sm text-[#f3b9ae]">
            No pudimos validar tu comprobante anterior{rejected.note && rejected.note !== 'Comprobante rechazado' ? `: ${rejected.note}` : ''}. Revísalo y sube otro.
          </p>
        )}

        {state === 'pay' && (
          <>
            <TransferData rows={transferRows(s)} />
            <ReceiptForm bookingId={b.id} choices={payChoices(b, true)} initialKind={typeof sp.opcion === 'string' ? sp.opcion : undefined} deadline={deadline} />
          </>
        )}
        {state === 'attach' && <ReceiptForm bookingId={b.id} choices={[]} />}

        {(review || state === 'paid') && (
          <div className="flex items-center gap-3 rounded-[18px] border border-cream/12 bg-surface/90 p-5 text-[15px] text-sub">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber text-amber-ink"><IconCheck size={20} strokeWidth={2.6} /></span>
            {review ? `Recibimos tu comprobante por ${formatCLP(review.amount)}.` : `Pagaste ${formatCLP(b.amount_paid)}.${last?.status === 'paid' ? ' Tenemos tu comprobante.' : ''}`}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-4 text-sm">
          {b.status === 'confirmed' && <Link href={`/reserva/${b.id}`} className="fx-link text-amber">Ver mi reserva</Link>}
          <a href={wa} target="_blank" rel="noreferrer" className="fx-link text-sub">{state === 'soon' ? 'Pedir los datos por WhatsApp' : '¿Dudas? Escríbenos por WhatsApp'}</a>
        </div>
      </div>
    </main>
  )
}
