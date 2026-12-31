'use client'

import { addDays, formatDate } from '@/lib/dates'
import { moveBlockCabinAction, moveBookingCabinAction } from '../actions'
import { useAdmin } from './admin-provider'
import type { Clash } from './clashes'
import { KIND_LABEL, type CalItem } from './model'
import { cls } from './ui'

/** Aviso arriba de Hoy y Calendario cuando dos estadías se cruzan, con el botón para mover una a la cabaña libre. */
export function ClashBanner({ clashes, names }: { clashes: Clash[]; names: Record<string, string> }) {
  const { cabins, run, openBlock } = useAdmin()
  if (!clashes.length) return null
  const cabinName = (id: string) => cabins.find((c) => c.id === id)?.name ?? 'otra cabaña'
  const label = (it: CalItem) => `${(it.bookingId && names[it.bookingId]) || it.label} · ${KIND_LABEL[it.kind]}`

  return (
    <section role="alert" className="mb-6 flex flex-col gap-3 rounded-2xl border border-[#E6837A]/50 bg-[#3A1D1A] p-4 md:p-5">
      <h2 className="text-[15px] font-semibold text-[#F9CFC9]">⚠ {clashes.length === 1 ? 'Hay dos reservas que se cruzan' : `Hay ${clashes.length} cruces de reservas`}</h2>
      <ul className="flex flex-col gap-3">
        {clashes.map((c) => (
          <li key={c.key} className="rounded-xl bg-ink/60 p-3.5 text-sm">
            <p className="font-semibold">{cabinName(c.cabinId)} · {formatDate(c.start)} → {formatDate(c.end)}</p>
            <p className="mt-1 text-[13px] text-sub">{label(c.a)} <span className="text-muted">y</span> {label(c.b)}</p>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              {c.move ? (
                <button
                  type="button"
                  onClick={() => {
                    const it = c.move!.item
                    const to = c.move!.toCabinId
                    if (!window.confirm(`¿Mover a ${label(it)} a ${cabinName(to)}? Avísale al huésped del cambio.`)) return
                    run(() => (it.bookingId ? moveBookingCabinAction(it.bookingId, to) : moveBlockCabinAction(it.blockId!, to)))
                  }}
                  className={cls.btnSm}
                >
                  Mover {(c.move.item.bookingId && names[c.move.item.bookingId]?.split(' ')[0]) || c.move.item.label.split(' ')[0]} a {cabinName(c.move.toCabinId)}
                </button>
              ) : c.freeCabinId ? (
                <>
                  <span className="text-[13px] text-[#F9CFC9]">{cabinName(c.freeCabinId)} está libre esas noches.</span>
                  <button type="button" onClick={() => openBlock({ cabinId: c.freeCabinId!, firstNight: c.start, lastNight: addDays(c.end, -1) })} className={cls.ghostSm}>
                    Registrar al huésped en {cabinName(c.freeCabinId)}
                  </button>
                </>
              ) : (
                <span className="text-[13px] text-[#F9CFC9]">No hay otra cabaña libre: habla con uno de los huéspedes.</span>
              )}
            </div>
            {!c.move && c.freeCabinId && <p className="mt-2 text-xs text-muted">Las dos vienen de Airbnb/Booking: ofrécele el cambio al huésped en la plataforma y ciérrale la otra cabaña con «Reserva».</p>}
          </li>
        ))}
      </ul>
    </section>
  )
}
