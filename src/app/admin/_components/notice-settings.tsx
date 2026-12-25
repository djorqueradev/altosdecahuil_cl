'use client'

import { useState } from 'react'
import { saveNoticeSettingsAction } from '../actions'
import { useAdmin } from './admin-provider'
import { cls } from './ui'

const toInt = (v: string) => Math.max(0, Math.round(Number(v.replace(/[^\d]/g, '')) || 0))

/** Configuración → Avisos: con cuántos días avisar las llegadas, a qué hora, y la recarga de DIRECTV por defecto. */
export function NoticeSettings({ initial }: { initial: { noticeDays: number; noticeHour: number; tvDays: number; tvAmount: number } }) {
  const { run } = useAdmin()
  const [v, setV] = useState(initial)
  const [busy, setBusy] = useState(false)
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        setBusy(true)
        await run(() => saveNoticeSettingsAction(v))
        setBusy(false)
      }}
      className="flex flex-col gap-4"
    >
      <div className="grid gap-4 md:grid-cols-2">
        <label className={cls.label}>
          Avisar las llegadas con
          <select value={v.noticeDays} onChange={(e) => setV({ ...v, noticeDays: Number(e.target.value) })} className={cls.input}>
            <option value={0}>Solo el mismo día</option>
            {[1, 2, 3, 4, 5, 7].map((n) => (
              <option key={n} value={n}>{n} {n === 1 ? 'día' : 'días'} de anticipación</option>
            ))}
          </select>
          <span className="text-xs font-normal text-muted">Reservas web, manuales, por fuera, Airbnb y Booking. Llega un aviso al entrar en ese plazo y otro el mismo día.</span>
        </label>
        <label className={cls.label}>
          Hora de los avisos al celular
          <select value={v.noticeHour} onChange={(e) => setV({ ...v, noticeHour: Number(e.target.value) })} className={cls.input}>
            {Array.from({ length: 17 }, (_, i) => i + 6).map((h) => (
              <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>
            ))}
          </select>
          <span className="text-xs font-normal text-muted">Si alguien reserva para pronto después de esa hora, el aviso llega al tiro.</span>
        </label>
        <label className={cls.label}>
          DIRECTV: días por recarga
          <input inputMode="numeric" value={v.tvDays || ''} onChange={(e) => setV({ ...v, tvDays: toInt(e.target.value) })} className={cls.input} />
        </label>
        <label className={cls.label}>
          DIRECTV: monto por recarga
          <input inputMode="numeric" value={v.tvAmount ? v.tvAmount.toLocaleString('es-CL') : ''} onChange={(e) => setV({ ...v, tvAmount: toInt(e.target.value) })} placeholder="$" className={cls.input} />
          <span className="text-xs font-normal text-muted">Es lo que aparece prellenado al registrar una recarga en Hoy.</span>
        </label>
      </div>
      <button type="submit" disabled={busy || !v.tvDays} className={`${cls.btnSm} self-start`}>{busy ? 'Guardando…' : 'Guardar avisos'}</button>
    </form>
  )
}
