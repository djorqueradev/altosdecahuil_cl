'use client'

import Link from 'next/link'
import { clientIdOf } from '@/lib/client-key'
import { bookingPartyLabel } from '@/lib/guests'
import { useCallback, useEffect, useState } from 'react'
import { DatePicker } from '@/components/date-picker'
import { IconCalendar, IconChat, IconMail } from '@/components/icons'
import { addDays, formatDate } from '@/lib/dates'
import { formatCLP } from '@/lib/money'
import { cancelBookingAction, changeBookingDatesAction, moveBookingCabinAction, deleteBookingAction, clearAlertAction, confirmHeldAction, extendHoldAction, getBookingAction, getPaymentsAction, getPaySettingsAction, resendConfirmationAction, sendPaymentLinkAction, setDepositAction, setPayViaAction, setPaymentAction, updateBookingAction } from '../actions'
import type { Payment } from '@/lib/payments'
import { payViaOf } from '@/lib/pay-via'
import { missingReceiptOf, RECEIPT_ALERT } from '@/lib/receipts'
import { PayLinkBox } from './pay-link-box'
import { balanceHow, payLinkText, stayMessages, waLink, type GuestMessage } from './guest-messages'
import { MessageButtons } from './message-buttons'
import { ReceiptReview } from './receipt-review'
import { useAdmin } from './admin-provider'
import { Drawer } from './drawer'
import { Segmented } from './new-booking-form'
import { PAYMENT_METHODS, STATUS, paymentState, type AdminBooking } from './model'
import { Badge, cls } from './ui'
import { WaLink } from './wa-link'

const toInt = (v: string) => Math.max(0, Math.round(Number(v.replace(/[^\d]/g, '')) || 0))
const clean = (v: string | null | undefined) => (v && v !== '-' ? v : '')

const validEmailOf = (b: AdminBooking) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean(b.guest_email))

