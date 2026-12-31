'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useRef, useState, useTransition } from 'react'
import { IconBroom, IconCalendar, IconChevronLeft, IconChevronRight, IconClose, IconList } from '@/components/icons'
import { addDays, addMonths, diffDays, formatDate, formatDateShort, formatMonth, startOfMonth, weekdayMondayFirst } from '@/lib/dates'
import { formatCLP } from '@/lib/money'
import { nightPrice, rateFor, type Rate } from '@/lib/pricing'
import { openDatesAction, setNightPriceAction } from '../actions'
import { useAdmin } from './admin-provider'
import { chileNowMinutes, cleaningMarks, type Cleaning } from './cleaning'
import { withoutRepeatedClosures } from './closures'
import { KIND_BAR, KIND_LABEL, paymentState, type AdminBooking, type CabinLite, type CalItem, type ItemKind } from './model'
import { cls } from './ui'
import Link from 'next/link'
import { tvPeriods, type TvRecharge } from '@/lib/tv'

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
  /** Reserva a abrir al cargar (enlace desde el calendario del teléfono). */
  openId?: string
  /** Recargas de DIRECTV (para la línea de días con señal). */
  tv?: TvRecharge[]
}

type Mode = 'mes' | 'lista'
const STAY_KINDS: ItemKind[] = ['direct', 'manual', 'offline', 'booking', 'airbnb']
const WEEKDAY_SHORT = ['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom']

function readPref<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key)
    return v ? (JSON.parse(v) as T) : fallback
  } catch {
    return fallback
  }
}
function writePref(key: string, v: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(v))
  } catch {}
}

type Sel = { cabinId: string; a: string; b?: string }

const shortName = (n: string) => n.replace(/^Caba(ñ|n)a\s*/i, 'C')

