import { addDays } from '@/lib/dates'
import type { CalItem } from './model'

/** Tramos de un cierre de Airbnb/Booking en que ninguna reserva ni bloqueo ocupa la cabaña. */
export function uncoveredRuns(it: CalItem, items: CalItem[]) {
  const taken = items.filter((x) => x.cabinId === it.cabinId && x.kind !== 'closed' && x.start < it.end && x.end > it.start)
  const runs: { start: string; end: string }[] = []
  for (let d = it.start; d < it.end; d = addDays(d, 1)) {
    if (taken.some((x) => x.start <= d && x.end > d)) continue
    const last = runs[runs.length - 1]
    if (last?.end === d) last.end = addDays(d, 1)
    else runs.push({ start: d, end: addDays(d, 1) })
  }
  return runs
}

/**
 * Airbnb y Booking devuelven como cierre las reservas que les informamos. Esas noches ya se ven en la reserva,
 * así que del cierre solo queda lo que nada más explica. Dos reservas que se cruzan nunca se ocultan.
 */
export function withoutRepeatedClosures(items: CalItem[]): CalItem[] {
  return items.flatMap((it) => (it.kind === 'closed' ? uncoveredRuns(it, items).map((r) => ({ ...it, ...r, key: `${it.key}:${r.start}` })) : [it]))
}
