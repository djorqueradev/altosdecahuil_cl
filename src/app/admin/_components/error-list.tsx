'use client'

import { useState } from 'react'
import { IconAlert, IconCheck } from '@/components/icons'
import type { ErrorCategory, ErrorRow } from '@/lib/errors'
import { resolveAllErrorsAction, resolveErrorAction } from '../actions'
import { useAdmin } from './admin-provider'
import { cls } from './ui'

const TONE: Record<ErrorCategory, string> = {
  devolucion: 'bg-[#4A221E] text-[#F4B4AC]',
  pago: 'bg-[#4A221E] text-[#F4B4AC]',
  webhook: 'bg-[#4A221E] text-[#F4B4AC]',
  servidor: 'bg-[#4A221E] text-[#F4B4AC]',
  sincronizacion: 'bg-amber/15 text-amber-light',
  correo: 'bg-amber/15 text-amber-light',
  cron: 'bg-amber/15 text-amber-light',
  notificacion: 'bg-surface-2 text-sub',
}

/** Qué hacer con cada tipo de error. */
const HINT: Record<ErrorCategory, string> = {
  devolucion: 'Devuelve el monto a mano desde PayPal o Mercado Pago. Si dice «saldo insuficiente», deja saldo en PayPal (no retires todo al banco) o devuelve desde tu cuenta.',
  pago: 'Revisa la reserva: si el huésped no alcanzó a pagar, mándale de nuevo el link de pago. Si pagó, confirma que quedó registrado.',
  webhook: 'Mercado Pago vuelve a avisar solo. Si se repite, revisa que la reserva haya quedado confirmada.',
  sincronizacion: 'Revisa el enlace iCal en «Booking / Airbnb». Se marca como revisado solo cuando el canal vuelve a leerse bien.',
  correo: 'Revisa la clave y el dominio en Resend, o que el correo del huésped esté bien escrito.',
  notificacion: 'Vuelve a activar las notificaciones en ese teléfono (Ajustes → Notificaciones).',
  cron: 'Se vuelve a intentar cada minuto. Si se repite, copia el detalle y mándamelo.',
  servidor: 'Error inesperado del sitio. Copia el detalle y mándamelo para revisarlo.',
}

function when(iso: string) {
  const d = new Date(iso)
  const min = Math.round((Date.now() - d.getTime()) / 60000)
  if (min < 1) return 'recién'
  if (min < 60) return `hace ${min} min`
  if (min < 24 * 60) return `hace ${Math.round(min / 60)} h`
  return d.toLocaleString('es-CL', { timeZone: 'America/Santiago', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
}

export function ErrorList({ rows, showResolveAll }: { rows: ErrorRow[]; showResolveAll: boolean }) {
  const { run, toast } = useAdmin()
  const [open, setOpen] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  if (!rows.length) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-2xl bg-surface px-6 py-14 text-center">
        <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#1F3A2A] text-[#9FD8B0]"><IconCheck size={22} strokeWidth={2.4} /></span>
        <p className="font-semibold">Todo en orden</p>
        <p className="max-w-sm text-sm text-muted">No hay errores para revisar. Si algo falla (una devolución, un pago, un correo…), aparecerá aquí con su detalle.</p>
      </div>
    )
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text)
      toast('Detalle copiado')
    } catch {
      window.prompt('Copia el detalle:', text)
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {showResolveAll && (
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            await run(resolveAllErrorsAction)
            setBusy(false)
          }}
          className={`${cls.ghostSm} self-end`}
        >
          Marcar todos como revisados
        </button>
      )}
      <ul className="flex flex-col gap-2.5">
        {rows.map((r) => {
          const isOpen = open === r.id
          const ctx = (r.context ?? {}) as Record<string, unknown>
          const code = typeof ctx.reserva === 'string' ? ctx.reserva : null
          const full = `${r.title} — ${r.message ?? ''}\n${new Date(r.last_seen_at).toISOString()}${r.count > 1 ? ` (${r.count} veces)` : ''}\n\n${r.detail ?? ''}`
          return (
            <li key={r.id} className={`overflow-hidden rounded-2xl border ${r.resolved_at ? 'border-cream/[0.05] opacity-60' : 'border-cream/[0.08]'} bg-surface`}>
              <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : r.id)} className="flex w-full items-start gap-3 px-4 py-3.5 text-left transition-colors hover:bg-cream/[0.03]">
                <span className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${TONE[r.category]}`}>
                  <IconAlert size={18} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-[15px] font-bold">{r.title}</span>
                    {r.count > 1 && <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-bold tabular-nums text-sub">×{r.count}</span>}
                    {code && <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-bold text-amber">{code}</span>}
                    {r.resolved_at && <span className="rounded-full bg-[#1F3A2A] px-2 py-0.5 text-[11px] font-bold text-[#9FD8B0]">{r.resolved_by === 'auto' ? 'Se resolvió solo' : 'Revisado'}</span>}
                  </span>
                  <span className={`mt-1 block text-[13px] leading-snug text-sub ${isOpen ? '' : 'line-clamp-2'}`}>{r.message}</span>
                  <span className="mt-1 block text-xs text-muted">
                    {when(r.last_seen_at)}
                    {r.count > 1 ? ` · la primera vez ${when(r.created_at)}` : ''}
                  </span>
                </span>
                <span aria-hidden="true" className={`mt-2 shrink-0 text-muted transition-transform ${isOpen ? 'rotate-90' : ''}`}>›</span>
              </button>
              {isOpen && (
                <div className="flex flex-col gap-3 border-t border-cream/[0.06] px-4 pb-4 pt-3">
                  <p className="rounded-xl bg-ink px-3.5 py-2.5 text-[13px] leading-relaxed text-sub">
                    <span className="font-semibold text-cream">Qué hacer: </span>
                    {HINT[r.category]}
                  </p>
                  <div>
                    <p className="mb-1.5 text-[11px] font-bold uppercase tracking-[2px] text-muted">Log</p>
                    <pre className="max-h-[360px] overflow-auto whitespace-pre-wrap break-words rounded-xl bg-[#0B0A09] p-3.5 font-mono text-[11.5px] leading-relaxed text-cream/85">{r.detail || r.message}</pre>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => copy(full)} className={cls.ghostSm}>Copiar detalle</button>
                    {r.resolved_at ? (
                      <button type="button" disabled={busy} onClick={async () => { setBusy(true); await run(() => resolveErrorAction(r.id, false)); setBusy(false) }} className={cls.ghostSm}>Reabrir</button>
                    ) : (
                      <button type="button" disabled={busy} onClick={async () => { setBusy(true); await run(() => resolveErrorAction(r.id)); setBusy(false); setOpen(null) }} className={cls.btnSm}>Marcar como revisado</button>
                    )}
                  </div>
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
