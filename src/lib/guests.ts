// Quiénes vienen: adultos, niños y mascotas. "Huéspedes" (capacidad) = adultos + niños.

export type Party = { adults: number; children: number; pets: number }

/** Edad mínima de quien hace el check-in (por fiestas y responsabilidad). */
export const MIN_AGE = 25

/** Mascotas permitidas por cabaña. */
export const MAX_PETS_PER_CABIN = 2

/** Nombre provisorio de una reserva creada con link, mientras el huésped no completa sus datos. */
export const GUEST_TBD = 'Por completar'

export const partyGuests = (p: Party) => p.adults + p.children

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** "2 adultos, 1 niño · 1 mascota" */
export function partyLabel(p: Party): string {
  const people = [plural(p.adults, 'adulto', 'adultos'), p.children ? plural(p.children, 'niño', 'niños') : null].filter(Boolean).join(', ')
  return p.pets ? `${people} · ${plural(p.pets, 'mascota', 'mascotas')}` : people
}

/** Lo que dice una reserva (las antiguas solo tienen el total de huéspedes). */
export function bookingParty(b: { guests: number; adults?: number | null; children?: number | null; pets?: number | null }): Party {
  if (b.adults == null) return { adults: b.guests, children: 0, pets: b.pets ?? 0 }
  return { adults: b.adults, children: b.children ?? 0, pets: b.pets ?? 0 }
}

export function bookingPartyLabel(b: Parameters<typeof bookingParty>[0]): string {
  return partyLabel(bookingParty(b))
}

type SP = Record<string, string | string[] | undefined> | URLSearchParams
const read = (sp: SP, k: string) => {
  const v = sp instanceof URLSearchParams ? sp.get(k) : sp[k]
  return typeof v === 'string' ? Number(v) : NaN
}

/** Lee ?adultos&ninos&mascotas (o el antiguo ?huespedes) con límites. */
export function partyFromParams(sp: SP, maxPeople: number, maxPets: number): Party {
  const total = read(sp, 'huespedes')
  let adults = read(sp, 'adultos')
  let children = read(sp, 'ninos')
  const pets = read(sp, 'mascotas')
  if (!Number.isFinite(adults) || adults < 1) adults = Number.isFinite(total) && total >= 1 ? total : 2
  if (!Number.isFinite(children) || children < 0) children = 0
  adults = Math.min(Math.max(1, Math.round(adults)), maxPeople)
  children = Math.min(Math.round(children), Math.max(0, maxPeople - adults))
  return { adults, children, pets: Number.isFinite(pets) ? Math.min(Math.max(0, Math.round(pets)), maxPets) : 0 }
}

export function partyParams(p: Party): Record<string, string> {
  return {
    huespedes: String(partyGuests(p)),
    adultos: String(p.adults),
    ...(p.children ? { ninos: String(p.children) } : {}),
    ...(p.pets ? { mascotas: String(p.pets) } : {}),
  }
}

/** Reparte el grupo entre varias cabañas (para "las dos cabañas"). */
export function splitParty(p: Party, capacities: number[]): Party[] {
  const n = capacities.length
  const out: Party[] = capacities.map(() => ({ adults: 0, children: 0, pets: 0 }))
  // Al menos un adulto por cabaña; el resto se reparte parejo sin pasar la capacidad.
  let adults = p.adults
  let children = p.children
  let pets = p.pets
  for (let i = 0; i < n && adults > 0; i++) { out[i].adults = 1; adults-- }
  for (let round = 0; adults + children > 0 && round < 100; round++) {
    for (let i = 0; i < n && adults + children > 0; i++) {
      if (partyGuests(out[i]) >= capacities[i]) continue
      if (adults > 0) { out[i].adults++; adults-- } else { out[i].children++; children-- }
    }
  }
  for (let i = 0; n > 0 && pets > 0; i = (i + 1) % n) { out[i].pets++; pets-- }
  return out
}
