'use client'

import Link from 'next/link'
import { useMemo, useState } from 'react'
import { IconBroom, IconChevronLeft, IconChevronRight, IconClose } from '@/components/icons'
import { addDays, addMonths, diffDays, formatDate, formatMonth, startOfMonth, weekdayMondayFirst } from '@/lib/dates'
import { formatCLP } from '@/lib/money'
import { nightPrice, type Rate } from '@/lib/pricing'
import { openDatesAction } from '../actions'
import { useAdmin } from './admin-provider'
import { chileNowMinutes, cleaningMarks, type Cleaning } from './cleaning'
import { KIND_BAR, KIND_LABEL, type AdminBooking, type CabinLite, type CalItem, type ItemKind } from './model'
import { cls } from './ui'

const WEEKDAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']

type Props = {
  month: string // YYYY-MM-01
  today: string
  view: string // 'todas' | slug de cabaña
  items: CalItem[]
  bookings: AdminBooking[]
  rates: Rate[]
  /** Marcas de "limpia" hechas en el panel. */
  cleanings?: Cleaning[]
}

type Sel = { cabinId: string; a: string; b?: string }

const shortName = (n: string) => n.replace(/^Caba(ñ|n)a\s*/i, 'C')

export function MonthCalendar({ month, today, view, items, bookings, rates, cleanings = [] }: Props) {
  const { cabins, times, openBooking, openItem, openNewBooking, openBlock, run } = useAdmin()
  const [nowMin] = useState(() => chileNowMinutes())
  const marks = useMemo(() => cleaningMarks(items, cleanings, today, nowMin, times.checkIn), [items, cleanings, today, nowMin, times.checkIn])
  const nightsOf = (a: string, b: string) => {
    const n = diffDays(a, b)
    return `${n} ${n === 1 ? 'noche' : 'noches'}`
  }
  const [sel, setSel] = useState<Sel | null>(null)
  const [hidden, setHidden] = useState<ItemKind[]>([])

  const single = view !== 'todas'
  const lanes: CabinLite[] = single ? cabins.filter((c) => c.slug === view) : cabins
  const bookingById = useMemo(() => Object.fromEntries(bookings.map((b) => [b.id, b])), [bookings])

  const weeks = useMemo(() => {
    const first = month
    const gridStart = addDays(first, -weekdayMondayFirst(first))
    const last = addDays(addMonths(first, 1), -1)
    const gridEnd = addDays(last, 6 - weekdayMondayFirst(last))
    const out: string[][] = []
    for (let d = gridStart; d <= gridEnd; d = addDays(d, 7)) out.push(Array.from({ length: 7 }, (_, i) => addDays(d, i)))
    return out
  }, [month])

  const visibleItems = items.filter((i) => !hidden.includes(i.kind))
  const inMonth = (d: string) => d.slice(0, 7) === month.slice(0, 7)
  const qs = (m: string, v: string) => `/admin/calendario?mes=${m.slice(0, 7)}&vista=${v}`

  function clickDay(cabinId: string, d: string) {
    if (d < today) return
    setSel((s) => {
      if (!s || s.cabinId !== cabinId || s.b) return { cabinId, a: d }
      if (d < s.a) return { cabinId, a: d }
      return { ...s, b: d }
    })
  }
  const selFirst = sel?.a
  const selLast = sel ? sel.b ?? sel.a : undefined
  const selNights = sel ? diffDays(sel.a, selLast!) + 1 : 0
  const selCabin = sel ? cabins.find((c) => c.id === sel.cabinId) : undefined
  const selEnd = selLast ? addDays(selLast, 1) : undefined
  const selClosed = !!sel && items.some((it) => it.cabinId === sel.cabinId && (it.kind === 'block' || it.kind === 'closed') && it.start < selEnd! && it.end > selFirst!)

  // Ocupación del mes por cabaña
  const monthEnd = addMonths(month, 1)
  const monthDays = diffDays(month, monthEnd)
  const occ = lanes.map((c) => {
    let n = 0
    for (const it of items) {
      if (it.cabinId !== c.id || it.kind === 'pending' || it.kind === 'block' || it.kind === 'closed') continue
      const s = it.start > month ? it.start : month
      const e = it.end < monthEnd ? it.end : monthEnd
      n += Math.max(0, diffDays(s, e))
    }
    return { cabin: c, nights: n, pct: Math.round((n / monthDays) * 100) }
  })

  return (
    <div className="flex flex-col gap-4">
      {/* Barra de herramientas */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Link href={qs(addMonths(month, -1), view)} aria-label="Mes anterior" className="fx-ghost flex h-10 w-10 items-center justify-center rounded-full border border-cream/15 text-cream"><IconChevronLeft size={20} strokeWidth={2.2} /></Link>
          <h2 className="min-w-[180px] text-center text-xl font-semibold">{formatMonth(month)}</h2>
          <Link href={qs(addMonths(month, 1), view)} aria-label="Mes siguiente" className="fx-ghost flex h-10 w-10 items-center justify-center rounded-full border border-cream/15 text-cream"><IconChevronRight size={20} strokeWidth={2.2} /></Link>
          {month !== startOfMonth(today) && <Link href={qs(startOfMonth(today), view)} className={cls.ghost}>Hoy</Link>}
        </div>
        <div role="tablist" aria-label="Vista" className="flex gap-1 rounded-xl bg-surface p-1">
          {[{ v: 'todas', label: 'Ambas cabañas' }, ...cabins.map((c) => ({ v: c.slug, label: c.name }))].map((o) => (
            <Link
              key={o.v}
              href={qs(month, o.v)}
              role="tab"
              aria-selected={view === o.v}
              className={`flex min-h-9 items-center rounded-[9px] px-3.5 text-[13px] font-semibold transition-colors ${view === o.v ? 'bg-amber text-amber-ink' : 'text-sub hover:bg-surface-2 hover:text-cream'}`}
            >
              {o.label}
            </Link>
          ))}
        </div>
      </div>

      {/* Ocupación del mes */}
      <div className={`grid gap-2 ${occ.length > 1 ? 'grid-cols-2' : 'grid-cols-1'} sm:flex sm:flex-wrap`}>
        {occ.map((o) => (
          <div key={o.cabin.id} className="flex flex-col gap-1.5 rounded-xl bg-surface px-3.5 py-2.5 text-[13px] sm:flex-row sm:items-center sm:gap-3">
            <span className="flex items-baseline justify-between gap-2">
              <span className="font-semibold">{o.cabin.name}</span>
              <span className="tabular-nums text-sub sm:hidden">{o.pct}%</span>
            </span>
            <span className="h-1.5 w-full overflow-hidden rounded-full bg-surface-2 sm:w-24"><span className="block h-full rounded-full bg-amber" style={{ width: `${Math.min(100, o.pct)}%` }} /></span>
            <span className="text-xs tabular-nums text-muted sm:text-[13px] sm:text-sub"><span className="hidden sm:inline">{o.pct}% · </span>{o.nights} {o.nights === 1 ? 'noche' : 'noches'}</span>
          </div>
        ))}
      </div>

      {/* Calendario */}
      <div className="overflow-hidden rounded-2xl border border-cream/[0.06] bg-surface">
        <div className={`grid border-b border-cream/[0.06] bg-[#191613] ${single ? 'grid-cols-7' : 'grid-cols-[36px_repeat(7,minmax(0,1fr))] md:grid-cols-[52px_repeat(7,minmax(0,1fr))]'}`}>
          {!single && <span />}
          {WEEKDAYS.map((w, i) => (
            <span key={w} className={`py-2.5 text-center text-[11px] font-semibold uppercase tracking-[1px] ${i >= 5 ? 'text-amber/80' : 'text-muted'}`}>{w}</span>
          ))}
        </div>

        {weeks.map((week) => {
          const ws = week[0]
          const we = addDays(ws, 7)
          return (
            <div key={ws} className="border-b border-cream/[0.06] last:border-b-0">
              {/* Números de día */}
              <div className={`grid ${single ? 'grid-cols-7' : 'grid-cols-[36px_repeat(7,minmax(0,1fr))] md:grid-cols-[52px_repeat(7,minmax(0,1fr))]'}`}>
                {!single && <span />}
                {week.map((d, i) => (
                  <div key={d} className={`flex h-9 items-center justify-between px-1.5 md:px-2 ${d === today ? 'bg-amber/[0.05]' : i >= 5 && d >= today ? 'bg-cream/[0.025]' : ''} ${inMonth(d) ? '' : 'opacity-35'}`}>
                    <span className={`flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-[12px] font-semibold tabular-nums md:text-[13px] ${d === today ? 'bg-amber text-amber-ink' : d < today ? 'text-muted' : 'text-cream'}`}>
                      {Number(d.slice(8))}
                    </span>
                  </div>
                ))}
              </div>

              {/* Un carril por cabaña */}
              {lanes.map((c) => {
                // Cada casilla es una noche: la barra cubre las noches (de la llegada a la noche antes de la salida).
                const laneItems = visibleItems
                  .filter((it) => it.cabinId === c.id && it.start < we && it.end > ws)
                  .sort((x, y) => (x.start < y.start ? -1 : 1))
                const laneMarks = marks.filter((m) => m.cabinId === c.id && m.date >= ws && m.date < we && m.state !== 'done')
                const markDays = new Set(laneMarks.map((m) => m.date))
                const rowsEnd: number[] = []
                const placed = laneItems.map((it) => {
                  const s = it.start < ws ? 1 : 2 * diffDays(ws, it.start) + 1
                  const e = it.end > we ? 15 : 2 * diffDays(ws, it.end) + 1
                  let row = rowsEnd.findIndex((end) => end <= s)
                  if (row === -1) {
                    row = rowsEnd.length
                    rowsEnd.push(e)
                  } else rowsEnd[row] = e
                  return { it, s, e, row, contL: it.start < ws, contR: it.end > we }
                })
                const rows = Math.max(1, rowsEnd.length)
                return (
                  <div key={c.id} className={`grid ${single ? 'grid-cols-1' : 'grid-cols-[36px_minmax(0,1fr)] md:grid-cols-[52px_minmax(0,1fr)]'} ${!single && c !== lanes[lanes.length - 1] ? '' : 'pb-1'}`}>
                    {!single && (
                      <span title={c.name} className="flex items-center justify-center border-r border-cream/[0.04]">
                        <span className="rounded-md bg-surface-2 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.5px] text-sub md:text-[11px]">{shortName(c.name)}</span>
                      </span>
                    )}
                    <div
                      className="relative grid"
                      style={{
                        gridTemplateColumns: 'repeat(14, minmax(0, 1fr))',
                        gridTemplateRows: single ? `repeat(${rows}, 34px) minmax(48px, 1fr)` : `repeat(${rows}, 34px)`,
                        minHeight: single ? 100 : 38,
                      }}
                    >
                      {/* Fondo: un botón por día (seleccionar noches) */}
                      {week.map((d, i) => {
                        const selected = sel && sel.cabinId === c.id && d >= selFirst! && d <= selLast!
                        const occupied = laneItems.some((it) => it.kind !== 'pending' && d >= it.start && d < it.end)
                        const price = single && !occupied ? nightPrice(c, d, rates) : 0
                        const past = d < today
                        return (
                          <button
                            key={d}
                            type="button"
                            disabled={past}
                            onClick={() => clickDay(c.id, d)}
                            aria-label={`${c.name}, ${formatDate(d)}${price ? `, ${formatCLP(price)}` : ''}`}
                            aria-pressed={!!selected}
                            className={`relative border-r border-cream/[0.04] transition-colors last:border-r-0 ${past ? 'cursor-default bg-black/[0.12]' : 'hover:bg-cream/[0.05]'} ${d === today ? 'bg-amber/[0.05]' : i >= 5 && !past ? 'bg-cream/[0.025]' : ''} ${selected ? '!bg-amber/20 ring-1 ring-inset ring-amber/60' : ''} ${inMonth(d) ? '' : 'opacity-50'}`}
                            style={{ gridColumn: `${2 * i + 1} / span 2`, gridRow: '1 / -1' }}
                          >
                            {single && price > 0 && !past && (
                              <span className="absolute bottom-1.5 right-1.5 text-[10px] font-medium tabular-nums text-muted/80 md:right-2 md:text-[11px]">{formatCLP(price)}</span>
                            )}
                          </button>
                        )
                      })}
                      {/* Barras */}
                      {placed.map(({ it, s, e, row, contL, contR }) => {
                        const past = it.end <= today
                        return (
                          <button
                            key={it.key + ws}
                            type="button"
                            onClick={() => (it.bookingId && bookingById[it.bookingId] ? openBooking(bookingById[it.bookingId]) : openItem(it, c.name))}
                            title={`${it.label} · ${KIND_LABEL[it.kind]} · llega ${formatDate(it.start)} desde ${times.checkIn} → sale ${formatDate(it.end)} hasta ${times.checkOut} · ${nightsOf(it.start, it.end)}`}
                            className={`fx-bar relative z-10 my-1 flex min-w-0 items-center overflow-hidden px-1.5 text-left text-[11px] font-semibold leading-none shadow-[0_1px_2px_rgba(0,0,0,.35)] md:px-2.5 md:text-[12.5px] ${!contL && markDays.has(it.start) ? '!pl-6 md:!pl-7' : ''} ${KIND_BAR[it.kind]} ${contL ? 'rounded-l-none' : 'rounded-l-md'} ${contR ? 'rounded-r-none' : 'rounded-r-md'} ${past ? 'opacity-50' : ''}`}
                            style={{ gridColumn: `${s} / ${e}`, gridRow: row + 1 }}
                          >
                            {e - s >= 2 && (
                              <>
                                <span className="truncate md:hidden">{it.label.split(' ')[0]}</span>
                                <span className="hidden truncate md:inline">
                                  {it.label}
                                  {!contL && !contR && e - s >= 6 && it.kind !== 'block' && it.kind !== 'closed' ? ` · ${nightsOf(it.start, it.end)}` : ''}
                                </span>
                              </>
                            )}
                          </button>
                        )
                      })}
                      {/* Limpieza: en el día de salida (pendiente = ya salió y nadie ha llegado; programada = salida futura) */}
                      {laneMarks.map((m) => {
                        const i = diffDays(ws, m.date)
                        const label =
                          m.state === 'pending'
                            ? `Pendiente de limpieza (salieron el ${formatDate(m.date)} a las ${times.checkOut})`
                            : `Limpieza: salen el ${formatDate(m.date)} a las ${times.checkOut}${m.turnover ? ` y llega ${m.nextLabel ?? 'otra reserva'} a las ${times.checkIn}` : ''}`
                        return (
                          <span
                            key={`clean-${m.date}`}
                            title={label}
                            aria-label={label}
                            className={`pointer-events-none relative z-20 ml-0.5 mt-[8px] flex h-[18px] w-[18px] items-center justify-center self-start justify-self-start rounded-full md:ml-1 ${
                              m.state === 'pending' ? 'bg-amber text-amber-ink' : m.turnover ? 'bg-[#2A241E] text-amber ring-1 ring-amber/70' : 'bg-[#2A241E] text-sub ring-1 ring-cream/25'
                            }`}
                            style={{ gridColumn: `${2 * i + 1} / span 2`, gridRow: '1 / 2' }}
                          >
                            <IconBroom size={12} strokeWidth={2} />
                          </span>
                        )
                      })}
                    </div>
                  </div>
                )
              })}
            </div>
          )
        })}
      </div>

      {/* Leyenda / filtros */}
      <div className="-mx-4 flex items-center gap-2 overflow-x-auto px-4 pb-1 text-[12px] [scrollbar-width:none] md:mx-0 md:flex-wrap md:overflow-visible md:px-0">
        <span className="mr-1 shrink-0 text-muted">Mostrar:</span>
        {(Object.keys(KIND_LABEL) as ItemKind[]).map((k) => {
          const off = hidden.includes(k)
          return (
            <button
              key={k}
              type="button"
              aria-pressed={!off}
              onClick={() => setHidden((h) => (off ? h.filter((x) => x !== k) : [...h, k]))}
              className={`flex min-h-8 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border px-3 font-semibold transition-opacity ${off ? 'border-cream/10 opacity-45' : 'border-cream/15'}`}
            >
              <span aria-hidden="true" className={`h-3 w-3 rounded ${KIND_BAR[k]}`} />
              {KIND_LABEL[k]}
            </button>
          )
        })}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12px] text-sub">
        <span className="flex items-center gap-1.5"><span className="flex h-[18px] w-[18px] items-center justify-center rounded-full bg-amber text-amber-ink"><IconBroom size={12} strokeWidth={2} /></span>Pendiente de limpieza</span>
        <span className="flex items-center gap-1.5"><span className="flex h-[18px] w-[18px] items-center justify-center rounded-full bg-[#2A241E] text-amber ring-1 ring-amber/70"><IconBroom size={12} strokeWidth={2} /></span>Cambio de huésped ({times.checkOut}–{times.checkIn})</span>
        <span className="flex items-center gap-1.5"><span className="flex h-[18px] w-[18px] items-center justify-center rounded-full bg-[#2A241E] text-sub ring-1 ring-cream/25"><IconBroom size={12} strokeWidth={2} /></span>Salida programada</span>
      </div>
      <p className="text-xs leading-relaxed text-muted">Cada casilla es una noche: una reserva del 12 al 15 ocupa el 12, 13 y 14 (llega desde las {times.checkIn}, sale el 15 hasta las {times.checkOut}). Toca un día para empezar a seleccionar noches y luego el último día: podrás crear una reserva, bloquear o abrir fechas cerradas. Toca una barra para ver el detalle.</p>

      {/* Barra de acción de la selección */}
      {sel && selCabin && (
        <div className="fixed inset-x-3 bottom-[76px] z-50 md:inset-x-auto md:bottom-6 md:left-1/2 md:w-[620px] md:-translate-x-1/2">
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-amber/30 bg-[#211C17] p-3 pl-4 shadow-[0_20px_50px_rgba(0,0,0,.55)] [animation:toast-in_.25s_ease_both]">
            <div className="min-w-0 flex-1 text-sm">
              <p className="font-semibold">{selCabin.name} · {selNights} {selNights === 1 ? 'noche' : 'noches'}</p>
              <p className="truncate text-xs text-muted">
                llega {formatDate(selFirst!)} desde {times.checkIn} → sale {formatDate(addDays(selLast!, 1))} hasta {times.checkOut}
                {!sel.b && ' · toca el último día para extender'}
              </p>
            </div>
            <button type="button" onClick={() => { openNewBooking({ cabinId: sel.cabinId, checkIn: selFirst, checkOut: addDays(selLast!, 1) }); setSel(null) }} className={cls.btnSm}>Nueva reserva</button>
            <button type="button" onClick={() => { openBlock({ cabinId: sel.cabinId, firstNight: selFirst, lastNight: selLast }); setSel(null) }} className={cls.ghostSm}>Bloquear</button>
            {selClosed && (
              <button
                type="button"
                onClick={async () => {
                  if (!window.confirm(`¿Abrir ${selNights} ${selNights === 1 ? 'noche' : 'noches'} en ${selCabin.name}? Quedarán disponibles en la web, Booking y Airbnb.`)) return
                  const r = await run(() => openDatesAction(sel.cabinId, selFirst!, selLast!))
                  if (r.ok) setSel(null)
                }}
                className={cls.ghostSm}
              >
                Abrir fechas
              </button>
            )}
            <button type="button" aria-label="Quitar selección" onClick={() => setSel(null)} className="flex h-8 w-8 items-center justify-center rounded-full text-muted hover:bg-surface-2 hover:text-cream"><IconClose size={16} /></button>
          </div>
        </div>
      )}
    </div>
  )
}
