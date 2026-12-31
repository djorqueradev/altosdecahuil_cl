import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { AutoRefresh } from '@/components/auto-refresh'
import { Confetti } from '@/components/confetti'
import { IconChat, IconCheck, IconMail } from '@/components/icons'
import { processOrder } from '@/lib/confirm'
import { formatDateShort } from '@/lib/dates'
import { getOrder, type MPOrder } from '@/lib/mercadopago'
import { finishPayPalPayment, type Payment } from '@/lib/payments'
import { formatCLP } from '@/lib/money'
import { site } from '@/lib/site'
import { payViaOf, transferReady } from '@/lib/pay-via'
import { getSettings, whatsappHref } from '@/lib/settings'
import { supabaseAdmin } from '@/lib/supabase/admin'
import type { Booking } from '@/lib/types'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Tu reserva', robots: { index: false } }

const UUID_RE = /^[0-9a-f-]{36}$/i

async function load(id: string) {
  const { data } = await supabaseAdmin().from('bookings').select('*, cabins!bookings_cabin_id_fkey(name, slug)').eq('id', id).maybeSingle()
  return data as (Booking & { cabins: { name: string; slug: string } }) | null
}

export default async function BookingStatusPage(props: PageProps<'/reserva/[id]'>) {
  const { id } = await props.params
  const sp = await props.searchParams
  if (!UUID_RE.test(id)) notFound()

  let booking = await load(id)
  if (!booking) notFound()

  // Al volver de Mercado Pago consultamos la order: confirmamos sin esperar el webhook.
  const param = (k: string) => (typeof sp[k] === 'string' ? (sp[k] as string) : '')
  const mpStatus = param('status') || param('collection_status')
  let order: MPOrder | null = null
  const fromPayPal = param('pago') === 'paypal'
  const fromLink = param('pago') === 'link' || fromPayPal
  // Pago por link (abono, total o saldo): revisamos el último intento.
  let linkPay: Payment | null = null
  if (fromPayPal) {
    const lastPayPal = async () => {
      const { data: rows } = await supabaseAdmin().from('payments').select('*').eq('booking_id', id).eq('method', 'paypal').order('created_at', { ascending: false }).limit(1)
      return ((rows ?? [])[0] as Payment | undefined) ?? null
    }
    linkPay = await lastPayPal()
    if (linkPay && linkPay.status === 'pending' && linkPay.paypal_order_id) {
      await finishPayPalPayment(linkPay.id).catch((e) => console.error(e))
      booking = (await load(id))!
      linkPay = await lastPayPal()
    }
  } else if (fromLink || booking.source === 'manual') {
    const lastLinkPay = async () => {
      const { data: rows } = await supabaseAdmin().from('payments').select('*').eq('booking_id', id).not('mp_order_id', 'is', null).order('created_at', { ascending: false }).limit(1)
      return ((rows ?? [])[0] as Payment | undefined) ?? null
    }
    linkPay = await lastLinkPay()
    if (linkPay && linkPay.status !== 'paid' && linkPay.mp_order_id) {
      order = await getOrder(linkPay.mp_order_id).catch((e) => (console.error(e), null))
      if (order) {
        await processOrder(order.id, order).catch((e) => console.error(e))
        booking = (await load(id))!
        linkPay = await lastLinkPay()
      }
    }
  }
  if (!linkPay && booking.status !== 'confirmed' && booking.mp_order_id) {
    order = await getOrder(booking.mp_order_id).catch((e) => (console.error(e), null))
    if (order) {
      await processOrder(order.id, order).catch((e) => console.error(e))
      booking = (await load(id))!
    }
  }

  const settings = await getSettings()
  const via = payViaOf(booking, transferReady(settings))
  if (via === 'transferencia' && booking.status === 'pending' && !mpStatus && !fromLink) redirect(`/reserva/${booking.id}/transferencia`)
  const waHref = whatsappHref(settings, `Hola, tengo una consulta sobre mi reserva ${booking.code}`)
  const linkPaid = linkPay?.status === 'paid'
  // Pago en curso: Mercado Pago dijo aprobado/pendiente o la order tiene un pago que aún se procesa.
  const inFlight =
    (fromPayPal && linkPay?.status === 'pending' && !!linkPay.paypal_capture_id) ||
    mpStatus === 'approved' ||
    mpStatus === 'pending' ||
    mpStatus === 'in_process' ||
    order?.status === 'processing' ||
    !!order?.transactions?.payments?.some((p) => ['processing', 'pending', 'in_process', 'action_required'].includes(p.status))
  const linkUnpaid = fromLink && !!linkPay && !linkPaid
  const waiting = (booking.status === 'pending' || linkUnpaid) && mpStatus !== 'rejected' && inFlight
  // Volvió sin pagar el saldo: la reserva sigue confirmada, pero no mostramos "pago confirmado".
  const balanceFailed = booking.status === 'confirmed' && linkUnpaid && !waiting
  const confirmed = booking.status === 'confirmed' && !balanceFailed && !(linkUnpaid && waiting)
  // Reserva apartada desde el panel (link de pago): las fechas siguen guardadas hasta su plazo.
  const linkHold = booking.status === 'pending' && booking.source === 'manual' && !!booking.expires_at && new Date(booking.expires_at) > new Date()
  const holdUntil = linkHold
    ? new Date(booking.expires_at!).toLocaleString('es-CL', { timeZone: 'America/Santiago', weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    : null
  const due = Math.max(0, booking.total - booking.amount_paid)
  const payHref = `/reserva/${booking.id}/pagar`

  // Pago rechazado o abandonado en la web: liberamos las fechas al tiro para que pueda reintentar
  // (la reserva queda pendiente y vencida; la limpieza normal manda los correos de "pago no completado").
  // Las apartadas con link de pago no: esas esperan hasta su plazo.
  if (booking.status === 'pending' && booking.source === 'direct' && !waiting && booking.expires_at && new Date(booking.expires_at) > new Date()) {
    const now = new Date().toISOString()
    await supabaseAdmin().from('bookings').update({ expires_at: now }).eq('id', booking.id).eq('status', 'pending')
    if (booking.mp_order_id) await supabaseAdmin().from('bookings').update({ expires_at: now }).eq('mp_order_id', booking.mp_order_id).eq('status', 'pending')
  }

  // Las dos cabañas pagadas juntas: mostramos el grupo completo.
  const { data: sibData } = booking.mp_order_id
    ? await supabaseAdmin().from('bookings').select('code, total, guests, cabins!bookings_cabin_id_fkey(name)').eq('mp_order_id', booking.mp_order_id).neq('id', booking.id)
    : { data: [] }
  const siblings = (sibData ?? []) as unknown as { code: string; total: number; guests: number; cabins: { name: string } | null }[]
  const group = siblings.length > 0
  const cabinLabel = group ? [booking.cabins.name, ...siblings.map((x) => x.cabins?.name ?? 'Cabaña')].join(' y ') : booking.cabins.name
  const codeLabel = group ? [booking.code, ...siblings.map((x) => x.code)].join(' · ') : booking.code
  const totalAll = booking.total + siblings.reduce((n, x) => n + x.total, 0)
  const guestsAll = booking.guests + siblings.reduce((n, x) => n + x.guests, 0)
  const retryHref = `/cabanas?${new URLSearchParams({ llegada: booking.check_in, salida: booking.check_out, huespedes: String(guestsAll), ...(group ? { cabanas: '2' } : {}) })}`

  return (
    <main className="relative flex min-h-[100dvh] items-center justify-center overflow-hidden px-5 py-20">
      <Image src="/fotos/dusk_sea.jpg" alt="" aria-hidden fill sizes="100vw" className="object-cover" />
      <div aria-hidden="true" className="absolute inset-0 bg-ink/75" />
      {waiting && <AutoRefresh every={3000} times={40} />}
      {confirmed && <Confetti storageKey={linkPaid && linkPay ? `ac_challas_${booking.id}_${linkPay.id}` : `ac_challas_${booking.id}`} />}

      <div className="fx-up relative flex w-full max-w-[640px] flex-col items-center gap-6 rounded-[22px] border border-cream/15 bg-surface/90 p-8 text-center backdrop-blur-md md:p-12">
        {confirmed ? (
          <span aria-hidden="true" className="fx-check flex h-[72px] w-[72px] items-center justify-center rounded-full bg-amber text-amber-ink">
            <IconCheck size={34} strokeWidth={2.6} />
          </span>
        ) : waiting ? (
          <span aria-hidden="true" className="fx-spin h-16 w-16 rounded-full border-4 border-amber/25 border-t-amber" />
        ) : null}

        <div>
          <h1 className="font-display text-[clamp(40px,4.4vw,60px)] font-medium leading-none">
            {confirmed ? (linkPaid && linkPay?.kind === 'balance' ? '¡Pago recibido!' : booking.amount_paid > 0 ? '¡Tu pago fue confirmado!' : '¡Tu reserva está confirmada!') : waiting ? 'Confirmando tu pago…' : 'El pago no se completó'}
          </h1>
          <p className="mt-3.5 text-[17px] leading-relaxed text-sub">
            {confirmed
              ? due > 0
                ? `Tu reserva en ${site.name} está confirmada. ${booking.amount_paid > 0 ? `Pagaste ${formatCLP(booking.amount_paid)}; el saldo de ${formatCLP(due)}` : `El total de ${formatCLP(due)}`} se paga ${via === 'transferencia' ? 'por transferencia' : via === 'efectivo' ? 'en efectivo al llegar' : 'al llegar'}.`
                : `Tu reserva en ${site.name} está lista${linkPaid && linkPay?.kind === 'balance' ? ' y pagada completa' : ''}. Te enviamos el comprobante${booking.guest_email.includes('@') ? ` a ${booking.guest_email}` : ''}.`
              : waiting
                ? 'Esto toma unos segundos, no cierres esta página. Si ya pagaste, la confirmación también te llegará por correo.'
                : balanceFailed
                  ? 'Tu reserva sigue confirmada. Puedes pagar el saldo cuando quieras, o al llegar.'
                  : linkHold
                    ? `Tus fechas siguen apartadas hasta el ${holdUntil}. Puedes intentarlo de nuevo.`
                    : 'Tus fechas quedaron liberadas. Puedes intentarlo de nuevo cuando quieras.'}
          </p>
        </div>

        <div className="grid w-full grid-cols-2 gap-4 rounded-[14px] bg-ink p-5 text-left">
          <div><p className="text-[11px] uppercase tracking-[2px] text-muted">{group ? 'Códigos' : 'Código'}</p><p className="mt-1 text-[17px] font-bold text-amber">{codeLabel}</p></div>
          <div><p className="text-[11px] uppercase tracking-[2px] text-muted">{group ? 'Cabañas' : 'Cabaña'}</p><p className="mt-1 text-[17px] font-semibold">{cabinLabel}</p></div>
          <div><p className="text-[11px] uppercase tracking-[2px] text-muted">Fechas</p><p className="mt-1 text-[17px] font-semibold">{formatDateShort(booking.check_in)} → {formatDateShort(booking.check_out)}</p></div>
          <div>
            <p className="text-[11px] uppercase tracking-[2px] text-muted">{booking.status === 'confirmed' && !group ? 'Pagado' : group && confirmed ? 'Pagado' : 'Total'}</p>
            <p className="mt-1 text-[17px] font-semibold">{formatCLP(booking.status === 'confirmed' && !group ? booking.amount_paid : totalAll)}</p>
            {booking.status === 'confirmed' && !group && due > 0 && <p className="text-[13px] text-amber-light">Saldo {formatCLP(due)}</p>}
          </div>
        </div>

        {confirmed && (
          <ul className="flex w-full flex-col gap-3.5 text-left text-[15px] text-sub">
            <li className="flex items-start gap-3"><IconMail size={20} className="mt-0.5 shrink-0 text-amber" />{group ? 'Revisa tu correo: te enviamos una confirmación por cada cabaña.' : 'Revisa tu correo: ahí tienes el detalle de la reserva.'}</li>
            <li className="flex items-start gap-3"><IconChat size={20} className="mt-0.5 shrink-0 text-amber" />Antes de tu llegada te escribimos por WhatsApp con las indicaciones y el check-in.</li>
          </ul>
        )}

        <div className="flex w-full flex-wrap justify-center gap-3">
          {confirmed ? (
            <>
              <a href={site.mapsHref} target="_blank" rel="noreferrer" className="fx-btn flex min-h-[52px] flex-[1_1_200px] items-center justify-center rounded-full bg-amber font-bold text-amber-ink">Cómo llegar</a>
              <a href={`/api/reserva/${booking.id}/ics`} className="fx-ghost flex min-h-[52px] flex-[1_1_200px] items-center justify-center rounded-full border border-cream/35 font-semibold">Agregar a mi calendario</a>
            </>
          ) : !waiting && (balanceFailed || linkHold) ? (
            <>
              <Link href={payHref} className="fx-btn flex min-h-[52px] flex-[1_1_200px] items-center justify-center rounded-full bg-amber font-bold text-amber-ink">Intentar de nuevo</Link>
              <a href={waHref} target="_blank" rel="noreferrer" className="fx-ghost flex min-h-[52px] flex-[1_1_200px] items-center justify-center rounded-full border border-cream/35 font-semibold">Escríbenos por WhatsApp</a>
            </>
          ) : !waiting ? (
            <>
              <Link href={retryHref} className="fx-btn flex min-h-[52px] flex-[1_1_200px] items-center justify-center rounded-full bg-amber font-bold text-amber-ink">Intentar de nuevo</Link>
              <a href={waHref} target="_blank" rel="noreferrer" className="fx-ghost flex min-h-[52px] flex-[1_1_200px] items-center justify-center rounded-full border border-cream/35 font-semibold">Escríbenos por WhatsApp</a>
            </>
          ) : null}
        </div>
        {confirmed && due > 0 && via !== 'efectivo' && via !== 'otro' && (
          <Link href={payHref} className="fx-link text-sm font-semibold text-amber">{via === 'transferencia' ? 'Ver datos para transferir' : booking.amount_paid > 0 ? 'Pagar el saldo ahora' : 'Pagar ahora'} ({formatCLP(due)})</Link>
        )}
        {(confirmed || balanceFailed) && (
          <Link href={`/reserva/${booking.id}/gestionar`} className="fx-link text-sm text-sub">Cambiar fechas o cancelar</Link>
        )}
        <Link href="/" className="fx-link text-sm text-amber">Volver al inicio</Link>
      </div>
    </main>
  )
}