export function MonthCalendar({ month, today, view, items, bookings, rates, cleanings = [], openId, tv = [] }: Props) {
  const { cabins, times, openBooking, openItem, openNewBooking, openBlock, run } = useAdmin()
  const [nowMin] = useState(() => chileNowMinutes())
  const marks = useMemo(() => cleaningMarks(items, cleanings, today, nowMin, times.checkIn), [items, cleanings, today, nowMin, times.checkIn])
  const nightsOf = (a: string, b: string) => {
    const n = diffDays(a, b)
    return `${n} ${n === 1 ? 'noche' : 'noches'}`
  }
  const [sel, setSel] = useState<Sel | null>(null)
  const [priceOpen, setPriceOpen] = useState(false)
  const [hidden, setHiddenState] = useState<ItemKind[]>([])
  const [mode, setModeState] = useState<Mode>('mes')
  const [showTv, setShowTvState] = useState(true)
  const router = useRouter()
  const [navigating, startNav] = useTransition()

  // Preferencias de este dispositivo (filtros y vista)
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- leer las preferencias guardadas al montar
    setHiddenState(readPref<ItemKind[]>('cal-hidden', []))
    setModeState(readPref<Mode>('cal-mode', 'mes'))
    setShowTvState(readPref<boolean>('cal-tv', true))
  }, [])
  const setShowTv = (v: boolean) => {
    setShowTvState(v)
    writePref('cal-tv', v)
  }
  const setHidden = (fn: (h: ItemKind[]) => ItemKind[]) =>
    setHiddenState((h) => {
      const n = fn(h)
      writePref('cal-hidden', n)
      return n
    })
  const setMode = (m: Mode) => {
    setModeState(m)
    writePref('cal-mode', m)
  }

  const single = view !== 'todas'
  const lanes: CabinLite[] = single ? cabins.filter((c) => c.slug === view) : cabins
  const bookingById = useMemo(() => Object.fromEntries(bookings.map((b) => [b.id, b])), [bookings])
  // DIRECTV: tramos con señal por cabaña (solo cabañas con recargas registradas)
  const tvLanes = useMemo(
    () =>
      lanes
        .map((c) => {
          const periods = tvPeriods(c.id, tv)
          // Noches con huéspedes sin señal (desde hoy): hay que recargar
          const covered = (d: string) => periods.some((p) => d >= p.start && d < p.end)
          const gaps = new Set<string>()
          if (periods.length)
            for (const it of items) {
              if (it.cabinId !== c.id || !STAY_KINDS.includes(it.kind)) continue
              for (let d = it.start > today ? it.start : today; d < it.end; d = addDays(d, 1)) if (!covered(d)) gaps.add(d)
            }
          return { cabin: c, periods, gaps }
        })
        .filter((l) => l.periods.length),
    [lanes, tv, items, today],
  )

  const weeks = useMemo(() => {
    const first = month
    const gridStart = addDays(first, -weekdayMondayFirst(first))
    const last = addDays(addMonths(first, 1), -1)
    const gridEnd = addDays(last, 6 - weekdayMondayFirst(last))
    const out: string[][] = []
    for (let d = gridStart; d <= gridEnd; d = addDays(d, 7)) out.push(Array.from({ length: 7 }, (_, i) => addDays(d, i)))
    return out
  }, [month])

  const shown = useMemo(() => withoutRepeatedClosures(items), [items])
  const visibleItems = shown.filter((i) => !hidden.includes(i.kind))
  const inMonth = (d: string) => d.slice(0, 7) === month.slice(0, 7)
  const qs = (m: string, v: string) => `/admin/calendario?mes=${m.slice(0, 7)}&vista=${v}`
  const prevMonth = addMonths(month, -1)
  const nextMonth = addMonths(month, 1)
  const go = (m: string, v = view) => {
    setSel(null)
    startNav(() => router.push(qs(m, v), { scroll: false }))
  }

  // Meses vecinos listos de antemano: cambiar de mes se siente instantáneo
  useEffect(() => {
    router.prefetch(qs(prevMonth, view))
    router.prefetch(qs(nextMonth, view))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month, view])

  // ← → en el teclado (computador)
  const goRef = useRef(go)
  goRef.current = go
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (e.altKey || e.metaKey || e.ctrlKey || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable || document.body.style.overflow === 'hidden') return
      if (e.key === 'ArrowLeft') goRef.current(prevMonth)
      else if (e.key === 'ArrowRight') goRef.current(nextMonth)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [prevMonth, nextMonth])

  // Deslizar el dedo a los lados (celular)
  const touch = useRef<{ x: number; y: number } | null>(null)
  const onTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0]
    touch.current = e.touches.length === 1 ? { x: t.clientX, y: t.clientY } : null
  }
  const onTouchEnd = (e: React.TouchEvent) => {
    const s = touch.current
    touch.current = null
    if (!s) return
    const t = e.changedTouches[0]
    const dx = t.clientX - s.x
    const dy = t.clientY - s.y
    if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.8) go(dx < 0 ? nextMonth : prevMonth)
  }

  // Abrir una reserva al llegar desde el calendario del teléfono (o desde un aviso)
  const opened = useRef<string | null>(null)
  const openAnyRef = useRef<((it: CalItem) => void) | null>(null)
  useEffect(() => {
    if (!openId || opened.current === openId) return
    const b = bookingById[openId]
    if (b) {
      opened.current = openId
      openBooking(b)
      return
    }
    const it = items.find((x) => x.key === openId || x.blockId === openId || x.eventId === openId)
    if (it) {
      opened.current = openId
      openAnyRef.current?.(it)
    }
  }, [openId, bookingById, openBooking, items])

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
  const selClosed = !!sel && items.some((it) => it.cabinId === sel.cabinId && (it.kind === 'block' || it.kind === 'offline' || it.kind === 'closed') && it.start < selEnd! && it.end > selFirst!)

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

  // Resumen del mes (solo las cabañas visibles)
  const laneIds = new Set(lanes.map((c) => c.id))
  const monthStays = items.filter((it) => laneIds.has(it.cabinId) && STAY_KINDS.includes(it.kind) && it.start < monthEnd && it.end > month)
  const arrivals = monthStays.filter((it) => it.start >= month).length
  let income = 0
  let toCollect = 0
  for (const b of bookings) {
    if (b.status !== 'confirmed' || b.source === 'airbnb' || b.source === 'booking' || !laneIds.has(b.cabin_id) || !(b.check_in < monthEnd && b.check_out > month)) continue
    const n = Math.max(1, diffDays(b.check_in, b.check_out))
    const s = b.check_in > month ? b.check_in : month
    const e = b.check_out < monthEnd ? b.check_out : monthEnd
    income += Math.round((b.total * diffDays(s, e)) / n)
    if (b.check_in >= month && b.check_in < monthEnd) toCollect += Math.max(0, b.total - b.amount_paid)
  }
  // Reservas por fuera y de Airbnb/Booking con datos puestos en el panel
  for (const it of monthStays) {
    if (!it.guest?.total) continue
    const n = Math.max(1, diffDays(it.start, it.end))
    const s = it.start > month ? it.start : month
    const e = it.end < monthEnd ? it.end : monthEnd
    income += Math.round((it.guest.total * diffDays(s, e)) / n)
    if (it.start >= month) toCollect += Math.max(0, it.guest.total - it.guest.paid)
  }

  // Vista lista: estadías y bloqueos del mes, en orden
  const listItems = visibleItems
    .filter((it) => it.kind !== 'closed' && laneIds.has(it.cabinId) && it.start < monthEnd && it.end > month) // los cierres de Airbnb/Booking solo se ven en la vista Mes
    .sort((a, b) => (a.start === b.start ? (a.cabinId < b.cabinId ? -1 : 1) : a.start < b.start ? -1 : 1))
  const cabinName = (id: string) => cabins.find((c) => c.id === id)?.name ?? ''
  const openAny = (it: CalItem) => (it.bookingId && bookingById[it.bookingId] ? openBooking(bookingById[it.bookingId]) : openItem(it, cabinName(it.cabinId)))
  openAnyRef.current = openAny

  return (
    <div className="flex flex-col gap-4">
      {/* Barra de herramientas */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => go(prevMonth)} aria-label="Mes anterior" className="fx-ghost flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-cream/15 text-cream"><IconChevronLeft size={20} strokeWidth={2.2} /></button>
          <h2 aria-live="polite" className={`min-w-0 flex-1 text-center text-xl font-semibold transition-opacity sm:min-w-[190px] sm:flex-none ${navigating ? 'opacity-50' : ''}`}>{formatMonth(month)}</h2>
          <button type="button" onClick={() => go(nextMonth)} aria-label="Mes siguiente" className="fx-ghost flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-cream/15 text-cream"><IconChevronRight size={20} strokeWidth={2.2} /></button>
          <button type="button" onClick={() => go(startOfMonth(today))} disabled={month === startOfMonth(today)} className={`${cls.ghost} shrink-0 disabled:pointer-events-none disabled:opacity-35`}>Hoy</button>
        </div>
        <div className="flex items-center justify-between gap-2">
          <div role="tablist" aria-label="Cabañas" className="flex min-w-0 gap-1 overflow-x-auto rounded-xl bg-surface p-1 [scrollbar-width:none]">
            {[{ v: 'todas', label: 'Ambas', long: 'Ambas cabañas' }, ...cabins.map((c) => ({ v: c.slug, label: c.name, long: c.name }))].map((o) => (
              <button
                key={o.v}
                type="button"
                onClick={() => go(month, o.v)}
                role="tab"
                aria-selected={view === o.v}
                className={`flex min-h-9 shrink-0 items-center whitespace-nowrap rounded-[9px] px-3 text-[13px] font-semibold transition-colors sm:px-3.5 ${view === o.v ? 'bg-amber text-amber-ink' : 'text-sub hover:bg-surface-2 hover:text-cream'}`}
              >
                <span className="sm:hidden">{o.label}</span>
                <span className="hidden sm:inline">{o.long}</span>
              </button>
            ))}
          </div>
          <div role="tablist" aria-label="Vista" className="flex shrink-0 gap-1 rounded-xl bg-surface p-1">
            {([['mes', 'Mes', IconCalendar], ['lista', 'Lista', IconList]] as const).map(([m, label, Icon]) => (
              <button
                key={m}
                type="button"
                role="tab"
                aria-selected={mode === m}
                aria-label={label}
                onClick={() => setMode(m)}
                className={`flex min-h-9 items-center gap-1.5 rounded-[9px] px-2.5 text-[13px] font-semibold transition-colors ${mode === m ? 'bg-surface-2 text-cream' : 'text-muted hover:text-cream'}`}
              >
                <Icon size={16} />
                <span className="hidden sm:inline">{label}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Resumen del mes */}
      <div className={`grid gap-2 ${occ.length > 1 ? 'grid-cols-2' : 'grid-cols-1'} lg:flex lg:flex-wrap`}>
        {occ.map((o) => (
          <div key={o.cabin.id} className="flex flex-col gap-1.5 rounded-xl bg-surface px-3.5 py-2.5 text-[13px] lg:flex-row lg:items-center lg:gap-3">
            <span className="flex items-baseline justify-between gap-2">
              <span className="font-semibold">{o.cabin.name}</span>
              <span className="tabular-nums text-sub lg:hidden">{o.pct}%</span>
            </span>
            <span className="h-1.5 w-full overflow-hidden rounded-full bg-surface-2 lg:w-24"><span className="block h-full rounded-full bg-amber" style={{ width: `${Math.min(100, o.pct)}%` }} /></span>
            <span className="text-xs tabular-nums text-muted lg:text-[13px] lg:text-sub"><span className="hidden lg:inline">{o.pct}% · </span>{o.nights} {o.nights === 1 ? 'noche' : 'noches'}</span>
          </div>
        ))}
        <div className={`flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl bg-surface px-3.5 py-2.5 text-[13px] ${occ.length > 1 ? 'col-span-2' : ''}`}>
          <span><b className="tabular-nums">{monthStays.length}</b> <span className="text-muted">{monthStays.length === 1 ? 'reserva' : 'reservas'} · {arrivals} {arrivals === 1 ? 'llegada' : 'llegadas'}</span></span>
          {income > 0 && <span title="Reservas web y manuales confirmadas, proporcional a las noches de este mes. Airbnb y Booking no informan el precio."><b className="tabular-nums">{formatCLP(income)}</b> <span className="text-muted">web + manual</span></span>}
          {toCollect > 0 && <span className="text-amber-light"><b className="tabular-nums">{formatCLP(toCollect)}</b> por cobrar</span>}
        </div>
      </div>

      {/* Calendario */}
      {mode === 'mes' && (
      <div onTouchStart={onTouchStart} onTouchEnd={onTouchEnd} className={`overflow-clip rounded-2xl border border-cream/[0.06] bg-surface transition-opacity ${navigating ? 'opacity-60' : ''}`}>
        <div className={`sticky top-[calc(65px+env(safe-area-inset-top))] z-30 grid border-b border-cream/[0.06] bg-[#191613] md:top-0 ${single ? 'grid-cols-7' : 'grid-cols-[36px_repeat(7,minmax(0,1fr))] md:grid-cols-[52px_repeat(7,minmax(0,1fr))]'}`}>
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
                  <div key={c.id} className={`grid ${single ? 'grid-cols-1' : 'grid-cols-[36px_minmax(0,1fr)] md:grid-cols-[52px_minmax(0,1fr)]'} ${c === lanes[0] ? '' : 'border-t border-cream/15'} ${c === lanes[lanes.length - 1] ? 'pb-1' : ''}`}>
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
                        const price = !occupied ? nightPrice(c, d, rates) : 0
                        const fromCal = price > 0 && rateFor(c.id, d, rates)?.source === 'calendario'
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
                            {price > 0 && !past && (
                              <span
                                className={`absolute bottom-1 right-1.5 text-[10px] tabular-nums md:right-2 md:text-[11px] ${single ? 'md:bottom-1.5' : 'hidden md:block'} ${fromCal ? 'font-bold text-amber' : 'font-medium text-muted/80'}`}
                              >
                                {formatCLP(price)}
                              </span>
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
                            title={`${c.name} · ${it.label} · ${KIND_LABEL[it.kind]} · llega ${formatDate(it.start)} desde ${times.checkIn} → sale ${formatDate(it.end)} hasta ${times.checkOut} · ${nightsOf(it.start, it.end)}`}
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
              {/* DIRECTV: días con señal y cuántos quedan */}
              {showTv && (tvLanes.length ? tvLanes.some((l) => l.periods[0].start < we || [...l.gaps].some((d) => d < we)) : ws === weeks[0][0]) && (
                <div className={`grid border-t border-dashed border-cream/[0.06] ${single ? 'grid-cols-1' : 'grid-cols-[36px_minmax(0,1fr)] md:grid-cols-[52px_minmax(0,1fr)]'}`}>
                  {!single && (
                    <span title="DIRECTV" className="grid content-center justify-items-center gap-[2px] border-r border-cream/[0.04] py-1" style={{ gridTemplateRows: `repeat(${Math.max(1, tvLanes.length)}, 20px)` }}>
                      {(tvLanes.length ? tvLanes.map((l) => `TV${shortName(l.cabin.name).replace(/^C/, '')}`) : ['TV']).map((t) => (
                        <span key={t} className="self-center rounded-md bg-[#16303D] px-1 py-0.5 text-[9px] font-bold uppercase leading-none tracking-[0.3px] text-[#9FD3EA] md:px-1.5 md:text-[10px]">{t}</span>
                      ))}
                    </span>
                  )}
                  <div
                    className="relative grid py-1"
                    style={{ gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gridTemplateRows: `repeat(${Math.max(1, tvLanes.length)}, 20px)`, rowGap: 2 }}
                  >
                    {tvLanes.length === 0 ? (
                      ws === weeks[0][0] ? (
                        <Link href="/admin#tv" className="col-span-7 flex items-center px-2 text-[11px] text-muted hover:text-cream">
                          DIRECTV: registra una recarga en Hoy para ver aquí los días que quedan →
                        </Link>
                      ) : null
                    ) : (
                      tvLanes.map((l, row) => (
                        <div key={l.cabin.id} className="contents">
                          {l.periods
                            .filter((p) => p.start < we && p.end > ws)
                            .map((p) => {
                              const a = p.start > ws ? p.start : ws
                              const b = p.end < we ? p.end : we
                              const contL = p.start < ws
                              const contR = p.end > we
                              return (
                                <Link
                                  key={p.start}
                                  href="/admin#tv"
                                  title={`DIRECTV ${l.cabin.name}: señal del ${formatDate(p.start)} al ${formatDate(addDays(p.end, -1))}`}
                                  className={`grid items-center bg-[#16303D] text-[10px] font-semibold tabular-nums text-[#9FD3EA] md:text-[11px] ${contL ? '' : 'rounded-l-md'} ${contR ? '' : 'rounded-r-md'} ${p.end <= today ? 'opacity-40' : ''}`}
                                  style={{ gridColumn: `${diffDays(ws, a) + 1} / ${diffDays(ws, b) + 1}`, gridRow: row + 1, gridTemplateColumns: `repeat(${diffDays(a, b)}, minmax(0, 1fr))` }}
                                >
                                  {Array.from({ length: diffDays(a, b) }, (_, k) => {
                                    const d = addDays(a, k)
                                    const left = diffDays(d, p.end)
                                    const first = k === 0 && !contL
                                    return (
                                      <span key={d} className={`flex min-w-0 items-center justify-center gap-1 truncate px-0.5 ${d < today ? 'text-[#9FD3EA]/50' : left <= 1 ? 'text-[#F9CFC9]' : left === 2 ? 'text-amber-light' : ''}`}>
                                        {first && <span className="hidden font-bold text-[#9FD3EA]/70 md:inline">{single ? 'DIRECTV' : `TV ${shortName(l.cabin.name)}`}</span>}
                                        {d >= today ? (
                                          <>
                                            <span className="md:hidden">{left}</span>
                                            <span className="hidden md:inline">{left === 1 ? 'último día' : `${left} días`}</span>
                                          </>
                                        ) : null}
                                      </span>
                                    )
                                  })}
                                </Link>
                              )
                            })}
                          {week.filter((d) => l.gaps.has(d)).map((d) => (
                            <Link
                              key={'gap' + d}
                              href="/admin#tv"
                              title={`${l.cabin.name}: hay huéspedes y DIRECTV no tiene señal el ${formatDate(d)}. Hay que recargar.`}
                              className="flex items-center justify-center rounded-md bg-[#4A1F1A] text-[10px] font-bold text-[#F9CFC9] ring-1 ring-inset ring-[#E6837A]/50 md:text-[11px]"
                              style={{ gridColumn: `${diffDays(ws, d) + 1} / span 1`, gridRow: row + 1 }}
                            >
                              <span className="md:hidden">!</span>
                              <span className="hidden md:inline">sin señal</span>
                            </Link>
                          ))}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          )
        })}
      </div>
      )}

      {/* Vista lista */}
      {mode === 'lista' && (
        <div onTouchStart={onTouchStart} onTouchEnd={onTouchEnd} className={`overflow-hidden rounded-2xl border border-cream/[0.06] bg-surface transition-opacity ${navigating ? 'opacity-60' : ''}`}>
          {listItems.length === 0 ? (
            <p className="px-4 py-10 text-center text-sm text-muted">Sin reservas ni bloqueos en {formatMonth(month).toLowerCase()}.</p>
          ) : (
            <ul className="divide-y divide-cream/[0.06]">
              {listItems.map((it) => {
                const b = it.bookingId ? bookingById[it.bookingId] : undefined
                const ps = b && b.status === 'confirmed' ? paymentState(b) : null
                const balance = b ? Math.max(0, b.total - b.amount_paid) : 0
                const past = it.end <= today
                const tag = !STAY_KINDS.includes(it.kind)
                  ? ''
                  : it.start === today ? 'Llega hoy' : it.end === today ? 'Sale hoy' : it.start < today && it.end > today ? 'En curso' : ''
                const wd = WEEKDAY_SHORT[weekdayMondayFirst(it.start)]
                return (
                  <li key={it.key}>
                    <button type="button" onClick={() => openAny(it)} className={`flex w-full items-center gap-3 px-3 py-3 text-left transition-colors hover:bg-cream/[0.04] md:px-4 ${past ? 'opacity-55' : ''}`}>
                      <span className={`flex w-11 shrink-0 flex-col items-center rounded-lg py-1 ${it.start === today ? 'bg-amber text-amber-ink' : 'bg-surface-2'}`}>
                        <span className="text-[17px] font-bold leading-tight tabular-nums">{Number(it.start.slice(8))}</span>
                        <span className={`text-[10px] font-semibold uppercase ${it.start === today ? '' : 'text-muted'}`}>{it.start.slice(0, 7) === month.slice(0, 7) ? wd : formatDateShort(it.start).split(' ')[1]}</span>
                      </span>
                      <span aria-hidden="true" className={`h-9 w-1.5 shrink-0 rounded-full ${KIND_BAR[it.kind]}`} />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                          <span className="truncate text-[15px] font-semibold">{it.label || KIND_LABEL[it.kind]}</span>
                          {tag && <span className="shrink-0 rounded-full bg-amber/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-light">{tag}</span>}
                        </span>
                        <span className="mt-0.5 block truncate text-xs text-muted">
                          {single ? '' : `${cabinName(it.cabinId)} · `}
                          {formatDateShort(it.start)} → {formatDateShort(it.end)} · {nightsOf(it.start, it.end)}
                          {it.kind === 'offline' || it.guest ? ` · ${it.guest?.guests ? `${it.guest.guests} pers. · ` : ''}${KIND_LABEL[it.kind]}` : it.kind === 'block' || it.kind === 'closed' ? ` · ${KIND_LABEL[it.kind]}` : b ? ` · ${b.guests} ${b.guests === 1 ? 'huésped' : 'huéspedes'}` : ` · ${KIND_LABEL[it.kind]}`}
                        </span>
                      </span>
                      {!!it.guest?.total && (
                        <span className="shrink-0 text-right text-xs">
                          <span className="block font-semibold tabular-nums text-cream">{formatCLP(it.guest.total)}</span>
                          {it.guest.total > it.guest.paid ? <span className="text-amber-light">Saldo {formatCLP(it.guest.total - it.guest.paid)}</span> : <span className="text-[#9FD8B0]">Pagada</span>}
                        </span>
                      )}
                      {b && (
                        <span className="shrink-0 text-right text-xs">
                          {b.total > 0 && <span className="block font-semibold tabular-nums text-cream">{formatCLP(b.total)}</span>}
                          {b.status === 'pending' ? (
                            <span className="text-amber-light">Esperando pago</span>
                          ) : ps && balance > 0 && b.total > 0 ? (
                            <span className="text-amber-light">Saldo {formatCLP(balance)}</span>
                          ) : ps ? (
                            <span className={ps.tone === 'green' ? 'text-[#9FD8B0]' : 'text-muted'}>{ps.label}</span>
                          ) : null}
                        </span>
                      )}
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      )}

      {/* Filtros (se recuerdan en este dispositivo) */}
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
        <button
          type="button"
          aria-pressed={showTv}
          onClick={() => setShowTv(!showTv)}
          className={`flex min-h-8 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border px-3 font-semibold transition-opacity ${showTv ? 'border-cream/15' : 'border-cream/10 opacity-45'}`}
        >
          <span aria-hidden="true" className="h-3 w-3 rounded bg-[#16303D] ring-1 ring-inset ring-[#9FD3EA]/50" />
          DIRECTV
        </button>
      </div>
      <details className="group rounded-xl border border-cream/[0.06] px-4 py-2.5 text-[12px] text-sub">
        <summary className="cursor-pointer select-none font-semibold text-cream/90">Cómo leer el calendario</summary>
        <div className="mt-2.5 flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
            <span className="flex items-center gap-1.5"><span className="flex h-[18px] w-[18px] items-center justify-center rounded-full bg-amber text-amber-ink"><IconBroom size={12} strokeWidth={2} /></span>Pendiente de limpieza</span>
            <span className="flex items-center gap-1.5"><span className="flex h-[18px] w-[18px] items-center justify-center rounded-full bg-[#2A241E] text-amber ring-1 ring-amber/70"><IconBroom size={12} strokeWidth={2} /></span>Cambio de huésped ({times.checkOut}–{times.checkIn})</span>
            <span className="flex items-center gap-1.5"><span className="flex h-[18px] w-[18px] items-center justify-center rounded-full bg-[#2A241E] text-sub ring-1 ring-cream/25"><IconBroom size={12} strokeWidth={2} /></span>Salida programada</span>
          </div>
          <p className="leading-relaxed text-muted">
            El precio de cada noche libre aparece abajo a la derecha; en <b className="font-semibold text-amber">ámbar</b> los que pusiste desde el calendario (ganan sobre las temporadas de Tarifas). Para cambiarlo, selecciona las noches y toca «Precio».
          </p>
          <p className="leading-relaxed text-muted">
            Cada casilla es una noche: una reserva del 12 al 15 ocupa el 12, 13 y 14 (llega desde las {times.checkIn}, sale el 15 hasta las {times.checkOut}). Toca un día para empezar a seleccionar noches y luego el último día: podrás crear una reserva, bloquear o abrir fechas cerradas. Toca una barra para ver el detalle. Para cambiar de mes desliza el dedo a los lados o usa las flechas ← → del teclado.
          </p>
        </div>
      </details>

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
            <button type="button" onClick={() => setPriceOpen(true)} className={cls.ghostSm}>Precio</button>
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

      {priceOpen && sel && selCabin && (
        <PriceDialog
          cabin={selCabin}
          others={cabins.filter((c) => c.id !== selCabin.id)}
          first={selFirst!}
          last={selLast!}
          rates={rates}
          onClose={(saved) => {
            setPriceOpen(false)
            if (saved) setSel(null)
          }}
        />
      )}
    </div>
  )
}

/** Cambiar el precio por noche de las noches seleccionadas (gana sobre las temporadas). */
function PriceDialog({ cabin, others, first, last, rates, onClose }: { cabin: CabinLite; others: CabinLite[]; first: string; last: string; rates: Rate[]; onClose: (saved: boolean) => void }) {
  const { run } = useAdmin()
  const nights: string[] = []
  for (let d = first; d <= last; d = addDays(d, 1)) nights.push(d)
  const prices = nights.map((d) => nightPrice(cabin, d, rates))
  const min = Math.min(...prices)
  const max = Math.max(...prices)
  const sources = new Set(nights.map((d) => rateFor(cabin.id, d, rates)?.label ?? 'Precio base'))
  const hasCal = nights.some((d) => rateFor(cabin.id, d, rates)?.source === 'calendario')
  const [value, setValue] = useState(min === max ? String(min) : '')
  const [alsoOthers, setAlsoOthers] = useState(false)
  const [busy, setBusy] = useState(false)
  const n = nights.length
  const price = Number(value.replace(/\D/g, ''))
  const ids = [cabin.id, ...(alsoOthers ? others.map((c) => c.id) : [])]

  async function save(p: number | null) {
    setBusy(true)
    const r = await run(() => setNightPriceAction(ids, first, last, p))
    setBusy(false)
    if (r.ok) onClose(true)
  }

  return (
    <div role="presentation" onClick={() => !busy && onClose(false)} className="fixed inset-0 z-[60] flex items-end justify-center bg-black/60 p-3 backdrop-blur-sm sm:items-center">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="price-title"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === 'Escape' && !busy && onClose(false)}
        className="w-full max-w-[420px] rounded-2xl border border-cream/10 bg-[#1B1714] p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl sm:pb-5"
      >
        <h2 id="price-title" className="text-lg font-semibold">Precio por noche</h2>
        <p className="mt-1 text-sm text-sub">
          {cabin.name} · {formatDateShort(first)}
          {n > 1 ? ` → ${formatDateShort(last)}` : ''} · {n} {n === 1 ? 'noche' : 'noches'}
        </p>
        <p className="mt-1 text-xs text-muted">
          Ahora: {min === max ? formatCLP(min) : `entre ${formatCLP(min)} y ${formatCLP(max)}`} ({[...sources].join(', ')})
        </p>

        <form
          className="mt-4 flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            if (price >= 1000) save(price)
          }}
        >
          <label className={cls.label}>
            Nuevo precio por noche
            <span className="relative">
              <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted">$</span>
              <input
                autoFocus
                inputMode="numeric"
                value={value ? Number(value.replace(/\D/g, '') || 0).toLocaleString('es-CL') : ''}
                onChange={(e) => setValue(e.target.value.replace(/\D/g, ''))}
                placeholder="85.000"
                className={`${cls.input} pl-7 text-lg font-semibold tabular-nums`}
              />
            </span>
          </label>
          {others.length > 0 && (
            <label className="flex items-center gap-2.5 text-sm text-sub">
              <input type="checkbox" checked={alsoOthers} onChange={(e) => setAlsoOthers(e.target.checked)} className="h-[18px] w-[18px] accent-amber" />
              Aplicar también a {others.map((c) => c.name).join(' y ')}
            </label>
          )}
          <p className="text-xs leading-relaxed text-muted">Se usa en la web y al crear reservas; gana sobre las temporadas de Tarifas. No cambia reservas ya hechas.</p>
          <div className="mt-1 flex flex-wrap gap-2">
            <button type="submit" disabled={busy || price < 1000} className={`${cls.btnSm} disabled:opacity-50`}>
              {busy ? 'Guardando…' : n > 1 ? `Guardar ${n} noches` : 'Guardar'}
            </button>
            {hasCal && (
              <button type="button" disabled={busy} onClick={() => save(null)} className={cls.ghostSm}>
                Volver al precio de temporada
              </button>
            )}
            <button type="button" disabled={busy} onClick={() => onClose(false)} className={`${cls.ghostSm} ml-auto`}>
              Cancelar
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
