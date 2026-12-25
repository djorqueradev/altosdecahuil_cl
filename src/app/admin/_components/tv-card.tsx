'use client'

import { useState } from 'react'
import { DatePicker } from '@/components/date-picker'
import { formatDate } from '@/lib/dates'
import { formatCLP } from '@/lib/money'
import { tvLabel, tvStatus, type TvRecharge } from '@/lib/tv'
import { deleteTvRechargeAction, saveTvRechargeAction } from '../actions'
import { useAdmin } from './admin-provider'
import { cls } from './ui'

type Props = {
  cabins: { id: string; name: string }[]
  recharges: TvRecharge[]
  today: string
  defaults: { days: number; amount: number }
  missing: boolean
  /** Aviso por cabaña cuando la señal se acaba antes o durante una estadía. */
  warnings: Record<string, string>
}

const toInt = (v: string) => Math.max(0, Math.round(Number(v.replace(/[^\d]/g, '')) || 0))

const TONE = {
  green: 'bg-[#1F3A2A] text-[#A7E3BC]',
  amber: 'bg-amber/15 text-amber-light',
  red: 'bg-[#4A1F1A] text-[#F9CFC9]',
  gray: 'bg-surface-2 text-muted',
}

function RechargeForm({ cabinId, cabinName, edit, defaults, today, onDone }: { cabinId: string; cabinName: string; edit?: TvRecharge; defaults: Props['defaults']; today: string; onDone: () => void }) {
  const { run } = useAdmin()
  const [date, setDate] = useState(edit?.recharged_on ?? today)
  const [days, setDays] = useState(String(edit?.days ?? defaults.days))
  const [amount, setAmount] = useState(edit?.amount ?? defaults.amount)
  const [note, setNote] = useState(edit?.note ?? '')
  const [busy, setBusy] = useState(false)
  const nDays = toInt(days)

  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        setBusy(true)
        const r = await run(() => saveTvRechargeAction({ id: edit?.id, cabinId, date, days: nDays, amount, note }))
        setBusy(false)
        if (r.ok) onDone()
      }}
      className="mt-3 flex flex-col gap-3 rounded-xl border border-cream/10 bg-ink p-3.5"
    >
      <p className="text-[13px] font-semibold">{edit ? 'Editar recarga' : 'Registrar recarga'} · {cabinName}</p>
      <div className="grid grid-cols-3 gap-2">
        <div className={cls.label}>
          <span aria-hidden="true">Fecha</span>
          <DatePicker aria-label="Fecha de la recarga" value={date} onChange={setDate} className={`${cls.input} flex items-center`} />
        </div>
        <label className={cls.label}>
          Días
          <input inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value.replace(/[^\d]/g, ''))} className={cls.input} />
        </label>
        <label className={cls.label}>
          Monto
          <input inputMode="numeric" value={amount ? amount.toLocaleString('es-CL') : ''} onChange={(e) => setAmount(toInt(e.target.value))} placeholder="$" className={cls.input} />
        </label>
      </div>
      <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Nota (opcional)" aria-label="Nota" className={cls.input} />
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" disabled={busy || !nDays} className={cls.btnSm}>{busy ? 'Guardando…' : 'Guardar'}</button>
        <button type="button" onClick={onDone} className={cls.ghostSm}>Cancelar</button>
        {edit && (
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              if (!window.confirm('¿Eliminar esta recarga?')) return
              setBusy(true)
              const r = await run(() => deleteTvRechargeAction(edit.id))
              setBusy(false)
              if (r.ok) onDone()
            }}
            className="ml-auto text-[13px] text-[#F4B4AC] underline underline-offset-2"
          >
            Eliminar
          </button>
        )}
      </div>
    </form>
  )
}

export function TvCard({ cabins, recharges, today, defaults, missing, warnings }: Props) {
  const [form, setForm] = useState<{ cabinId: string; edit?: TvRecharge } | null>(null)
  const [history, setHistory] = useState<string | null>(null)

  return (
    <section id="tv" className="mb-6 scroll-mt-24 rounded-2xl border border-cream/[0.06] bg-surface p-4 md:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[15px] font-semibold">DIRECTV prepago</h2>
        <p className="text-xs text-muted">Por defecto: {defaults.days} días × {formatCLP(defaults.amount)} · se puede cambiar en cada recarga</p>
      </div>
      {missing ? (
        <p className="mt-3 rounded-xl border border-amber/30 bg-amber/10 px-3.5 py-2.5 text-[13px] text-amber-light">
          Para registrar recargas falta aplicar el SQL de avisos en Supabase (archivo 20261224120000_avisos.sql).
        </p>
      ) : (
        <ul className="mt-3 grid gap-3 lg:grid-cols-2">
          {cabins.map((c) => {
            const s = tvStatus(c.id, recharges, today)
            const l = tvLabel(s)
            const mine = recharges.filter((r) => r.cabin_id === c.id).sort((a, b) => b.recharged_on.localeCompare(a.recharged_on) || b.created_at.localeCompare(a.created_at))
            const open = form?.cabinId === c.id
            return (
              <li key={c.id} className="rounded-xl bg-ink/60 p-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold">{c.name}</p>
                    <span className={`mt-1 inline-block rounded-full px-2.5 py-0.5 text-xs font-bold ${TONE[l.tone]}`}>{l.text}</span>
                    {s.lastDay && (
                      <p className="mt-1.5 text-xs text-muted">
                        {s.daysLeft! > 0 ? `Señal hasta el ${formatDate(s.lastDay)}` : `Sin señal desde el ${formatDate(s.expiry!)}`}
                        {s.last ? ` · última recarga ${formatDate(s.last.recharged_on)} (${s.last.days} días, ${formatCLP(s.last.amount)})` : ''}
                      </p>
                    )}
                  </div>
                  {!open && (
                    <button type="button" onClick={() => setForm({ cabinId: c.id })} className={`${cls.btnSm} shrink-0`}>Recargué</button>
                  )}
                </div>
                {warnings[c.id] && <p className="mt-2.5 rounded-lg border border-[#E6837A]/35 bg-[#3A1D1A] px-3 py-2 text-[13px] text-[#F9CFC9]">⚠ {warnings[c.id]}</p>}
                {open && <RechargeForm key={form.edit?.id ?? 'new'} cabinId={c.id} cabinName={c.name} edit={form.edit} defaults={defaults} today={today} onDone={() => setForm(null)} />}
                {mine.length > 0 && (
                  <div className="mt-2.5">
                    <button type="button" onClick={() => setHistory(history === c.id ? null : c.id)} className="text-xs text-muted underline underline-offset-2 hover:text-cream">
                      {history === c.id ? 'Ocultar recargas' : `Ver recargas (${mine.length})`}
                    </button>
                    {history === c.id && (
                      <ul className="mt-2 divide-y divide-cream/[0.05] text-[13px]">
                        {mine.slice(0, 12).map((r) => (
                          <li key={r.id}>
                            <button type="button" onClick={() => setForm({ cabinId: c.id, edit: r })} className="flex w-full items-center justify-between gap-3 py-2 text-left hover:text-cream">
                              <span className="text-sub">
                                {formatDate(r.recharged_on)}
                                {r.note ? ` · ${r.note}` : ''}
                              </span>
                              <span className="shrink-0 tabular-nums text-muted">{r.days} d · {formatCLP(r.amount)} ✎</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
      <p className="mt-3 text-xs leading-relaxed text-muted">
        Si recargas antes de que se acabe, los días se suman a los que quedaban. Te avisamos en la campana (y al celular) cuando la señal se acaba antes o durante una estadía.
      </p>
    </section>
  )
}
