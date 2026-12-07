'use client'

import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { MAX_PETS_PER_CABIN, partyGuests, partyLabel, type Party } from '@/lib/guests'

type Props = {
  value: Party
  onChange: (p: Party) => void
  /** Máximo de personas (adultos + niños). */
  maxPeople: number
  maxPets: number
  /** "inline": las filas a la vista; "popover": un botón que las abre. */
  variant?: 'inline' | 'popover'
  className?: string
  'aria-label'?: string
}

function Stepper({ label, hint, value, min, max, onChange }: { label: string; hint: string; value: number; min: number; max: number; onChange: (n: number) => void }) {
  const btn =
    'flex h-10 w-10 items-center justify-center rounded-full border border-cream/30 text-lg leading-none text-cream transition-colors hover:border-amber hover:text-amber disabled:opacity-25 disabled:hover:border-cream/30 disabled:hover:text-cream'
  return (
    <div className="flex items-center justify-between gap-4 py-2.5">
      <div>
        <p className="text-[15px] font-semibold text-cream">{label}</p>
        <p className="text-[12px] text-muted">{hint}</p>
      </div>
      <div className="flex items-center gap-3">
        <button type="button" aria-label={`Quitar ${label.toLowerCase()}`} disabled={value <= min} onClick={() => onChange(value - 1)} className={btn}>−</button>
        <span aria-live="polite" className="w-5 text-center text-[16px] font-semibold tabular-nums">{value}</span>
        <button type="button" aria-label={`Agregar ${label.toLowerCase()}`} disabled={value >= max} onClick={() => onChange(value + 1)} className={btn}>+</button>
      </div>
    </div>
  )
}

function Rows({ value, onChange, maxPeople, maxPets }: Props) {
  const people = partyGuests(value)
  return (
    <div className="flex flex-col divide-y divide-cream/10">
      <Stepper label="Adultos" hint="13 años o más" value={value.adults} min={1} max={value.adults + (maxPeople - people)} onChange={(adults) => onChange({ ...value, adults })} />
      <Stepper label="Niños" hint="De 0 a 12 años" value={value.children} min={0} max={value.children + (maxPeople - people)} onChange={(children) => onChange({ ...value, children })} />
      {maxPets > 0 && (
        <Stepper label="Mascotas" hint={`Perritos bienvenidos, hasta ${MAX_PETS_PER_CABIN} por cabaña`} value={value.pets} min={0} max={maxPets} onChange={(pets) => onChange({ ...value, pets })} />
      )}
      {people >= maxPeople && <p className="pt-2.5 text-[12px] text-amber-light">Máximo {maxPeople} personas.</p>}
    </div>
  )
}

export function GuestPicker(props: Props) {
  const { value, variant = 'popover', className = '' } = props
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<CSSProperties>({})
  const btn = useRef<HTMLButtonElement>(null)
  const pop = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const place = () => {
      const r = btn.current?.getBoundingClientRect()
      if (!r) return
      const W = Math.min(320, window.innerWidth - 32)
      const left = Math.max(16, Math.min(r.left, window.innerWidth - W - 16))
      const below = window.innerHeight - r.bottom
      const up = below < 280 && r.top > below
      setPos(up ? { left, width: W, bottom: window.innerHeight - r.top + 10 } : { left, width: W, top: r.bottom + 10 })
    }
    place()
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node
      if (!pop.current?.contains(t) && !btn.current?.contains(t)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
        btn.current?.focus()
      }
    }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    window.addEventListener('scroll', place, true)
    window.addEventListener('resize', place)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('scroll', place, true)
      window.removeEventListener('resize', place)
    }
  }, [open])

  if (variant === 'inline') return <div className={className}><Rows {...props} /></div>

  return (
    <>
      <button
        ref={btn}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={props['aria-label'] ? `${props['aria-label']}: ${partyLabel(value)}` : undefined}
        onClick={() => setOpen((o) => !o)}
        className={`text-left ${className}`}
      >
        {partyLabel(value)}
      </button>
      {open &&
        createPortal(
          <div
            ref={pop}
            role="dialog"
            aria-label="Elegir huéspedes"
            style={pos}
            className="fx-up fixed z-[90] rounded-2xl border border-cream/15 bg-surface p-4 shadow-2xl shadow-black/50"
          >
            <Rows {...props} />
            <button type="button" onClick={() => setOpen(false)} className="fx-btn mt-3 min-h-11 w-full rounded-full bg-amber font-bold text-amber-ink">
              Listo
            </button>
          </div>,
          document.body,
        )}
    </>
  )
}
