import type { CalItem } from './model'

/**
 * Limpieza: cuando termina una estadía (web, manual, Airbnb o Booking) la cabaña queda pendiente de limpieza
 * desde la hora de salida. Se da por limpia cuando llega la siguiente reserva (a la hora de check-in) o cuando
 * alguien la marca limpia en el panel.
 */

export type Cleaning = { cabin_id: string; cleaned_at: string }
export type CleanState = 'pending' | 'done' | 'planned'
export type CleanMark = { cabinId: string; date: string; state: CleanState; turnover: boolean; nextLabel?: string }

const isStay = (it: CalItem) => it.kind !== 'block' && it.kind !== 'closed' && it.kind !== 'pending'
const toMin = (hhmm: string, fallback: number) => {
  const m = /(\d{1,2})[:.h]?(\d{2})?/.exec(hhmm || '')
  return m ? Number(m[1]) * 60 + Number(m[2] ?? 0) : fallback
}

/** Una marca por cada día de salida (dentro de lo cargado), con su estado. */
export function cleaningMarks(items: CalItem[], cleanings: Cleaning[], today: string, nowMin: number, checkIn = '14:00'): CleanMark[] {
  const inMin = toMin(checkIn, 14 * 60)
  const stays = items.filter(isStay)
  const out: CleanMark[] = []
  for (const it of stays) {
    const next = stays
      .filter((x) => x.cabinId === it.cabinId && x.start >= it.end && x.key !== it.key)
      .sort((a, b) => (a.start < b.start ? -1 : 1))[0]
    // Si otra estadía empieza antes de que termine esta (datos raros), no marcamos nada.
    if (stays.some((x) => x.cabinId === it.cabinId && x.key !== it.key && x.start < it.end && x.end > it.end)) continue
    const turnover = !!next && next.start === it.end
    let state: CleanState
    if (it.end > today) state = 'planned'
    else {
      const arrived = !!next && (next.start < today || (next.start === today && nowMin >= inMin))
      const cleaned = cleanings.some((c) => c.cabin_id === it.cabinId && c.cleaned_at.slice(0, 10) >= it.end)
      state = arrived || cleaned ? 'done' : 'pending'
    }
    out.push({ cabinId: it.cabinId, date: it.end, state, turnover, nextLabel: turnover ? next!.label : undefined })
  }
  return out
}

/** Para "Hoy": la limpieza pendiente más reciente de cada cabaña (si hay). */
export function pendingByCabin(marks: CleanMark[]): Record<string, CleanMark> {
  const by: Record<string, CleanMark> = {}
  for (const m of marks) if (m.state === 'pending' && (!by[m.cabinId] || m.date > by[m.cabinId].date)) by[m.cabinId] = m
  return by
}

/** Minutos desde medianoche en Chile. */
export function chileNowMinutes(date = new Date()) {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Santiago', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(date)
  return Number(p.find((x) => x.type === 'hour')?.value) * 60 + Number(p.find((x) => x.type === 'minute')?.value)
}
