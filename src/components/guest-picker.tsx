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
  /** "inline": las filas a la vista; "expand": un botón que las despliega ahí mismo; "popover": ventana flotante. */
  variant?: 'inline' | 'expand' | 'popover'
  className?: string
  'aria-label'?: string
}

function Stepper({ label, hint, value, min, max, onChange }: { label: string; hint: string; value: number; min: number; max: number; onChange: (n: number) => void }) {
  // Un solo control rectangular (− valor +), en la línea de los demás campos.
  const btn =
    'flex h-10 w-10 items-center justify-center text-lg leading-none text-sand transition-colors hover:bg-cream/[0.06] hover:text-amber disabled:text-muted/40 disabled:hover:bg-transparent'
  return (
    <div className="flex items-center justify-between gap-4 py-2.5">
      <div>
        <p className="text-[15px] font-semibold text-cream">{label}</p>
        <p className="text-[12px] text-muted">{hint}</p>
      </div>
      <div className="flex shrink-0 items-center overflow-hidden rounded-[10px] border border-cream/20">
        <button type="button" aria-label={`Quitar ${label.toLowerCase()}`} disabled={value <= min} onClick={() => onChange(value - 1)} className={btn}>−</button>
        <span aria-live="polite" className="flex h-10 w-10 items-center justify-center border-x border-cream/15 text-[15px] font-semibold tabular-nums text-cream">{value}</span>
        <button type="button" aria-label={`Agregar ${label.toLowerCase()}`} disabled={value >= max} onClick={() => onChange(value + 1)} className={btn}>+</button>
      </div>
    </div>
  )
}

export function GuestRows({ value, onChange, maxPeople, maxPets }: Pick<Props, 'value' | 'onChange' | 'maxPeople' | 'maxPets'>) {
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
    if (!open || variant !== 'popover') return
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
  }, [open, variant])

  if (variant === 'inline') return <div className={className}><GuestRows {...props} /></div>

  if (variant === 'expand')
    return (
      <div>
        <GuestSummaryButton value={value} open={open} onToggle={() => setOpen((o) => !o)} className={className} label={props['aria-label']} />
        {open && (
          <div className="fx-up mt-2">
            <GuestRows {...props} />
          </div>
        )}
      </div>
    )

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
            <GuestRows {...props} />
            <button type="button" onClick={() => setOpen(false)} className="fx-btn mt-3 min-h-11 w-full rounded-full bg-amber font-bold text-amber-ink">
              Listo
            </button>
          </div>,
          document.body,
        )}
    </>
  )
}

/** El resumen ("2 adultos, 1 niño") que abre o cierra las filas. */
export function GuestSummaryButton({ value, open, onToggle, className = '', label }: { value: Party; open: boolean; onToggle: () => void; className?: string; label?: string }) {
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-label={label ? `${label}: ${partyLabel(value)}` : undefined}
      onClick={onToggle}
      className={`flex w-full items-center justify-between gap-3 text-left ${className}`}
    >
      <span>{partyLabel(value)}</span>
      <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 text-muted transition-transform ${open ? 'rotate-180' : ''}`}>
        <path d="m6 9 6 6 6-6" />
      </svg>
    </button>
  )
}
