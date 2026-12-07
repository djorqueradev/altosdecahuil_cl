'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { DatePicker } from '@/components/date-picker'
import { GuestPicker } from '@/components/guest-picker'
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
const fieldCls = 'fx-field w-full rounded-md border border-transparent bg-transparent p-0 text-base text-cream'

export function SearchBar({ today, maxGuests, className = '' }: Props) {
  const router = useRouter()
  const [checkIn, setCheckIn] = useState('')
  const [checkOut, setCheckOut] = useState('')
  const [party, setParty] = useState<Party>({ adults: 2, children: 0, pets: 0 })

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
      <div className="flex min-w-[45%] flex-1 basis-[180px] flex-col gap-1.5 border-line px-5 py-3 md:border-r">
        <span className={labelCls} aria-hidden="true">Llegada</span>
        <DatePicker
          aria-label="Llegada"
          min={today}
          value={checkIn}
          onChange={(v) => {
            setCheckIn(v)
            if (!checkOut || checkOut <= v) setCheckOut(addDays(v, 2))
          }}
          className={fieldCls}
        />
      </div>
      <div className="flex min-w-[45%] flex-1 basis-[180px] flex-col gap-1.5 border-line px-5 py-3 md:border-r">
        <span className={labelCls} aria-hidden="true">Salida</span>
        <DatePicker
          aria-label="Salida"
          min={checkIn ? addDays(checkIn, 1) : addDays(today, 1)}
          openTo={checkIn || undefined}
          value={checkOut}
          onChange={setCheckOut}
          className={fieldCls}
        />
      </div>
      <div className="flex min-w-[45%] flex-1 basis-[200px] flex-col gap-1.5 px-5 py-3">
        <span className={labelCls} aria-hidden="true">Huéspedes</span>
        <GuestPicker aria-label="Huéspedes" value={party} onChange={setParty} maxPeople={maxGuests * 2} maxPets={MAX_PETS_PER_CABIN * 2} className={fieldCls} />
      </div>
      <button
        type="submit"
        className="fx-btn mt-2 min-h-16 w-full rounded-[14px] bg-amber px-8 text-base font-bold text-amber-ink md:mt-0 md:w-auto md:flex-[0_1_220px]"
      >
        Ver disponibilidad
      </button>
    </form>
  )
}
