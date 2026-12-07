'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { DatePicker } from '@/components/date-picker'
import { GuestRows, GuestSummaryButton } from '@/components/guest-picker'
import { MAX_PETS_PER_CABIN, partyGuests, partyParams, type Party } from '@/lib/guests'
import { addDays } from '@/lib/dates'

type Props = {
  /** Ya no se usa: las cabañas son iguales y se asigna una al reservar. */
  cabins?: { slug: string; name: string }[]
  today: string
  maxGuests: number
  className?: string
}

const labelCls = 'text-[11px] uppercase tracking-[2px] text-muted'
const fieldBtn = 'w-full rounded-md p-0 text-base focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-amber'

export function SearchBar({ today, maxGuests, className = '' }: Props) {
  const router = useRouter()
  const [checkIn, setCheckIn] = useState('')
  const [checkOut, setCheckOut] = useState('')
  const [party, setParty] = useState<Party>({ adults: 2, children: 0, pets: 0 })
  const [guestsOpen, setGuestsOpen] = useState(false)

  function submit(e: React.FormEvent) {
    e.preventDefault()
    const q = new URLSearchParams()
    if (checkIn) q.set('llegada', checkIn)
    if (checkOut) q.set('salida', checkOut)
    for (const [k, v] of Object.entries(partyParams(party))) q.set(k, v)
    // Más personas de las que caben en una cabaña: mostramos las dos.
    if (partyGuests(party) > maxGuests || party.pets > MAX_PETS_PER_CABIN) q.set('cabanas', '2')
    router.push(`/cabanas?${q}`)
  }

  return (
    <form
      onSubmit={submit}
      aria-label="Buscar disponibilidad"
      className={`flex max-w-[1100px] flex-wrap items-stretch rounded-[20px] border border-cream/20 bg-surface/80 p-2.5 backdrop-blur-md ${className}`}
    >
      <div className="flex min-w-[45%] flex-1 basis-[180px] flex-col md:min-w-0 gap-1.5 border-line px-5 py-3 md:border-r">
        <span className={labelCls} aria-hidden="true">Llegada</span>
        <DatePicker
          aria-label="Llegada"
          min={today}
          value={checkIn}
          onChange={(v) => {
            setCheckIn(v)
            if (!checkOut || checkOut <= v) setCheckOut(addDays(v, 2))
          }}
          placeholder="Agregar fecha"
          chevron
          className={fieldBtn}
        />
      </div>
      <div className="flex min-w-[45%] flex-1 basis-[180px] flex-col md:min-w-0 gap-1.5 border-line px-5 py-3 md:border-r">
        <span className={labelCls} aria-hidden="true">Salida</span>
        <DatePicker
          aria-label="Salida"
          min={checkIn ? addDays(checkIn, 1) : addDays(today, 1)}
          openTo={checkIn || undefined}
          value={checkOut}
          onChange={setCheckOut}
          placeholder="Agregar fecha"
          chevron
          className={fieldBtn}
        />
      </div>
      <div className="flex min-w-[45%] flex-1 basis-[200px] flex-col md:min-w-0 gap-1.5 px-5 py-3">
        <span className={labelCls} aria-hidden="true">Huéspedes</span>
        <GuestSummaryButton label="Huéspedes" value={party} open={guestsOpen} onToggle={() => setGuestsOpen((o) => !o)} className={`${fieldBtn} text-cream`} />
      </div>
      {guestsOpen && (
        <div className="fx-up mx-2 mb-2 basis-full border-t border-line px-3 pt-3 md:order-last md:mb-1 md:mt-2">
          <div className="grid gap-x-10 md:grid-cols-[minmax(0,560px)_auto] md:items-end">
            <GuestRows value={party} onChange={setParty} maxPeople={maxGuests * 2} maxPets={MAX_PETS_PER_CABIN * 2} />
            <button type="button" onClick={() => setGuestsOpen(false)} className="fx-link mb-3 mt-1 justify-self-start text-sm font-semibold text-amber md:justify-self-end">
              Listo
            </button>
          </div>
        </div>
      )}
      <button
        type="submit"
        className="fx-btn mt-2 min-h-16 w-full rounded-[14px] bg-amber px-8 text-base font-bold text-amber-ink md:mt-0 md:w-auto md:flex-[0_1_220px]"
      >
        Ver disponibilidad
      </button>
    </form>
  )
}
