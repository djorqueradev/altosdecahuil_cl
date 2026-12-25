// DIRECTV prepago: cuánto le queda a cada cabaña. Sin dependencias de servidor (lo usa también el panel).
import { addDays, diffDays } from './dates'

export type TvRecharge = { id: string; cabin_id: string; recharged_on: string; days: number; amount: number; note: string | null; created_at: string }

export type TvStatus = {
  cabinId: string
  /** Primer día SIN señal (exclusivo). null si nunca se ha registrado una recarga. */
  expiry: string | null
  /** Último día con señal. */
  lastDay: string | null
  /** Días con señal desde hoy, contando hoy (0 o menos = vencido). */
  daysLeft: number | null
  last: TvRecharge | null
}

/**
 * Las recargas se acumulan: si recargas antes de que se acabe, los días nuevos parten
 * cuando terminan los que quedaban (así funciona DIRECTV prepago).
 */
export function tvStatus(cabinId: string, recharges: TvRecharge[], today: string): TvStatus {
  const list = recharges
    .filter((r) => r.cabin_id === cabinId)
    .sort((a, b) => (a.recharged_on === b.recharged_on ? a.created_at.localeCompare(b.created_at) : a.recharged_on.localeCompare(b.recharged_on)))
  let expiry: string | null = null
  for (const r of list) {
    const from = expiry && expiry > r.recharged_on ? expiry : r.recharged_on
    expiry = addDays(from, r.days)
  }
  return {
    cabinId,
    expiry,
    lastDay: expiry ? addDays(expiry, -1) : null,
    daysLeft: expiry ? diffDays(today, expiry) : null,
    last: list.at(-1) ?? null,
  }
}

export function tvLabel(s: TvStatus): { text: string; tone: 'green' | 'amber' | 'red' | 'gray' } {
  if (s.daysLeft === null) return { text: 'Sin recargas registradas', tone: 'gray' }
  if (s.daysLeft <= 0) return { text: 'Sin señal: hay que recargar', tone: 'red' }
  if (s.daysLeft === 1) return { text: 'Hoy es el último día', tone: 'red' }
  if (s.daysLeft === 2) return { text: 'Mañana es el último día', tone: 'amber' }
  return { text: `Quedan ${s.daysLeft} días`, tone: 'green' }
}

/** Tramos con señal de una cabaña: [start, end) con end = primer día sin señal. */
export function tvPeriods(cabinId: string, recharges: TvRecharge[]): { start: string; end: string }[] {
  const list = recharges
    .filter((r) => r.cabin_id === cabinId)
    .sort((a, b) => (a.recharged_on === b.recharged_on ? a.created_at.localeCompare(b.created_at) : a.recharged_on.localeCompare(b.recharged_on)))
  const out: { start: string; end: string }[] = []
  for (const r of list) {
    const cur = out.at(-1)
    if (cur && r.recharged_on <= cur.end) cur.end = addDays(cur.end, r.days)
    else out.push({ start: r.recharged_on, end: addDays(r.recharged_on, r.days) })
  }
  return out
}
