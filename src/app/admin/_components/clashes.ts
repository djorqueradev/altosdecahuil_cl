// Reservas que se cruzan en la misma cabaña (por la demora de la sincronización entre plataformas)
// y, si la otra cabaña está libre esas noches, cuál mover. Sin dependencias de servidor.
import type { CalItem, ItemKind } from './model'

const STAY: ItemKind[] = ['direct', 'manual', 'offline', 'airbnb', 'booking']
const OCCUPIES: ItemKind[] = [...STAY, 'pending', 'block', 'closed']

export type Clash = {
  key: string
  cabinId: string
  a: CalItem
  b: CalItem
  start: string
  end: string
  /** La estadía que se puede mover en el panel y a qué cabaña libre. */
  move: { item: CalItem; toCabinId: string } | null
  /** Otra cabaña libre esas noches (aunque ninguna de las dos se pueda mover desde el panel). */
  freeCabinId: string | null
}

const overlaps = (a: { start: string; end: string }, b: { start: string; end: string }) => a.start < b.end && b.start < a.end
const channelOf = (it: CalItem) => (it.kind === 'airbnb' || it.kind === 'booking' ? it.kind : null)
/** Misma reserva vista dos veces (del correo y del calendario del mismo canal). */
const sameReservation = (a: CalItem, b: CalItem) => channelOf(a) && channelOf(a) === channelOf(b) && (!!a.bookingId !== !!b.bookingId) && a.start === b.start && a.end === b.end

export function isFree(items: CalItem[], cabinId: string, start: string, end: string, ignoreKeys: string[] = []) {
  return !items.some((it) => it.cabinId === cabinId && OCCUPIES.includes(it.kind) && !ignoreKeys.includes(it.key) && overlaps(it, { start, end }))
}

export function findClashes(items: CalItem[], cabinIds: string[], today: string): Clash[] {
  const out: Clash[] = []
  const live = items
    .filter((it) => it.end > today && (STAY.includes(it.kind) || it.kind === 'block'))
    // Sin la copia que llega por calendario de una reserva que ya leímos del correo
    .filter((it, _, all) => !(!it.bookingId && channelOf(it) && all.some((o) => o.bookingId && o.cabinId === it.cabinId && sameReservation(o, it))))
  for (const cabinId of cabinIds) {
    const mine = live.filter((it) => it.cabinId === cabinId).sort((x, y) => x.start.localeCompare(y.start))
    for (let i = 0; i < mine.length; i++)
      for (let j = i + 1; j < mine.length; j++) {
        const a = mine[i]
        const b = mine[j]
        if (b.start >= a.end) continue
        if (!STAY.includes(a.kind) && !STAY.includes(b.kind)) continue // dos bloqueos no son problema
        if (sameReservation(a, b)) continue
        const start = a.start > b.start ? a.start : b.start
        const end = a.end < b.end ? a.end : b.end
        const others = cabinIds.filter((c) => c !== cabinId)
        let move: Clash['move'] = null
        for (const it of [b, a]) {
          const movable = !!it.bookingId || it.kind === 'offline'
          if (!movable) continue
          const to = others.find((c) => isFree(items, c, it.start, it.end))
          if (to) {
            move = { item: it, toCabinId: to }
            break
          }
        }
        const freeCabinId = move?.toCabinId ?? others.find((c) => isFree(items, c, start, end)) ?? null
        out.push({ key: `${a.key}|${b.key}`, cabinId, a, b, start, end, move, freeCabinId })
      }
  }
  return out
}
