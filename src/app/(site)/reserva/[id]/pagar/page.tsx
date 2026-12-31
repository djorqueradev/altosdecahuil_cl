import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { IconCheck } from '@/components/icons'
import { MercadoPagoLogo } from '@/components/mercadopago-logo'
import { nightsText } from '@/lib/cancellation'
import { formatDateShort, todayInChile } from '@/lib/dates'
import { formatCLP } from '@/lib/money'
import { linkPayable, payChoices, paymentOptions, paypalOffer } from '@/lib/payments'
import { payViaOf, transferReady } from '@/lib/pay-via'
import { getSettings, whatsappHref } from '@/lib/settings'
import { supabaseAdmin } from '@/lib/supabase/admin'
import type { Booking } from '@/lib/types'
import { PayChoices } from './pay-choices'
import { completeAndPayAction, payLinkAction } from './actions'
import { GuestDataForm } from './guest-data-form'
import { GUEST_TBD, MAX_PETS_PER_CABIN, bookingParty } from '@/lib/guests'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Pagar mi reserva', robots: { index: false } }

export default async function PayPage(props: PageProps<'/reserva/[id]/pagar'>) {
  const { id } = await props.params
  const sp = await props.searchParams
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound()
  const { data } = await supabaseAdmin().from('bookings').select('*, cabins!bookings_cabin_id_fkey(name, slug, capacity)').eq('id', id).maybeSingle()
  const b = data as (Booking & { cabins: { name: string; slug: string; capacity: number } }) | null
  if (!b) notFound()

  const [s, offer] = await Promise.all([getSettings(), paypalOffer()])
  const wa = whatsappHref(s, `Hola, tengo una consulta sobre el pago de mi reserva ${b.code}`)
  const error = typeof sp.error === 'string' ? sp.error : null
  const opt = paymentOptions(b)
  const holdOver = b.status === 'pending' && !!b.expires_at && new Date(b.expires_at) <= new Date()
  const payable = linkPayable(b) && !holdOver && opt.due > 0
  // El medio lo elige el panel; si no eligió, el huésped decide entre Mercado Pago y PayPal.
  const via = payViaOf(b, transferReady(s))
  const transfer = via === 'transferencia'
  if (transfer && b.status === 'confirmed' && opt.due > 0) redirect(`/reserva/${b.id}/transferencia`)
  const paypal = transfer || via === 'mercadopago' ? null : offer
  const only = transfer ? ('transferencia' as const) : via === 'paypal' && paypal ? ('paypal' as const) : undefined
  const deadline =
    b.status === 'pending' && b.expires_at && !holdOver
      ? new Date(b.expires_at).toLocaleString('es-CL', { timeZone: 'America/Santiago', weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      : null
  const paidFull = b.status === 'confirmed' && opt.due <= 0
  const balance = b.amount_paid > 0 && opt.due > 0
  // Ya está confirmada: paga cuando quiera (el saldo, o todo si aún no abona).
  const booked = b.status === 'confirmed' && opt.due > 0
  // Reserva creada con link desde el panel: el huésped revisa / completa sus datos y acepta las condiciones.
  const needsData = payable && b.status === 'pending' && b.source === 'manual'
  const clean = (v: string | null | undefined) => (v && v !== '-' && v !== GUEST_TBD ? v : '')
  const tbd = b.guest_first_name === GUEST_TBD
  const choiceList = payChoices(b, transfer)
  const how = transfer ? 'por transferencia' : only === 'paypal' ? 'con PayPal' : `con Mercado Pago${paypal ? ' o PayPal' : ''}`

  return (
    <main className="relative min-h-[100dvh] overflow-hidden px-5 py-16 md:py-24">
      <Image src="/fotos/dusk_sea.jpg" alt="" aria-hidden fill sizes="100vw" className="object-cover" />
      <div aria-hidden="true" className="absolute inset-0 bg-ink/80" />

      <div className="fx-up relative mx-auto flex w-full max-w-[600px] flex-col gap-6">
        <div>
          <p className="text-[12px] font-semibold uppercase tracking-[3px] text-amber">{balance ? 'Saldo de tu reserva' : paidFull ? 'Reserva pagada' : 'Pagar mi reserva'}</p>
          <h1 className="mt-3 font-display text-[clamp(38px,4.4vw,56px)] font-medium leading-none">
            {paidFull ? '¡Tu reserva está pagada!' : !payable ? 'Este link ya no está activo' : balance || booked ? `Hola, ${b.guest_first_name}` : tbd ? 'Completa tu reserva' : `¡Ya casi, ${b.guest_first_name}!`}
          </h1>
          <p className="mt-3 text-[16px] leading-relaxed text-sub">
            {paidFull
              ? 'No queda nada por pagar. Te esperamos.'
              : !payable
                ? b.status === 'cancelled'
                  ? 'Esta reserva fue cancelada.'
                  : 'El plazo para pagar terminó y las fechas se liberaron. Escríbenos y vemos si siguen disponibles.'
                : balance || booked
                  ? `Puedes pagar ${balance ? 'el saldo' : 'tu reserva'} ahora ${how}${b.check_in > todayInChile() ? ', o al llegar' : ''}.`
                  : needsData
                    ? `Te apartamos estas fechas. Completa tus datos y ${opt.deposit ? 'elige si dejas un abono o pagas el total' : `paga ${how}`}: la reserva queda confirmada ${transfer ? 'apenas validemos tu comprobante' : 'al instante'}.`
                    : opt.deposit
                      ? 'Elige si dejas un abono para asegurar tus fechas o pagas el total de una vez.'
                      : `Paga ${how} y tu reserva queda confirmada al instante.`}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-4 rounded-[18px] border border-cream/12 bg-surface/90 p-5 backdrop-blur-md md:p-6">
          <div><p className="text-[11px] uppercase tracking-[2px] text-muted">Código</p><p className="mt-1 text-[17px] font-bold text-amber">{b.code}</p></div>
          <div><p className="text-[11px] uppercase tracking-[2px] text-muted">Cabaña</p><p className="mt-1 text-[17px] font-semibold">{b.cabins.name}</p></div>
          <div><p className="text-[11px] uppercase tracking-[2px] text-muted">Fechas</p><p className="mt-1 text-[17px] font-semibold">{formatDateShort(b.check_in)} → {formatDateShort(b.check_out)}</p><p className="text-[13px] text-muted">{nightsText(b.nights)}</p></div>
          <div>
            <p className="text-[11px] uppercase tracking-[2px] text-muted">Total</p>
            <p className="mt-1 text-[17px] font-semibold">{formatCLP(b.total)}</p>
            {b.amount_paid > 0 && <p className="text-[13px] text-[#A7E3BC]">Pagado {formatCLP(b.amount_paid)}</p>}
          </div>
        </div>

        {error && <p role="alert" className="rounded-xl border border-[#e07a6a]/50 bg-[#e07a6a]/10 px-4 py-3 text-sm text-[#f3b9ae]">{error}</p>}

        {needsData && (
          <GuestDataForm
            action={completeAndPayAction.bind(null, b.id)}
            defaults={{
              firstName: clean(b.guest_first_name),
              lastName: clean(b.guest_last_name),
              email: clean(b.guest_email),
              phone: clean(b.guest_phone),
              document: clean(b.guest_document),
              arrivalWindow: clean(b.arrival_window),
              notes: clean(b.notes),
            }}
            initialParty={bookingParty(b)}
            maxPeople={b.cabins.capacity || 4}
            maxPets={MAX_PETS_PER_CABIN}
            choices={choiceList}
            deadline={deadline}
            paypal={paypal}
            only={only}
          />
        )}

        {payable && !needsData && (
          <form action={payLinkAction.bind(null, b.id)} className="flex flex-col gap-4 rounded-[18px] border border-cream/12 bg-surface/90 p-5 backdrop-blur-md md:p-6">
            <PayChoices total={b.total} choices={choiceList} paypal={paypal} only={only} />
            {deadline && <p className="text-[14px] text-amber-light">Guardamos tus fechas hasta el {deadline}.</p>}
            <div className="flex flex-wrap items-center justify-between gap-x-2 text-[13px] text-muted">
              <span>{only === 'paypal' ? 'Pagas en el sitio seguro de PayPal, en dólares. El recargo no es reembolsable.' : paypal ? 'Pagas en el sitio seguro de Mercado Pago o PayPal.' : 'Pagas en el sitio seguro de Mercado Pago: crédito, débito o saldo.'}</span>
              {!paypal && <MercadoPagoLogo />}
            </div>
          </form>
        )}

        {paidFull && (
          <div className="flex items-center gap-3 rounded-[18px] border border-cream/12 bg-surface/90 p-5 text-[15px] text-sub">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber text-amber-ink"><IconCheck size={20} strokeWidth={2.6} /></span>
            Pagaste {formatCLP(b.amount_paid)}. Te mandamos el comprobante por correo.
          </div>
        )}

        <div className="flex flex-wrap items-center gap-4 text-sm">
          {(paidFull || b.status === 'confirmed') && <Link href={`/reserva/${b.id}`} className="fx-link text-amber">Ver mi reserva</Link>}
          <a href={wa} target="_blank" rel="noreferrer" className="fx-link text-sub">¿Dudas? Escríbenos por WhatsApp</a>
        </div>
      </div>
    </main>
  )
}
