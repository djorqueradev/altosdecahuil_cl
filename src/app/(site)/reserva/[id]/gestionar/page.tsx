import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { DateField } from '@/components/date-picker'
import { cancelQuote, deadlineText, LONG_STAY, nightsText, noRefundReason } from '@/lib/cancellation'
import { addDays, formatDateFull, formatDateShort, todayInChile } from '@/lib/dates'
import { formatCLP } from '@/lib/money'
import { getSettings, whatsappHref } from '@/lib/settings'
import { mpRefundable, refundVia } from '@/lib/payments'
import { supabaseAdmin } from '@/lib/supabase/admin'
import type { Booking } from '@/lib/types'
import { cancelByGuestAction, requestDateChangeAction } from './actions'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Cambiar o cancelar mi reserva', robots: { index: false } }

const ERRORS: Record<string, string> = {
  'no-encontrada': 'No encontramos esa reserva.',
  'ya-cancelada': 'Esta reserva ya estaba cancelada.',
  'no-activa': 'Esta reserva ya no está activa.',
  fechas: 'Revisa las fechas: la salida tiene que ser después de la llegada.',
  'fechas-pasadas': 'La nueva llegada no puede ser una fecha pasada.',
}

const card = 'rounded-[18px] border border-cream/12 bg-surface/90 p-6 backdrop-blur-md md:p-8'
const field =
  'fx-field flex h-12 w-full items-center rounded-xl border border-cream/20 bg-ink px-4 text-base text-cream'

