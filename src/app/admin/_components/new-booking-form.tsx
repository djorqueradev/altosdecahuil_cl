'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { DatePicker } from '@/components/date-picker'
import { addDays, diffDays, todayInChile } from '@/lib/dates'
import { formatCLP } from '@/lib/money'
import { createManualBookingAction, getPaySettingsAction, quoteAction, type QuoteResult } from '../actions'
import { PayLinkBox } from './pay-link-box'
import type { PayVia } from '@/lib/pay-via'
import { useAdmin } from './admin-provider'
import { PAYMENT_METHODS } from './model'
import { cls } from './ui'

/** cabinId de "Ambas": una reserva por cabaña, a nombre del mismo huésped. */
export const ALL_CABINS = 'todas'

export type NewBookingPrefill = { cabinId?: string; checkIn?: string; checkOut?: string }

const toInt = (v: string) => Math.max(0, Math.round(Number(v.replace(/[^\d]/g, '')) || 0))

export function Segmented<T extends string>({ value, onChange, options, ariaLabel }: { value: T; onChange: (v: T) => void; options: { id: T; label: string }[]; ariaLabel: string }) {
  return (
    <div role="radiogroup" aria-label={ariaLabel} className="flex flex-wrap gap-1.5 rounded-xl bg-ink p-1">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={value === o.id}
          onClick={() => onChange(o.id)}
          className={`min-h-10 flex-1 rounded-[9px] px-3 text-[13px] font-semibold transition-colors ${value === o.id ? 'bg-amber text-amber-ink' : 'text-sub hover:bg-surface-2 hover:text-cream'}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Stepper({ value, onChange, min = 1, max = 20, label }: { value: number; onChange: (n: number) => void; min?: number; max?: number; label: string }) {
  return (
    <div className="flex h-11 items-center gap-1 rounded-[10px] border border-cream/15 bg-ink px-1" role="group" aria-label={label}>
      <button type="button" aria-label="Menos" disabled={value <= min} onClick={() => onChange(value - 1)} className="h-9 w-9 rounded-lg text-lg font-bold hover:bg-surface-2 disabled:opacity-30">−</button>
      <span className="flex-1 text-center text-[15px] font-semibold tabular-nums" aria-live="polite">{value}</span>
      <button type="button" aria-label="Más" disabled={value >= max} onClick={() => onChange(value + 1)} className="h-9 w-9 rounded-lg text-lg font-bold hover:bg-surface-2 disabled:opacity-30">+</button>
    </div>
  )
}

/** pct = porcentaje elegido; null = monto escrito a mano. */
type Advance = { pct: number | null; amount: number }
const advanceOf = (a: Advance, total: number) => (a.pct === null ? Math.min(a.amount, total) : Math.round((total * a.pct) / 100))

/** Adelanto: se elige el % del total o se escribe el monto. */
function AdvanceFields({ label, hint, total, suggested, value, onChange }: { label: string; hint?: string; total: number; suggested: number; value: Advance; onChange: (a: Advance) => void }) {
  const amount = advanceOf(value, total)
  const percents = [...new Set([30, 50, 70, suggested])].filter((n) => n > 0 && n < 100).sort((a, b) => a - b)
  return (
    <>
      <Segmented
        ariaLabel="Porcentaje de adelanto"
        value={value.pct === null ? 'otro' : String(value.pct)}
        onChange={(v) => onChange({ pct: v === 'otro' ? null : Number(v), amount })}
        options={[...percents.map((n) => ({ id: String(n), label: `${n}%` })), { id: 'otro', label: 'Otro monto' }]}
      />
      <label className={cls.label}>
        {label} · {total ? `${Math.round((amount / total) * 100)}%` : `${value.pct ?? 0}%`} del total
        <input
          value={amount ? formatCLP(amount).replace('$', '').trim() : ''}
          onChange={(e) => onChange({ pct: null, amount: toInt(e.target.value) })}
          inputMode="numeric"
          className={cls.input}
        />
        {hint && <span className="text-xs font-normal text-muted">{hint}</span>}
      </label>
    </>
  )
}

const LINK_TEXT: Record<string, string> = {
  transferencia: 'Se genera un link con los datos de tu cuenta, donde el huésped sube el comprobante.',
  mercadopago: 'Se genera un link de Mercado Pago.',
  paypal: 'Se genera un link de PayPal, en dólares.',
}

/** Junta la cotización de varias cabañas en una: suma precios y dice en cuál choca. */
function joinQuotes(list: QuoteResult[], names: string[]): QuoteResult | null {
  const bad = list.find((q) => !q.ok)
  if (bad || !list.length) return bad ?? null
  const ok = list as Extract<QuoteResult, { ok: true }>[]
  if (ok.length === 1) return ok[0]
  const sum = (k: 'subtotal' | 'cleaningFee' | 'total') => ok.reduce((n, q) => n + q[k], 0)
  return {
    ok: true,
    nights: ok[0].nights,
    subtotal: sum('subtotal'),
    cleaningFee: sum('cleaningFee'),
    total: sum('total'),
    minNights: Math.max(...ok.map((q) => q.minNights)),
    unpriced: ok.some((q) => q.unpriced),
    conflicts: ok.flatMap((q, i) => q.conflicts.map((c) => `${c} en ${names[i]}`)),
  }
}

export function NewBookingForm({ prefill, onDone }: { prefill?: NewBookingPrefill; onDone: () => void }) {
  const { cabins, run } = useAdmin()
  const today = todayInChile()
  const [cabinId, setCabinId] = useState(prefill?.cabinId ?? cabins[0]?.id ?? '')
  const [checkIn, setCheckIn] = useState(prefill?.checkIn ?? '')
  const [checkOut, setCheckOut] = useState(prefill?.checkOut ?? '')
  const [guests, setGuests] = useState(2)
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [phone, setPhone] = useState('+56 9 ')
  const [email, setEmail] = useState('')
  const [sendEmail, setSendEmail] = useState(true)
  const [total, setTotal] = useState('')
  const [totalTouched, setTotalTouched] = useState(false)
  const [paid, setPaid] = useState<'none' | 'link' | 'partial' | 'full'>('none')
  const [offerDeposit, setOfferDeposit] = useState(true)
  /** null = el % sugerido en Configuración */
  const [advance, setAdvance] = useState<Advance | null>(null)
  const [pay, setPay] = useState({ depositPercent: 50, linkHours: 24, transferReady: true, paypalReady: false })
  const [guestFills, setGuestFills] = useState(true)
  const [created, setCreated] = useState<{ ids: string[]; message?: string } | null>(null)
  /** null = aún no lo eligen */
  const [method, setMethod] = useState<string | null>(null)
  const [notes, setNotes] = useState('')
  const [qRaw, setQ] = useState<QuoteResult | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    getPaySettingsAction().then(setPay).catch(() => null)
  }, [])

  const several = cabinId === ALL_CABINS
  const chosen = several ? cabins : cabins.filter((c) => c.id === cabinId)
  const capacity = chosen.reduce((n, c) => n + c.capacity, 0) || 20
  const nights = checkIn && checkOut && checkOut > checkIn ? diffDays(checkIn, checkOut) : 0

  useEffect(() => {
    let alive = true
    if (!cabinId || !nights) return
    const picked = cabins.filter((c) => cabinId === ALL_CABINS || c.id === cabinId)
    Promise.all(picked.map((c) => quoteAction(c.id, checkIn, checkOut))).then((list) => joinQuotes(list, picked.map((c) => c.name))).then((r) => {
      if (!alive) return
      setQ(r)
      if (r?.ok && !totalTouched && !r.unpriced) setTotal(String(r.total))
    })
    return () => {
      alive = false
    }
  }, [cabins, cabinId, checkIn, checkOut, nights, totalTouched])

  const q = nights ? qRaw : null
  const totalN = toInt(total)
  const adv = advance ?? { pct: pay.depositPercent, amount: 0 }
  const advanceN = advanceOf(adv, totalN)
  // Lo que falta se cobra en línea: ahí solo sirven los medios que el huésped puede usar.
  const methods = PAYMENT_METHODS.filter((m) => (paid === 'link' ? ['transferencia', 'mercadopago', 'paypal'].includes(m.id) : true) && (m.id !== 'paypal' || pay.paypalReady || paid === 'partial' || paid === 'full'))
  // Sin los datos de la cuenta no se puede generar un link para transferir: parte en Mercado Pago.
  const fallback = paid === 'link' && !pay.transferReady ? 'mercadopago' : 'transferencia'
  const via = (methods.some((m) => m.id === method) ? method : fallback) as PayVia
  const transferMissing = via === 'transferencia' && !pay.transferReady && paid !== 'full'
  const amountPaid = paid === 'full' ? totalN : paid === 'partial' ? advanceN : 0
  const depositN = advanceN
  const depositOk = paid === 'link' && offerDeposit && depositN > 0 && depositN < totalN
  const conflicts = q && q.ok ? q.conflicts : []
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())

  function pickCabin(id: string) {
    setCabinId(id)
    const picked = id === ALL_CABINS ? cabins : cabins.filter((c) => c.id === id)
    const max = picked.reduce((n, c) => n + c.capacity, 0) || 20
    setGuests((g) => Math.min(max, Math.max(id === ALL_CABINS ? picked.length : 1, g)))
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    if (!nights) return setError('Elige la fecha de llegada y de salida.')
    const fills = paid === 'link' && guestFills
    if (!fills && !firstName.trim()) return setError('Escribe el nombre del huésped.')
    if (paid === 'link' && !totalN) return setError('Escribe el total para poder generar el link de pago.')
    if (paid === 'partial' && !totalN) return setError('Escribe el total de la estadía.')
    if (paid === 'partial' && !amountPaid) return setError('Elige cuánto abonó.')
    if (paid === 'link' && transferMissing) return setError('Primero agrega los datos de tu cuenta en Configuración → Transferencias.')
    setSaving(true)
    const r = await run(() =>
      createManualBookingAction({
        cabinIds: chosen.map((c) => c.id),
        checkIn,
        checkOut,
        guests,
        firstName,
        lastName,
        phone: phone.trim() === '+56 9' ? '' : phone,
        email,
        sendEmail: !fills && sendEmail && emailOk,
        total: totalN,
        amountPaid,
        payVia: via,
        notes,
        payLink: paid === 'link',
        depositAmount: depositOk ? depositN : null,
        guestFills: fills,
      }),
    )
    setSaving(false)
    if (!r.ok) return setError(r.error ?? 'No se pudo crear')
    const share = paid === 'link' || (via === 'transferencia' && totalN > 0 && !transferMissing)
    if (share && r.ids?.length) setCreated({ ids: r.ids, message: r.message })
    else onDone()
  }

  if (created) {
    return (
      <div className="flex flex-col gap-5">
        <div className="rounded-2xl border border-[#A7E3BC]/30 bg-[#A7E3BC]/10 p-4 text-sm text-[#CFF0DA]">{created.message ?? 'Reserva apartada.'}</div>
        {created.ids.length > 1 && <p className="text-[13px] leading-relaxed text-sub">Cada cabaña tiene su propio link: mándale los dos.</p>}
        {created.ids.map((id, i) => {
          const part = (n: number) => Math.floor(n / created.ids.length) + (i < n % created.ids.length ? 1 : 0)
          return (
            <div key={id} className="flex flex-col gap-2">
              {created.ids.length > 1 && <h3 className="text-xs font-semibold uppercase tracking-[1.5px] text-muted">{chosen[i]?.name}</h3>}
              <PayLinkBox
                bookingId={id}
                guestName={paid === 'link' && guestFills ? '' : firstName.trim()}
                phone={phone.trim() === '+56 9' ? '' : phone}
                summary={`${chosen[i]?.name ?? 'la cabaña'}, ${checkIn} al ${checkOut}`}
                amountText={depositOk ? `un abono de ${formatCLP(part(depositN))} o el total de ${formatCLP(part(totalN))}` : amountPaid ? `el saldo de ${formatCLP(part(totalN) - part(amountPaid))}` : `el total de ${formatCLP(part(totalN))}`}
                via={via}
                hold={paid === 'link'}
                receiptOnly={paid !== 'link' && amountPaid >= totalN}
              />
            </div>
          )
        })}
        <button type="button" onClick={onDone} className={`${cls.btn} self-end`}>Listo</button>
      </div>
    )
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-6">
      <section className="flex flex-col gap-3">
        <h3 className="text-xs font-semibold uppercase tracking-[1.5px] text-muted">Estadía</h3>
        <Segmented ariaLabel="Cabaña" value={cabinId} onChange={pickCabin} options={[...cabins.map((c) => ({ id: c.id, label: c.name })), ...(cabins.length > 1 ? [{ id: ALL_CABINS, label: cabins.length === 2 ? 'Ambas' : 'Todas' }] : [])]} />
        {several && <p className="text-[13px] leading-relaxed text-sub">Se crea <strong className="text-cream">una reserva por cabaña</strong> a nombre del mismo huésped. Las personas, el total y lo pagado se reparten en partes iguales.</p>}
        <div className="grid grid-cols-2 gap-3">
          <div className={cls.label}>
            <span aria-hidden="true">Llegada</span>
            <DatePicker
              aria-label="Llegada"
              value={checkIn}
              onChange={(v) => {
                setCheckIn(v)
                if (!checkOut || checkOut <= v) setCheckOut(addDays(v, 2))
              }}
              className={`${cls.input} flex items-center`}
            />
          </div>
          <div className={cls.label}>
            <span aria-hidden="true">Salida</span>
            <DatePicker aria-label="Salida" value={checkOut} min={checkIn ? addDays(checkIn, 1) : undefined} openTo={checkIn || undefined} onChange={setCheckOut} className={`${cls.input} flex items-center`} />
          </div>
        </div>
        <div className="grid grid-cols-2 items-end gap-3">
          <div className={cls.label}>
            <span>Huéspedes</span>
            <Stepper label="Huéspedes" value={guests} onChange={setGuests} min={several ? chosen.length : 1} max={capacity} />
          </div>
          <p className="pb-3 text-sm text-sub">{nights ? `${nights} ${nights === 1 ? 'noche' : 'noches'}` : 'Elige las fechas'}</p>
        </div>
        {checkIn && checkIn < today && <p className="text-[13px] text-amber-light">Ojo: la llegada es una fecha pasada.</p>}
        {conflicts.length > 0 && (
          <p role="alert" className="rounded-xl border border-[#E6837A]/40 bg-[#3A1D1A] px-3.5 py-2.5 text-[13px] text-[#F9CFC9]">
            No disponible: se cruza con {conflicts.join(', ')}.
          </p>
        )}
        {q && q.ok && nights > 0 && nights < q.minNights && conflicts.length === 0 && (
          <p className="text-[13px] text-amber-light">La estadía mínima configurada para esas fechas es de {q.minNights} noches (como reserva manual igual puedes crearla).</p>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h3 className="text-xs font-semibold uppercase tracking-[1.5px] text-muted">Huésped</h3>
        {paid === 'link' && (
          <Segmented
            ariaLabel="Quién ingresa los datos"
            value={guestFills ? 'guest' : 'me'}
            onChange={(v) => setGuestFills(v === 'guest')}
            options={[
              { id: 'guest', label: 'Los completa el huésped' },
              { id: 'me', label: 'Los ingreso yo' },
            ]}
          />
        )}
        {paid === 'link' && guestFills ? (
          <>
            <p className="text-[13px] leading-relaxed text-sub">
              Al abrir el link, el huésped llena su nombre, correo, teléfono y quiénes vienen, acepta las condiciones y paga. Hasta entonces la reserva aparece como <strong className="text-cream">“Por completar”</strong>. El link aparece al tocar <strong className="text-cream">Crear y generar link</strong>.
            </p>
            <label className={cls.label}>
              Teléfono / WhatsApp (opcional, para mandarle el link)
              <input value={phone} onChange={(e) => setPhone(e.target.value)} type="tel" className={cls.input} autoComplete="off" />
            </label>
          </>
        ) : (
        <div className="grid grid-cols-2 gap-3">
          <label className={cls.label}>Nombre<input value={firstName} onChange={(e) => setFirstName(e.target.value)} className={cls.input} autoComplete="off" /></label>
          <label className={cls.label}>Apellido<input value={lastName} onChange={(e) => setLastName(e.target.value)} className={cls.input} autoComplete="off" /></label>
          <label className={cls.label}>Teléfono / WhatsApp<input value={phone} onChange={(e) => setPhone(e.target.value)} type="tel" className={cls.input} autoComplete="off" /></label>
          <label className={cls.label}>Correo (opcional)<input value={email} onChange={(e) => setEmail(e.target.value)} type="email" className={cls.input} autoComplete="off" /></label>
        </div>
        )}
        {emailOk && !(paid === 'link' && guestFills) && (
          <label className="flex items-center gap-3 text-sm text-sub">
            <input type="checkbox" checked={sendEmail} onChange={(e) => setSendEmail(e.target.checked)} className="h-5 w-5 accent-amber" />
            {paid === 'link' ? 'Enviarle el link de pago por correo' : 'Enviarle la confirmación y los demás correos de su reserva'}
          </label>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h3 className="text-xs font-semibold uppercase tracking-[1.5px] text-muted">Cobro</h3>
        <label className={cls.label}>
          {several ? 'Total de la estadía, todas las cabañas (CLP)' : 'Total de la estadía (CLP)'}
          <input
            value={total ? formatCLP(toInt(total)).replace('$', '').trim() : ''}
            onChange={(e) => {
              setTotalTouched(true)
              setTotal(String(toInt(e.target.value)))
            }}
            inputMode="numeric"
            placeholder="0"
            className={`${cls.input} text-lg font-semibold`}
          />
        </label>
        {q && q.ok && !q.unpriced && nights > 0 && (
          <p className="-mt-1 text-xs text-muted">
            Precio según tarifas: {formatCLP(q.subtotal)}{q.cleaningFee ? ` + limpieza ${formatCLP(q.cleaningFee)}` : ''} = <strong className="text-sub">{formatCLP(q.total)}</strong>
            {totalTouched && totalN !== q.total && (
              <button type="button" onClick={() => { setTotal(String(q.total)); setTotalTouched(false) }} className="ml-2 text-amber underline underline-offset-2">usar este</button>
            )}
          </p>
        )}
        <Segmented
          ariaLabel="Estado del pago"
          value={paid}
          onChange={setPaid}
          options={[
            { id: 'none', label: 'Sin pago aún' },
            { id: 'link', label: 'Link de pago' },
            { id: 'partial', label: 'Abonó' },
            { id: 'full', label: 'Pagó todo' },
          ]}
        />
        {paid === 'link' && (
          <div className="flex flex-col gap-3 rounded-xl border border-amber/30 bg-amber/[0.06] p-3.5">
            <p className="text-[13px] leading-relaxed text-sub">
              {LINK_TEXT[via]} Las fechas quedan <strong className="text-cream">apartadas {pay.linkHours} h</strong>; {via === 'transferencia' ? 'cuando apruebes el comprobante, la reserva se confirma y le llega la confirmación' : 'cuando pague, la reserva se confirma sola y le llega la confirmación'}. Si no paga, se liberan solas.
            </p>
            <Segmented
              ariaLabel="Qué puede pagar"
              value={offerDeposit ? 'deposit' : 'full'}
              onChange={(v) => setOfferDeposit(v === 'deposit')}
              options={[
                { id: 'deposit', label: `Abono o total` },
                { id: 'full', label: 'Solo el total' },
              ]}
            />
            {offerDeposit && (
              <AdvanceFields label="Abono (CLP)" hint={`El huésped elige: pagar este abono (el resto ${via === 'transferencia' ? 'lo transfiere después' : 'al llegar'}) o el total de una vez.`} total={totalN} suggested={pay.depositPercent} value={adv} onChange={setAdvance} />
            )}
          </div>
        )}
        {paid === 'partial' && (
          <div className="flex flex-col gap-3 rounded-xl border border-amber/30 bg-amber/[0.06] p-3.5">
            <AdvanceFields label="Monto abonado (CLP)" total={totalN} suggested={pay.depositPercent} value={adv} onChange={setAdvance} />
          </div>
        )}
        <p className="text-[13px] font-medium text-sub">{paid === 'partial' || paid === 'full' ? '¿Cómo pagó?' : '¿Cómo va a pagar?'}</p>
        <Segmented ariaLabel="Medio de pago" value={via} onChange={setMethod} options={methods.map((m) => ({ id: m.id, label: m.label }))} />
        {via === 'transferencia' && !transferMissing && paid !== 'link' && (
          <p className="text-xs text-muted">
            {paid === 'full' ? 'Le mandamos un link para que adjunte el comprobante.' : `Le mandamos un link con los datos de tu cuenta para ${paid === 'partial' ? 'el saldo' : 'el pago'}, donde adjunta el comprobante.`}
          </p>
        )}
        {transferMissing && (
          <p className="text-[13px] text-amber-light">
            Faltan los datos de tu cuenta para que el huésped pueda transferir. <Link href="/admin/configuracion#transferencias" onClick={onDone} className="underline underline-offset-2">Agregarlos en Configuración</Link>
          </p>
        )}
      </section>

      <label className={cls.label}>
        Notas internas (solo las ven ustedes)
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} placeholder="Ej: llegan tarde, traen mascota, pidieron leña…" className={cls.textarea} />
      </label>

      <div className="sticky bottom-0 -mx-5 -mb-5 flex flex-wrap items-center justify-between gap-3 border-t border-cream/[0.07] bg-[#171411] px-5 py-4 md:-mx-6 md:px-6">
        {error && <p role="alert" className="w-full rounded-xl border border-[#E6837A]/40 bg-[#3A1D1A] px-3.5 py-2.5 text-sm text-[#F9CFC9]">{error}</p>}
        <div className="text-sm">
          <p className="font-semibold">{totalN ? formatCLP(totalN) : '—'}</p>
          <p className="text-xs text-muted">
            {paid === 'link'
              ? depositOk
                ? `Link: abono ${formatCLP(depositN)} o total`
                : 'Link por el total'
              : amountPaid
                ? `Pagado ${formatCLP(amountPaid)} · saldo ${formatCLP(totalN - amountPaid)}`
                : 'Sin pagos registrados'}
          </p>
        </div>
        <button type="submit" disabled={saving || conflicts.length > 0} className={cls.btn}>
          {saving ? 'Guardando…' : paid === 'link' ? 'Crear y generar link' : 'Crear reserva'}
        </button>
      </div>
    </form>
  )
}
