'use client'

import { useEffect, useState } from 'react'
import { IconCalendar, IconExternal } from '@/components/icons'
import { phoneCalendarAction, rotatePhoneCalendarAction, type PhoneCalendarLinks } from '../actions'
import { useAdmin } from './admin-provider'
import { Drawer } from './drawer'
import { cls } from './ui'

/**
 * Suscripción del calendario del teléfono (iPhone / Google Calendar) a las reservas.
 * El teléfono vuelve a leer el enlace solo: cada reserva nueva, cambio o cancelación aparece sin hacer nada.
 */
export function PhoneCalendar() {
  const { toast } = useAdmin()
  const [links, setLinks] = useState<PhoneCalendarLinks[] | null>(null)
  const [error, setError] = useState('')
  const [pick, setPick] = useState(0)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let alive = true
    phoneCalendarAction().then((r) => {
      if (!alive) return
      if (r.ok) setLinks(r.links)
      else setError(r.error)
    })
    return () => {
      alive = false
    }
  }, [])

  if (error) return <p className="text-sm text-[#F4B4AC]">{error}</p>
  if (!links) return <div aria-busy="true" className="h-40 animate-pulse rounded-xl bg-surface-2" />

  const l = links[Math.min(pick, links.length - 1)]

  async function copy() {
    try {
      await navigator.clipboard.writeText(l.https)
      toast('Enlace copiado')
    } catch {
      window.prompt('Copia este enlace:', l.https)
    }
  }

  async function rotate() {
    if (!window.confirm('¿Cambiar el enlace? Los teléfonos que ya están suscritos dejarán de ver las reservas y habrá que agregarlo de nuevo.')) return
    setBusy(true)
    const r = await rotatePhoneCalendarAction()
    setBusy(false)
    if (r.ok) {
      setLinks(r.links)
      toast('Enlace cambiado. Vuelve a suscribir los teléfonos.')
    } else toast(r.error, 'error')
  }

  return (
    <div className="flex flex-col gap-4 text-sm">
      <p className="leading-relaxed text-sub">
        Todas las reservas (web, manuales, Airbnb y Booking) y los bloqueos aparecen en el calendario de tu teléfono y se actualizan solos. Cada evento cubre las noches de la estadía, con
        teléfono del huésped, saldo y un enlace al panel.
      </p>

      <div role="tablist" aria-label="Qué cabañas" className="flex flex-wrap gap-1 self-start rounded-xl bg-ink p-1">
        {links.map((o, i) => (
          <button
            key={o.name}
            type="button"
            role="tab"
            aria-selected={pick === i}
            onClick={() => setPick(i)}
            className={`min-h-9 rounded-[9px] px-3.5 text-[13px] font-semibold transition-colors ${pick === i ? 'bg-amber text-amber-ink' : 'text-sub hover:bg-surface-2 hover:text-cream'}`}
          >
            {o.name}
          </button>
        ))}
      </div>
      {links.length > 2 && <p className="-mt-2 text-xs text-muted">Tip: suscríbete a cada cabaña por separado para verlas de distinto color.</p>}

      <div className="grid gap-2 sm:grid-cols-2">
        <a href={l.webcal} className={`${cls.btn} w-full`}>
          <IconCalendar size={17} /> Agregar al iPhone / Mac
        </a>
        <a href={l.google} target="_blank" rel="noopener noreferrer" className={`${cls.ghost} h-11 w-full`}>
          Agregar a Google Calendar <IconExternal size={15} />
        </a>
      </div>
      <div className="flex items-center gap-2">
        <input readOnly value={l.https} aria-label="Enlace del calendario" onFocus={(e) => e.currentTarget.select()} className={`${cls.input} h-9 min-w-0 flex-1 text-xs text-sub`} />
        <button type="button" onClick={copy} className={`${cls.ghostSm} h-9 shrink-0`}>
          Copiar
        </button>
      </div>

      <details className="rounded-xl border border-cream/10 px-4 py-3 [&_li]:leading-relaxed">
        <summary className="cursor-pointer font-semibold">Cómo agregarlo paso a paso</summary>
        <div className="mt-3 flex flex-col gap-3 text-[13px] text-sub">
          <div>
            <p className="font-semibold text-cream">iPhone</p>
            <ol className="mt-1 list-decimal pl-5">
              <li>Abre este panel en el iPhone y toca «Agregar al iPhone / Mac» → «Suscribirse».</li>
              <li>Elige un color y en «Cuenta» deja <b>iCloud</b> (así lo ves también en el iPad y el Mac). Toca «Agregar».</li>
              <li>Para que se actualice rápido: Ajustes → Calendario → Cuentas → Obtener datos → <b>Cada 15 minutos</b>.</li>
            </ol>
          </div>
          <div>
            <p className="font-semibold text-cream">Android / Google Calendar</p>
            <ol className="mt-1 list-decimal pl-5">
              <li>Toca «Agregar a Google Calendar» (mejor desde el computador) y confirma con «Agregar».</li>
              <li>En el teléfono: app Google Calendar → menú → Configuración → activa «Altos de Cahuil» y «Sincronizar».</li>
              <li>Google lo actualiza cada algunas horas y no se puede acelerar; para avisos al instante usa las notificaciones del panel.</li>
            </ol>
          </div>
          <p className="text-xs text-muted">El calendario es de solo lectura: las reservas se crean y cambian aquí en el panel.</p>
        </div>
      </details>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-cream/[0.06] pt-3 text-xs text-muted">
        <span>El enlace es privado: quien lo tenga ve las reservas.</span>
        <button type="button" disabled={busy} onClick={rotate} className="fx-link font-semibold text-sub disabled:opacity-50">
          {busy ? 'Cambiando…' : 'Cambiar enlace'}
        </button>
      </div>
    </div>
  )
}

/** Botón + panel lateral, para la pestaña Calendario. */
export function PhoneCalendarButton({ className = '' }: { className?: string }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={`${cls.ghost} ${className}`}>
        <IconCalendar size={16} /> <span>En mi teléfono</span>
      </button>
      <Drawer open={open} onClose={() => setOpen(false)} title="Ver las reservas en el teléfono" subtitle="Calendario del iPhone o Google Calendar" width={480}>
        {open && <PhoneCalendar />}
      </Drawer>
    </>
  )
}