export default async function ManageBookingPage(props: PageProps<'/reserva/[id]/gestionar'>) {
  const { id } = await props.params
  const sp = await props.searchParams
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound()
  const { data } = await supabaseAdmin().from('bookings').select('*, cabins!bookings_cabin_id_fkey(name, slug)').eq('id', id).maybeSingle()
  const b = data as (Booking & { cabins: { name: string; slug: string } }) | null
  if (!b) notFound()

  const s = await getSettings()
  const q = cancelQuote(b, s.check_in_from)
  const autoRefund = q.ok && q.refund > 0 && (await mpRefundable(b)) >= q.refund
  const via = autoRefund ? await refundVia(b) : ''
  const wa = whatsappHref(s, `Hola, tengo una consulta sobre mi reserva ${b.code}`)
  const ok = typeof sp.ok === 'string' ? sp.ok : null
  const error = typeof sp.error === 'string' ? (ERRORS[sp.error] ?? decodeURIComponent(sp.error)) : null
  const confirming = sp.confirmar === '1'
  const today = todayInChile()
  const long = b.nights >= LONG_STAY

  return (
    <main className="relative min-h-[100dvh] overflow-hidden px-5 py-16 md:py-24">
      <Image src="/fotos/dusk_sea.jpg" alt="" aria-hidden fill sizes="100vw" className="object-cover" />
      <div aria-hidden="true" className="absolute inset-0 bg-ink/80" />

      <div className="relative mx-auto flex w-full max-w-[680px] flex-col gap-6">
        <div>
          <Link href={`/reserva/${b.id}`} className="fx-link text-sm text-amber">← Volver a mi reserva</Link>
          <h1 className="mt-4 font-display text-[clamp(38px,4.4vw,56px)] font-medium leading-none">Cambiar o cancelar</h1>
          <p className="mt-3 text-[16px] text-sub">
            Reserva <strong className="text-amber">{b.code}</strong> · {b.cabins.name} · {formatDateShort(b.check_in)} → {formatDateShort(b.check_out)} ({nightsText(b.nights)})
          </p>
        </div>

        {error && <p role="alert" className="rounded-xl border border-[#e07a6a]/50 bg-[#e07a6a]/10 px-4 py-3 text-sm text-[#f3b9ae]">{error}</p>}

        {ok === 'cancelada' || b.status === 'cancelled' ? (
          <section className={card}>
            <h2 className="font-display text-[32px] font-medium">Tu reserva está cancelada</h2>
            <p className="mt-3 text-[15px] leading-relaxed text-sub">
              Las fechas quedaron libres. Te enviamos un correo a {b.guest_email} con el detalle{b.amount_paid > 0 ? ' y el monto que te devolvemos' : ''}.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link href={`/cabanas/${b.cabins.slug}`} className="fx-btn flex min-h-[52px] flex-[1_1_200px] items-center justify-center rounded-full bg-amber font-bold text-amber-ink">Ver otras fechas</Link>
              <a href={wa} target="_blank" rel="noreferrer" className="fx-ghost flex min-h-[52px] flex-[1_1_200px] items-center justify-center rounded-full border border-cream/35 font-semibold">Escríbenos por WhatsApp</a>
            </div>
          </section>
        ) : b.status !== 'confirmed' || !q.ok ? (
          <section className={card}>
            <p className="text-[15px] leading-relaxed text-sub">{q.ok ? 'Esta reserva no está activa.' : q.reason} Si necesitas algo, escríbenos.</p>
            <a href={wa} target="_blank" rel="noreferrer" className="fx-btn mt-5 inline-flex min-h-[52px] items-center justify-center rounded-full bg-amber px-7 font-bold text-amber-ink">Escríbenos por WhatsApp</a>
          </section>
        ) : (
          <>
            {/* Cambio de fechas */}
            <section className={card} aria-labelledby="cambio">
              <h2 id="cambio" className="font-display text-[32px] font-medium">Cambiar fechas</h2>
              {ok === 'solicitud' ? (
                <p role="status" className="mt-3 rounded-xl border border-amber/40 bg-amber/10 px-4 py-3 text-[15px] text-amber-light">
                  Recibimos tu solicitud. {sp.libre === '1' ? 'Esas fechas están disponibles: ' : 'Esas fechas no aparecen libres, pero igual la revisamos: '}
                  te respondemos pronto por WhatsApp o correo. Tu reserva actual sigue vigente hasta que la confirmemos.
                </p>
              ) : (
                <p className="mt-3 text-[15px] leading-relaxed text-sub">Elige las fechas que te acomodan. Lo revisamos según disponibilidad y te confirmamos el precio antes de hacer el cambio.</p>
              )}
              <form action={requestDateChangeAction.bind(null, b.id)} className="mt-5 flex flex-col gap-4">
                <div className="grid grid-cols-2 gap-3">
                  <div className="flex flex-col gap-1.5 text-sm font-medium text-sub"><span aria-hidden="true">Nueva llegada</span><DateField name="check_in" aria-label="Nueva llegada" min={today} defaultValue={b.check_in >= today ? b.check_in : ''} className={field} /></div>
                  <div className="flex flex-col gap-1.5 text-sm font-medium text-sub"><span aria-hidden="true">Nueva salida</span><DateField name="check_out" aria-label="Nueva salida" min={addDays(today, 1)} defaultValue={b.check_out} className={field} /></div>
                </div>
                <label className="flex flex-col gap-1.5 text-sm font-medium text-sub">
                  Comentario (opcional)
                  <textarea name="message" rows={3} maxLength={800} placeholder="Ej.: nos atrasamos un fin de semana" className="fx-field rounded-xl border border-cream/20 bg-ink px-4 py-3 text-base text-cream" />
                </label>
                <button type="submit" className="fx-btn min-h-[52px] rounded-full bg-amber font-bold text-amber-ink">Enviar solicitud de cambio</button>
              </form>
            </section>

            {/* Cancelación */}
            <section className={card} aria-labelledby="cancelar">
              <h2 id="cancelar" className="font-display text-[32px] font-medium">Cancelar reserva</h2>
              <div className="mt-4 rounded-xl bg-ink p-5 text-[15px] leading-relaxed">
                {q.phase === 'free' ? (
                  <p>
                    <strong className="text-amber">Cancelación gratis.</strong>{' '}
                    {long
                      ? 'Estás dentro de las 48 horas desde que reservaste: te devolvemos todo.'
                      : <>Puedes cancelar sin costo hasta el {deadlineText(q.deadline, formatDateFull)}.</>}
                  </p>
                ) : q.phase === 'late' ? (
                  <p>
                    {long
                      ? 'Para estadías de 28 noches o más, los primeros 30 días no son reembolsables.'
                      : 'Faltan menos de 24 horas para tu llegada, así que se cobra una noche.'}
                  </p>
                ) : (
                  <p>Como tu estadía ya empezó, se cobran las noches usadas más {long ? '30 días adicionales' : 'una noche adicional'}.</p>
                )}
                <dl className="mt-4 grid grid-cols-2 gap-y-2 text-sub">
                  <dt>Pagaste</dt><dd className="text-right text-cream">{formatCLP(b.amount_paid)}</dd>
                  {q.charged > 0 && (<><dt>Se cobra ({nightsText(q.nightsCharged)}{q.phase === 'during' && b.cleaning_fee ? ' + limpieza' : ''})</dt><dd className="text-right text-cream">{formatCLP(Math.min(q.charged, b.amount_paid))}</dd></>)}
                  <dt className="font-bold text-cream">Te devolvemos</dt><dd className="text-right text-[18px] font-bold text-amber">{formatCLP(q.refund)}</dd>
                </dl>
                {q.refund === 0 && b.amount_paid > 0 && (
                  <p role="note" className="mt-4 rounded-lg border border-amber/40 bg-amber/10 px-4 py-3 text-[14px] text-amber-light">
                    Según nuestra <Link href="/condiciones" className="underline">política de cancelación</Link> no corresponde devolución, porque {noRefundReason(b.nights, q.phase).replace('cancelaste', 'estás cancelando')}.
                  </p>
                )}
                {q.refund > 0 && (
                  <p className="mt-3 text-[13px] text-muted">
                    {autoRefund ? via === 'PayPal' ? 'El reembolso se hace solo a tu cuenta PayPal, en dólares y sin el recargo de PayPal (puede tardar unos días en verse).' : `El reembolso se hace solo a tu medio de pago en ${via} (puede tardar hasta 10 días hábiles en verse).` : 'Te contactamos para coordinar la devolución.'}
                  </p>
                )}
              </div>
              {!confirming ? (
                <Link href={`/reserva/${b.id}/gestionar?confirmar=1#cancelar`} className="fx-ghost mt-5 flex min-h-[52px] items-center justify-center rounded-full border border-[#e07a6a]/60 font-semibold text-[#f3b9ae]">
                  Cancelar mi reserva
                </Link>
              ) : (
                <form action={cancelByGuestAction.bind(null, b.id)} className="mt-5 flex flex-col gap-3 rounded-xl border border-[#e07a6a]/50 p-4">
                  <p className="text-[15px]">¿Seguro? Las fechas quedarán libres para otras personas y no se puede deshacer.</p>
                  <div className="flex flex-wrap gap-3">
                    <button type="submit" className="flex min-h-[48px] flex-[1_1_200px] items-center justify-center rounded-full bg-[#c4523f] font-bold text-cream">Sí, cancelar{q.refund > 0 ? ` y devolver ${formatCLP(q.refund)}` : ''}</button>
                    <Link href={`/reserva/${b.id}/gestionar`} className="fx-ghost flex min-h-[48px] flex-[1_1_160px] items-center justify-center rounded-full border border-cream/35 font-semibold">No, volver</Link>
                  </div>
                </form>
              )}
            </section>

            <p className="text-center text-sm text-sub">
              ¿Dudas? <a href={wa} target="_blank" rel="noreferrer" className="fx-link text-amber">Escríbenos por WhatsApp</a> · <Link href="/condiciones" className="fx-link text-amber">Política de cancelación</Link>
            </p>
          </>
        )}
      </div>
    </main>
  )
}