export function BookingDetail({ booking: initial, onClose }: { booking: AdminBooking; onClose: () => void }) {
  const { run, times, cabins } = useAdmin()
  // El panel se abre con los datos del calendario: los refrescamos al abrir y después de cada cambio.
  const [b, setB] = useState(initial)
  const [pays, setPays] = useState({ transferReady: true, paypalReady: false })
  const [notes, setNotes] = useState(b.internal_notes ?? '')
  const [payMode, setPayMode] = useState(false)
  const [amount, setAmount] = useState(String(b.amount_paid || ''))
  const [method, setMethod] = useState(b.payment_method || 'transferencia')
  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState({
    guest_first_name: b.guest_first_name,
    guest_last_name: clean(b.guest_last_name),
    guest_phone: clean(b.guest_phone),
    guest_email: clean(b.guest_email),
    guests: b.guests,
    total: String(b.total),
  })
  const [busy, setBusy] = useState(false)
  const [moving, setMoving] = useState(false)
  const [newIn, setNewIn] = useState(b.check_in)
  const [newOut, setNewOut] = useState(b.check_out)
  const [notifyMove, setNotifyMove] = useState(true)
  const [payments, setPayments] = useState<Payment[] | null>(null)
  const [depEdit, setDepEdit] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [dep, setDep] = useState(String(b.deposit_amount ?? Math.round(b.total / 2)))

  const id = initial.id
  const refresh = useCallback(async () => {
    const [fresh, list] = await Promise.all([getBookingAction(id).catch(() => null), getPaymentsAction(id).catch(() => [])])
    if (fresh) setB(fresh)
    setPayments(list)
  }, [id])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- trae la reserva al día al abrir
    refresh()
    getPaySettingsAction().then(setPays).catch(() => null)
  }, [refresh])

  const st = STATUS[b.status]
  const pay = paymentState(b)
  const balance = Math.max(0, b.total - b.amount_paid)
  const active = b.status === 'confirmed' || b.status === 'pending'
  const held = b.status === 'pending' && b.source === 'manual' && !!b.expires_at
  const holdUntil = held ? new Date(b.expires_at!).toLocaleString('es-CL', { timeZone: 'America/Santiago', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) : ''
  const deposit = b.amount_paid === 0 && b.deposit_amount && b.deposit_amount < b.total ? b.deposit_amount : null
  const linkAmount = b.amount_paid > 0 ? `el saldo de ${formatCLP(balance)}` : deposit ? `un abono de ${formatCLP(deposit)} o el total de ${formatCLP(b.total)}` : `el total de ${formatCLP(b.total)}`
  const via = payViaOf(b, pays.transferReady)
  const review = payments?.find((p) => p.status === 'review')
  const online = via !== 'efectivo' && via !== 'otro'
  const transferMissing = via === 'transferencia' && !pays.transferReady
  const needsReceipt = !!missingReceiptOf(b, payments ?? [])
  const mails = validEmailOf(b) && b.send_emails !== false
  const METHOD = (id: string) => (id === 'mercadopago' ? 'Mercado Pago' : PAYMENT_METHODS.find((m) => m.id === id)?.label ?? id)
  const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Santiago' })
  const shortTime = (iso: string) => new Date(iso).toLocaleString('es-CL', { timeZone: 'America/Santiago', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  const KIND: Record<string, string> = { deposit: 'Abono', full: 'Total', balance: 'Saldo', manual: 'Pago', adjust: 'Corrección' }
  const name = `${b.guest_first_name} ${clean(b.guest_last_name)}`.trim()
  const phone = clean(b.guest_phone)
  const email = clean(b.guest_email)
  const validEmail = validEmailOf(b)
  const wa = phone.replace(/\D/g, '').length >= 8 ? waLink(phone, `Hola ${b.guest_first_name}, te escribimos de Altos de Cahuil por tu reserva ${b.code} (${formatDate(b.check_in)} → ${formatDate(b.check_out)}).`) : null

  const stayUrl = `${typeof window === 'undefined' ? '' : window.location.origin}/reserva/${b.id}`
  const summary = `${b.cabin_name}, ${formatDate(b.check_in)} al ${formatDate(b.check_out)}`
  const messages: GuestMessage[] =
    b.status === 'confirmed'
      ? stayMessages({
          name: b.guest_first_name,
          cabin: b.cabin_name,
          checkIn: b.check_in,
          checkOut: b.check_out,
          times,
          today: todayStr,
          total: b.total,
          paid: b.amount_paid,
          code: b.code,
          bookingUrl: stayUrl,
          balanceHow: review ? null : balanceHow(via, `${stayUrl}/pagar`, pays.transferReady),
        })
      : held && !review && online && !transferMissing
        ? [{ id: 'pago', label: 'Link de pago', suggested: true, text: payLinkText({ guestName: b.guest_first_name, summary, amountText: linkAmount, via, hold: true, url: `${stayUrl}/pagar` }) }]
        : []

  async function act<T extends { ok: boolean }>(fn: () => Promise<T>, closeAfter = false) {
    setBusy(true)
    const r = await run(fn as never)
    setBusy(false)
    if ((r as T).ok) {
      if (closeAfter) onClose()
      else await refresh()
    }
    return r as T
  }

  return (
    <Drawer
      open
      onClose={onClose}
      title={name}
      subtitle={
        <span className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-amber">{b.code}</span>
          <Badge tone={st.tone}>{st.label}</Badge>
          {active && <Badge tone={pay.tone}>{pay.label}</Badge>}
          <span>{b.source === 'manual' ? 'Reserva manual' : b.source === 'airbnb' ? `Airbnb${b.channel_code ? ` · ${b.channel_code}` : ''}` : b.source === 'booking' ? `Booking.com${b.channel_code ? ` · ${b.channel_code}` : ''}` : 'Reserva web'}</span>
        </span>
      }
    >
      <div className="flex flex-col gap-6">
        {b.admin_alert && !(review && b.admin_alert === RECEIPT_ALERT) && (
          <div role="alert" className="flex flex-col gap-2 rounded-xl border border-amber/40 bg-amber/10 p-3.5 text-sm text-amber-light">
            <p>⚠ {b.admin_alert}</p>
            <button type="button" disabled={busy} onClick={() => act(() => clearAlertAction(b.id))} className={`${cls.ghostSm} self-start`}>Marcar resuelta</button>
          </div>
        )}

        {/* Estadía */}
        <section className="grid grid-cols-2 gap-3 rounded-2xl bg-ink p-4 text-sm">
          <div className="col-span-2 flex items-center gap-2 text-[15px] font-semibold">
            <IconCalendar size={18} className="text-amber" /> {b.cabin_name}
          </div>
          <div><p className="text-xs text-muted">Llegada · desde {times.checkIn}</p><p className="mt-0.5 font-semibold">{formatDate(b.check_in)}</p></div>
          <div><p className="text-xs text-muted">Salida · hasta {times.checkOut}</p><p className="mt-0.5 font-semibold">{formatDate(b.check_out)}</p></div>
          <div><p className="text-xs text-muted">Noches</p><p className="mt-0.5 font-semibold">{b.nights} <span className="font-normal text-muted">({formatDate(b.check_in)} a {formatDate(addDays(b.check_out, -1))})</span></p></div>
          <div><p className="text-xs text-muted">Huéspedes</p><p className="mt-0.5 font-semibold">{bookingPartyLabel(b)}</p></div>
          {b.arrival_window && <div className="col-span-2"><p className="text-xs text-muted">Hora de llegada</p><p className="mt-0.5 font-semibold">{b.arrival_window}</p></div>}
        </section>

        {/* Contacto */}
        <section className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-xs font-semibold uppercase tracking-[1.5px] text-muted">Contacto</h3>
            <Link href={`/admin/clientes/${clientIdOf(b)}`} onClick={onClose} className="fx-link text-[13px] font-semibold text-amber">Ver ficha del cliente →</Link>
          </div>
          <div className="flex flex-wrap gap-2">
            {wa && <WaLink href={wa} className={cls.btnSm}><IconChat size={16} /> WhatsApp</WaLink>}
            {phone && <a href={`tel:${phone.replace(/[^\d+]/g, '')}`} className={cls.ghostSm}>Llamar {phone}</a>}
            {email && <a href={`mailto:${email}`} className={cls.ghostSm}><IconMail size={14} /> {email}</a>}
            {!wa && !phone && !email && <p className="text-sm text-muted">Sin datos de contacto.</p>}
          </div>
          <MessageButtons phone={phone} messages={messages} />
          {b.guest_document && <p className="text-xs text-muted">RUT / pasaporte: {b.guest_document}</p>}
          {b.status === 'confirmed' && validEmail && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                if (window.confirm(`¿Enviar el correo de confirmación a ${email}?`)) act(() => resendConfirmationAction(b.id))
              }}
              className={`${cls.ghostSm} self-start`}
            >
              <IconMail size={14} /> {b.source === 'manual' ? 'Enviar confirmación por correo' : 'Reenviar confirmación por correo'}
            </button>
          )}
        </section>

        {/* Pago */}
        <section className="flex flex-col gap-3">
          <h3 className="text-xs font-semibold uppercase tracking-[1.5px] text-muted">Pago</h3>
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl bg-ink p-3"><p className="text-[11px] text-muted">Total</p><p className="mt-1 font-bold tabular-nums">{formatCLP(b.total)}</p></div>
            <div className="rounded-xl bg-ink p-3"><p className="text-[11px] text-muted">Pagado</p><p className="mt-1 font-bold tabular-nums text-[#A7E3BC]">{formatCLP(b.amount_paid)}</p></div>
            <div className="rounded-xl bg-ink p-3"><p className="text-[11px] text-muted">Saldo</p><p className={`mt-1 font-bold tabular-nums ${balance ? 'text-amber-light' : ''}`}>{formatCLP(balance)}</p></div>
          </div>
          {b.status === 'confirmed' && b.check_out > todayStr && ('airbnb_blocked_at' in b || 'booking_blocked_at' in b) && (
            <p className="text-xs text-muted">
              Bloqueo en otros canales: Airbnb {b.airbnb_blocked_at ? `✓ ${shortTime(b.airbnb_blocked_at)}` : '⏳ pendiente'} · Booking {b.booking_blocked_at ? `✓ ${shortTime(b.booking_blocked_at)}` : '⏳ pendiente'}
            </p>
          )}
          {b.payment_method && <p className="text-xs text-muted">Medio: {PAYMENT_METHODS.find((m) => m.id === b.payment_method)?.label ?? b.payment_method}{b.mp_payment_id ? ` · Mercado Pago #${b.mp_payment_id}` : ''}</p>}

          {active && review && <ReceiptReview key={review.id} payment={review} balance={balance} pending={b.status === 'pending'} busy={busy} act={act} />}

          {held && !review && (
            <div className="flex flex-col gap-2 rounded-xl border border-amber/40 bg-amber/10 p-3.5 text-sm text-amber-light">
              <p>Apartada esperando {via === 'transferencia' ? 'la transferencia' : 'el pago del link'} hasta el <strong>{holdUntil}</strong>. Si no paga, las fechas se liberan solas.</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={busy} onClick={() => act(() => extendHoldAction(b.id, 24))} className={cls.ghostSm}>Darle 24 h más</button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    if (window.confirm('¿Confirmar la reserva sin el pago del link? (por ejemplo, si pagó por transferencia). Después registra el pago.')) act(() => confirmHeldAction(b.id))
                  }}
                  className={cls.ghostSm}
                >
                  Confirmar a mano
                </button>
              </div>
            </div>
          )}

          {(b.source === 'airbnb' || b.source === 'booking') && (
            <p className="text-xs text-muted">Leída del correo de {b.source === 'airbnb' ? 'Airbnb' : 'Booking.com'}: el pago lo cobra la plataforma{b.total ? ' y el monto es lo que informó el correo' : ''}.{b.channel_seen_at ? ` Vista en su calendario: ${shortTime(b.channel_seen_at)}.` : ''}</p>
          )}
          {active && balance > 0 && !review && b.source !== 'airbnb' && b.source !== 'booking' && (
            <div className="flex flex-col gap-2">
              <p className="text-[13px] font-medium text-sub">{b.amount_paid > 0 ? '¿Cómo va a pagar el saldo?' : '¿Cómo va a pagar?'}</p>
              <Segmented
                ariaLabel="Cómo va a pagar"
                value={via ?? ''}
                onChange={(v) => { if (v !== via) act(() => setPayViaAction(b.id, v)) }}
                options={PAYMENT_METHODS.filter((m) => m.id !== 'paypal' || pays.paypalReady || via === 'paypal').map((m) => ({ id: m.id as string, label: m.label }))}
              />
              {!via && <p className="text-xs text-muted">Sin elegir: el link ofrece Mercado Pago{pays.paypalReady ? ' o PayPal' : ''}.</p>}
              {!pays.transferReady && (
                <p className="text-xs text-muted">
                  Para cobrar por transferencia, <Link href="/admin/configuracion#transferencias" onClick={onClose} className="text-amber underline underline-offset-2">agrega los datos de tu cuenta</Link>.
                </p>
              )}
            </div>
          )}

          {needsReceipt && (
            <PayLinkBox bookingId={b.id} guestName={b.guest_first_name} phone={phone} summary={summary} amountText="" receiptOnly />
          )}

          {active && balance > 0 && !review && online && !transferMissing && (
            <>
              <PayLinkBox
                bookingId={b.id}
                guestName={b.guest_first_name}
                phone={phone}
                summary={summary}
                amountText={linkAmount}
                via={via}
                hold={b.status === 'pending'}
                busy={busy}
                onEmail={
                  validEmail
                    ? () => {
                        if (window.confirm(`¿Enviar el link de pago a ${email}?`)) act(() => sendPaymentLinkAction(b.id))
                      }
                    : undefined
                }
                emailLabel={validEmail ? `Mandar a ${email}` : undefined}
              />
              {b.amount_paid === 0 && (
                <div className="flex flex-col gap-2 text-sm">
                  {!depEdit ? (
                    <p className="text-sub">
                      El link ofrece: <strong className="text-cream">{deposit ? `abono ${formatCLP(deposit)} o el total` : 'solo el total'}</strong>{' '}
                      <button type="button" onClick={() => setDepEdit(true)} className="ml-1 text-amber underline underline-offset-2">cambiar</button>
                    </p>
                  ) : (
                    <div className="flex flex-wrap items-end gap-2">
                      <label className={`${cls.label} flex-1`}>
                        Abono (CLP)
                        <input value={dep ? formatCLP(toInt(dep)).replace('$', '').trim() : ''} onChange={(e) => setDep(String(toInt(e.target.value)))} inputMode="numeric" className={cls.input} />
                      </label>
                      <button type="button" disabled={busy} onClick={async () => { const r = await act(() => setDepositAction(b.id, toInt(dep))); if (r.ok) setDepEdit(false) }} className={cls.btnSm}>Guardar</button>
                      <button type="button" disabled={busy} onClick={async () => { const r = await act(() => setDepositAction(b.id, null)); if (r.ok) setDepEdit(false) }} className={cls.ghostSm}>Solo total</button>
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {payments && payments.some((p) => p.status === 'paid') && (
            <ul className="flex flex-col divide-y divide-cream/[0.07] rounded-xl bg-ink px-3.5 text-sm">
              {payments
                .filter((p) => p.status === 'paid')
                .map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-3 py-2.5">
                    <span>
                      <span className="font-semibold">{KIND[p.kind] ?? 'Pago'}</span>
                      <span className="text-muted"> · {METHOD(p.method)} · {p.paid_at ? new Date(p.paid_at).toLocaleString('es-CL', { timeZone: 'America/Santiago', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) : ''}</span>
                      {p.method === 'paypal' && p.note && <span className="text-muted"> · {p.note}</span>}
                      {p.receipt_path && <> · <a href={`/admin/comprobantes/${p.id}`} target="_blank" rel="noreferrer" className="text-amber underline underline-offset-2">comprobante</a></>}
                      {p.refunded > 0 && <span className="text-amber-light"> · devuelto {formatCLP(p.refunded)}</span>}
                    </span>
                    <span className={`font-semibold tabular-nums ${p.amount < 0 ? 'text-amber-light' : 'text-[#A7E3BC]'}`}>{formatCLP(p.amount)}</span>
                  </li>
                ))}
            </ul>
          )}
          {active && !payMode && !review && (
            <div className="flex flex-wrap gap-2">
              {balance > 0 && (
                <button type="button" disabled={busy} onClick={() => {
                  const by = via ?? (b.payment_method || 'transferencia')
                  if (!mails || window.confirm(`¿Marcar como pagada (${METHOD(by)})? Le llegará el correo de pago recibido a ${email}.`)) act(() => setPaymentAction(b.id, b.total, by))
                }} className={cls.btnSm}>
                  Marcar pagada ({formatCLP(balance)})
                </button>
              )}
              <button type="button" onClick={() => { setAmount(String(b.amount_paid || '')); setMethod(via ?? (b.payment_method || 'transferencia')); setPayMode(true) }} className={cls.ghostSm}>Registrar abono / corregir</button>
            </div>
          )}
          {payMode && (
            <div className="flex flex-col gap-3 rounded-xl border border-cream/10 p-3.5">
              <label className={cls.label}>
                Monto pagado en total (CLP)
                <input value={amount ? formatCLP(toInt(amount)).replace('$', '').trim() : ''} onChange={(e) => setAmount(String(toInt(e.target.value)))} inputMode="numeric" className={cls.input} />
              </label>
              <Segmented ariaLabel="Medio de pago" value={method} onChange={setMethod} options={PAYMENT_METHODS.map((m) => ({ id: m.id, label: m.label }))} />
              {mails && toInt(amount) > b.amount_paid && <p className="text-xs text-muted">Al guardar, le llega el correo de pago recibido a {email}.</p>}
              <div className="flex gap-2">
                <button type="button" disabled={busy} onClick={async () => { const r = await act(() => setPaymentAction(b.id, toInt(amount), method)); if (r.ok) setPayMode(false) }} className={cls.btnSm}>Guardar pago</button>
                <button type="button" onClick={() => setPayMode(false)} className={cls.ghostSm}>Cancelar</button>
              </div>
            </div>
          )}
        </section>

        {/* Notas */}
        {b.notes && (
          <section className="flex flex-col gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-[1.5px] text-muted">Comentario del huésped</h3>
            <p className="rounded-xl bg-ink p-3.5 text-sm italic text-sub">“{b.notes}”</p>
          </section>
        )}
        <section className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-[1.5px] text-muted">Notas internas</h3>
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} placeholder="Solo las ven ustedes" className={cls.textarea} />
          {notes !== (b.internal_notes ?? '') && (
            <button type="button" disabled={busy} onClick={() => act(() => updateBookingAction(b.id, { internal_notes: notes }))} className={`${cls.btnSm} self-start`}>Guardar nota</button>
          )}
        </section>

        {/* Editar */}
        {active && (
          <section className="flex flex-col gap-3">
            {!editing ? (
              <button type="button" onClick={() => setEditing(true)} className={`${cls.ghostSm} self-start`}>Editar datos del huésped o total</button>
            ) : (
              <div className="flex flex-col gap-3 rounded-xl border border-cream/10 p-3.5">
                <div className="grid grid-cols-2 gap-3">
                  <label className={cls.label}>Nombre<input value={form.guest_first_name} onChange={(e) => setForm({ ...form, guest_first_name: e.target.value })} className={cls.input} /></label>
                  <label className={cls.label}>Apellido<input value={form.guest_last_name} onChange={(e) => setForm({ ...form, guest_last_name: e.target.value })} className={cls.input} /></label>
                  <label className={cls.label}>Teléfono<input value={form.guest_phone} onChange={(e) => setForm({ ...form, guest_phone: e.target.value })} className={cls.input} /></label>
                  <label className={cls.label}>Correo<input value={form.guest_email} onChange={(e) => setForm({ ...form, guest_email: e.target.value })} className={cls.input} /></label>
                  <label className={cls.label}>Huéspedes<input type="number" min={1} max={20} value={form.guests} onChange={(e) => setForm({ ...form, guests: Number(e.target.value) || 1 })} className={cls.input} /></label>
                  <label className={cls.label}>Total (CLP)<input value={formatCLP(toInt(form.total)).replace('$', '').trim()} onChange={(e) => setForm({ ...form, total: String(toInt(e.target.value)) })} inputMode="numeric" className={cls.input} disabled={b.source === 'direct'} /></label>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      const r = await act(() =>
                        updateBookingAction(b.id, {
                          guest_first_name: form.guest_first_name,
                          guest_last_name: form.guest_last_name || '-',
                          guest_phone: form.guest_phone || '-',
                          guest_email: form.guest_email || '-',
                          guests: form.guests,
                          ...(b.source !== 'direct' ? { total: toInt(form.total) } : {}),
                        }),
                      )
                      if (r.ok) setEditing(false)
                    }}
                    className={cls.btnSm}
                  >
                    Guardar cambios
                  </button>
                  <button type="button" onClick={() => setEditing(false)} className={cls.ghostSm}>Cancelar</button>
                </div>
                
              </div>
            )}
          </section>
        )}

        {active && cabins.length > 1 && (
          <section className="flex flex-wrap items-center gap-2">
            <span className="text-[13px] text-muted">Cambiar de cabaña:</span>
            {cabins.filter((c) => c.id !== b.cabin_id).map((c) => (
              <button
                key={c.id}
                type="button"
                disabled={busy}
                onClick={() => {
                  if (window.confirm(`¿Mover esta reserva a ${c.name}? Solo se puede si está libre esas noches.${b.source === 'airbnb' || b.source === 'booking' ? ` En ${b.source === 'airbnb' ? 'Airbnb' : 'Booking'} la reserva sigue en el anuncio original: avísale al huésped.` : ''}`)) act(() => moveBookingCabinAction(b.id, c.id), true)
                }}
                className={cls.ghostSm}
              >
                Mover a {c.name}
              </button>
            ))}
          </section>
        )}

        {active && (
          <section className="flex flex-col gap-3">
            {!moving ? (
              <button type="button" onClick={() => setMoving(true)} className={`${cls.ghostSm} self-start`}>Cambiar fechas</button>
            ) : (
              <div className="flex flex-col gap-3 rounded-xl border border-cream/10 p-3.5">
                <div className="grid grid-cols-2 gap-3">
                  <div className={cls.label}><span aria-hidden="true">Llegada</span><DatePicker aria-label="Nueva llegada" value={newIn} onChange={(v) => { setNewIn(v); if (newOut <= v) setNewOut(addDays(v, 1)) }} className={`${cls.input} flex items-center`} /></div>
                  <div className={cls.label}><span aria-hidden="true">Salida</span><DatePicker aria-label="Nueva salida" value={newOut} min={addDays(newIn, 1)} openTo={newIn} onChange={setNewOut} className={`${cls.input} flex items-center`} /></div>
                </div>
                {validEmail && (
                  <label className="flex items-center gap-2 text-sm text-sub">
                    <input type="checkbox" checked={notifyMove} onChange={(e) => setNotifyMove(e.target.checked)} className="h-4 w-4 accent-amber" />
                    Enviarle la confirmación con las nuevas fechas
                  </label>
                )}
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={busy || (newIn === b.check_in && newOut === b.check_out)}
                    onClick={async () => {
                      const r = await act(() => changeBookingDatesAction(b.id, newIn, newOut, validEmail && notifyMove))
                      if (r.ok) setMoving(false)
                    }}
                    className={cls.btnSm}
                  >
                    Guardar fechas
                  </button>
                  <button type="button" onClick={() => setMoving(false)} className={cls.ghostSm}>Cancelar</button>
                </div>
                <p className="text-xs text-muted">Revisamos que estén libres en la web, Airbnb y Booking. El precio se recalcula; la diferencia queda como saldo.</p>
              </div>
            )}
          </section>
        )}

        {active && (
          <section className="border-t border-cream/[0.07] pt-5">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                if (window.confirm(`¿Cancelar la reserva ${b.code} de ${name}? Las fechas quedarán libres.${validEmail ? ` Le avisaremos por correo a ${email}.` : ''}${b.amount_paid ? ' Recuerda devolver el dinero si corresponde.' : ''}`)) act(() => cancelBookingAction(b.id), true)
              }}
              className={cls.danger}
            >
              Cancelar reserva
            </button>
          </section>
        )}
        {(b.status === 'cancelled' || b.status === 'expired') && (
          <section className="border-t border-cream/[0.07] pt-5">
            {!confirmDelete ? (
              <button type="button" disabled={busy} onClick={() => setConfirmDelete(true)} className={cls.danger}>
                Eliminar definitivamente
              </button>
            ) : (
              <div className="flex flex-col gap-3 rounded-xl border border-[#E6837A]/40 bg-[#4A221E]/40 p-4">
                <p className="text-sm text-[#F4B4AC]">¿Eliminar la reserva {b.code} de {name || 'este huésped'}? Se borra para siempre, con su historial de pagos. No se puede deshacer.</p>
                <div className="flex flex-wrap gap-2">
                  <button type="button" disabled={busy} onClick={() => act(() => deleteBookingAction(b.id), true)} className={cls.danger}>
                    {busy ? 'Eliminando…' : 'Sí, eliminar'}
                  </button>
                  <button type="button" disabled={busy} onClick={() => setConfirmDelete(false)} className={cls.ghost}>No</button>
                </div>
              </div>
            )}
          </section>
        )}
        <p className="text-xs text-muted">Creada el {new Date(b.created_at).toLocaleString('es-CL', { timeZone: 'America/Santiago', dateStyle: 'medium', timeStyle: 'short' })}</p>
      </div>
    </Drawer>
  )
}
