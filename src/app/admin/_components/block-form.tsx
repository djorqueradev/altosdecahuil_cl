'use client'

import { useState } from 'react'
import { DatePicker } from '@/components/date-picker'
import { addDays, diffDays } from '@/lib/dates'
import { formatCLP } from '@/lib/money'
import { createBlockAction, type BlockInput } from '../actions'
import { useAdmin } from './admin-provider'
import { BLOCK_CATEGORIES, CONTACT_CHANNELS, type BlockCategory, type BlockGuest } from './model'
import { ALL_CABINS, Stepper } from './new-booking-form'
import { cls } from './ui'

/** firstNight y lastNight son noches incluidas. */
export type BlockPrefill = { cabinId?: string; firstNight?: string; lastNight?: string }

const toInt = (v: string) => Math.max(0, Math.round(Number(v.replace(/[^\d]/g, '')) || 0))
const money = (n: number) => (n ? n.toLocaleString('es-CL') : '')

export const EMPTY_GUEST: BlockGuest = { name: '', phone: '+56 9 ', email: '', guests: 2, channel: 'whatsapp', arrivalTime: '', total: 0, paid: 0, notes: '' }

/** Datos del cliente: reservas por fuera y reservas que llegan de Airbnb/Booking. */
export function GuestFields({
  guest,
  setGuest,
  manyCabins = false,
  showContact = true,
}: {
  guest: BlockGuest
  setGuest: (fn: (g: BlockGuest) => BlockGuest) => void
  manyCabins?: boolean
  /** "Reservó por" (WhatsApp, teléfono…): no aplica si llegó de Airbnb/Booking. */
  showContact?: boolean
}) {
  const set = <K extends keyof BlockGuest>(k: K, v: BlockGuest[K]) => setGuest((g) => ({ ...g, [k]: v }))
  const balance = Math.max(0, guest.total - guest.paid)

  return (
    <fieldset className="flex flex-col gap-4 rounded-2xl border border-[#7B5EA7]/40 bg-[#7B5EA7]/[0.07] p-4">
      <legend className="px-1 text-xs font-semibold uppercase tracking-[1.5px] text-[#CDB9F0]">Datos de la reserva</legend>
      <label className={cls.label}>
        Nombre del cliente
        <input required value={guest.name} onChange={(e) => set('name', e.target.value)} autoComplete="off" className={cls.input} />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={cls.label}>
          Teléfono
          <input type="tel" inputMode="tel" value={guest.phone} onChange={(e) => set('phone', e.target.value)} className={cls.input} />
        </label>
        <label className={cls.label}>
          <span>Email <span className="font-normal text-muted">(opcional)</span></span>
          <input type="email" value={guest.email} onChange={(e) => set('email', e.target.value)} className={cls.input} />
        </label>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className={cls.label}>
          <span>Personas</span>
          <Stepper value={guest.guests ?? 2} onChange={(n) => set('guests', n)} min={1} max={20} label="Personas" />
        </div>
        <label className={cls.label}>
          <span>Hora de llegada <span className="font-normal text-muted">(opcional)</span></span>
          <input value={guest.arrivalTime} onChange={(e) => set('arrivalTime', e.target.value)} placeholder="Ej: 15:00" className={cls.input} />
        </label>
      </div>
      {showContact && (
        <div className="flex flex-col gap-2">
          <span className="text-[13px] font-medium text-sub">Reservó por</span>
          <div className="flex flex-wrap gap-2">
            {CONTACT_CHANNELS.map((c) => (
              <button key={c.id} type="button" aria-pressed={guest.channel === c.id} onClick={() => set('channel', c.id)} className={`min-h-9 rounded-full border px-3.5 text-[13px] font-semibold ${guest.channel === c.id ? 'border-[#B9A0E6] bg-[#7B5EA7]/25 text-[#E4D8FA]' : 'border-cream/15 text-sub hover:text-cream'}`}>
                {c.label}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="grid grid-cols-2 gap-3">
        <label className={cls.label}>
          {manyCabins ? 'Total por cabaña' : 'Total'}
          <input inputMode="numeric" value={money(guest.total)} onChange={(e) => set('total', toInt(e.target.value))} placeholder="$" className={cls.input} />
        </label>
        <label className={cls.label}>
          Pagado
          <input inputMode="numeric" value={money(guest.paid)} onChange={(e) => set('paid', toInt(e.target.value))} placeholder="$0" className={cls.input} />
        </label>
      </div>
      {guest.total > 0 && <p className="-mt-2 text-[13px] text-muted">{balance ? `Saldo por cobrar: ${formatCLP(balance)}` : 'Pagada completa'}</p>}
      <label className={cls.label}>
        <span>Notas <span className="font-normal text-muted">(opcional)</span></span>
        <textarea rows={3} value={guest.notes} onChange={(e) => set('notes', e.target.value)} placeholder="Mascotas, quién paga, lo que acordaron…" className={`${cls.input} h-auto py-2.5`} />
      </label>
    </fieldset>
  )
}

/** Tipo del bloqueo + (si es una reserva) los datos del cliente. Se usa al crear y al editar. */
export function BlockFields({
  category,
  setCategory,
  reason,
  setReason,
  guest,
  setGuest,
  manyCabins = false,
}: {
  category: BlockCategory | null
  setCategory: (c: BlockCategory) => void
  reason: string
  setReason: (r: string) => void
  guest: BlockGuest
  setGuest: (fn: (g: BlockGuest) => BlockGuest) => void
  manyCabins?: boolean
}) {
  return (
    <>
      <div className="flex flex-col gap-2">
        <span className="text-[13px] font-medium text-sub">¿Por qué se bloquean?</span>
        <div role="radiogroup" aria-label="Tipo de bloqueo" className="flex flex-wrap gap-2">
          {BLOCK_CATEGORIES.map((c) => (
            <button
              key={c.id}
              type="button"
              role="radio"
              aria-checked={category === c.id}
              onClick={() => setCategory(c.id)}
              className={`min-h-10 rounded-full border px-4 text-[13px] font-semibold ${category === c.id ? 'border-amber bg-amber/15 text-amber-light' : 'border-cream/15 text-sub hover:text-cream'}`}
            >
              {c.label}
            </button>
          ))}
        </div>
        {category && category !== 'reserva' && (
          <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Detalle (opcional)" className={cls.input} aria-label="Detalle del bloqueo" />
        )}
      </div>

      {category === 'reserva' && (
        <GuestFields guest={guest} setGuest={setGuest} manyCabins={manyCabins} />
      )}
    </>
  )
}

/** Sin el "+56 9 " de relleno si no escribieron un teléfono. */
export const cleanGuest = (guest: BlockGuest): BlockGuest => ({ ...guest, phone: guest.phone.replace(/[\s+]/g, '').length > 4 ? guest.phone : '' })

export function blockInput(category: BlockCategory, reason: string, guest: BlockGuest): BlockInput {
  return { category, reason, guest: category === 'reserva' ? cleanGuest(guest) : undefined }
}

export function BlockForm({ prefill, onDone }: { prefill?: BlockPrefill; onDone: () => void }) {
  const { cabins, run, openNewBooking } = useAdmin()
  const [ids, setIds] = useState<string[]>(prefill?.cabinId ? [prefill.cabinId] : cabins.map((c) => c.id))
  const [first, setFirst] = useState(prefill?.firstNight ?? '')
  const [last, setLast] = useState(prefill?.lastNight ?? '')
  const [category, setCategory] = useState<BlockCategory | null>(null)
  const [reason, setReason] = useState('')
  const [guest, setGuest] = useState<BlockGuest>(EMPTY_GUEST)
  const [saving, setSaving] = useState(false)
  const nights = first && last && last >= first ? diffDays(first, last) + 1 : 0
  const ready = !!nights && !!ids.length && !!category && (category !== 'reserva' || !!guest.name.trim())

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!ready || !category) return
    setSaving(true)
    const r = await run(() => createBlockAction(ids, first, addDays(last, 1), blockInput(category, reason, guest)))
    setSaving(false)
    if (r.ok) onDone()
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-6">
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-xs font-semibold uppercase tracking-[1.5px] text-muted">Cabañas</legend>
        {cabins.map((c) => (
          <label key={c.id} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl bg-ink px-3.5 text-[15px]">
            <input
              type="checkbox"
              checked={ids.includes(c.id)}
              onChange={(e) => setIds((v) => (e.target.checked ? [...v, c.id] : v.filter((x) => x !== c.id)))}
              className="h-5 w-5 accent-amber"
            />
            {c.name}
          </label>
        ))}
      </fieldset>
      <div className="grid grid-cols-2 gap-3">
        <div className={cls.label}>
          <span aria-hidden="true">Primera noche</span>
          <DatePicker aria-label="Primera noche" value={first} onChange={(v) => { setFirst(v); if (!last || last < v) setLast(v) }} className={`${cls.input} flex items-center`} />
        </div>
        <div className={cls.label}>
          <span aria-hidden="true">Última noche</span>
          <DatePicker aria-label="Última noche" value={last} min={first || undefined} openTo={first || undefined} onChange={setLast} className={`${cls.input} flex items-center`} />
        </div>
      </div>
      <p className="-mt-3 text-[13px] text-muted">{nights ? `${nights} ${nights === 1 ? 'noche bloqueada' : 'noches bloqueadas'} · sale el ${new Date(addDays(last, 1) + 'T12:00:00').toLocaleDateString('es-CL', { weekday: 'short', day: 'numeric', month: 'short' })}` : 'Ambas fechas incluidas'}</p>

      <BlockFields category={category} setCategory={setCategory} reason={reason} setReason={setReason} guest={guest} setGuest={setGuest} manyCabins={ids.length > 1} />

      {category === 'reserva' && (
        <p className="-mt-2 text-[13px] leading-relaxed text-muted">
          Queda en el calendario como <strong className="text-[#CDB9F0]">Reserva por fuera</strong>, el cliente aparece en <strong className="text-sub">Clientes</strong> y te avisamos antes de que lleguen. Si quieres mandar un link de pago o el correo de confirmación,{' '}
          <button type="button" onClick={() => openNewBooking({ cabinId: ids.length > 1 ? ALL_CABINS : ids[0], checkIn: first || undefined, checkOut: last ? addDays(last, 1) : undefined })} className="text-amber underline underline-offset-2">
            crea una reserva completa
          </button>
          .
        </p>
      )}

      <button type="submit" disabled={saving || !ready} className={cls.btn}>
        {saving ? 'Guardando…' : category === 'reserva' ? 'Guardar reserva y bloquear' : 'Bloquear fechas'}
      </button>
      {!category && nights > 0 && <p className="-mt-3 text-center text-[13px] text-muted">Elige por qué se bloquean.</p>}
    </form>
  )
}
