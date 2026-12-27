'use client'

import Link from 'next/link'
import { useCallback, useEffect, useState } from 'react'
import { IconBell, IconCalendar, IconTv } from '@/components/icons'
import type { Notice } from '@/lib/notices'
import { useAdmin } from './admin-provider'
import { Drawer } from './drawer'
import { PushToggle } from './push-toggle'
import { cls } from './ui'

const SEEN_KEY = 'avisos-vistos'
const SEEN_EVENT = 'ac:avisos-vistos'

function readSeen(): string[] {
  try {
    return JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]') as string[]
  } catch {
    return []
  }
}

/** Avisos que aún no se abrieron en este dispositivo. */
export function useUnseen(notices: Notice[]) {
  const [seen, setSeen] = useState<string[] | null>(null)
  useEffect(() => {
    const sync = () => setSeen(readSeen())
    sync()
    window.addEventListener(SEEN_EVENT, sync)
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener(SEEN_EVENT, sync)
      window.removeEventListener('storage', sync)
    }
  }, [])
  const unseen = seen ? notices.filter((n) => n.type !== 'block' && !seen.includes(n.key)).length : 0
  const markSeen = useCallback(() => {
    try {
      const keep = new Set([...readSeen().slice(-300), ...notices.map((n) => n.key)])
      localStorage.setItem(SEEN_KEY, JSON.stringify([...keep]))
      window.dispatchEvent(new Event(SEEN_EVENT))
    } catch {
      /* sin almacenamiento: el contador no se recuerda */
    }
  }, [notices])
  return { unseen, markSeen }
}

export function BellButton({ count, onClick, className = '' }: { count: number; onClick: () => void; className?: string }) {
  return (
    <button type="button" onClick={onClick} aria-label={count ? `Avisos: ${count} nuevos` : 'Avisos'} className={`relative ${className}`}>
      <IconBell size={18} />
      {count > 0 && <span className="absolute -right-1 -top-1 min-w-[18px] rounded-full bg-amber px-1 text-center text-[10px] font-bold leading-[18px] text-amber-ink">{count > 9 ? '9+' : count}</span>}
    </button>
  )
}

const TONE = {
  urgent: 'border-[#E6837A]/45 bg-[#3A1D1A]',
  warn: 'border-amber/35 bg-amber/[0.07]',
  info: 'border-cream/[0.07] bg-surface',
}

const DAY_LABEL = (today: string, d: string) => {
  const n = Math.round((Date.parse(d) - Date.parse(today)) / 86_400_000)
  if (n <= 0) return 'Hoy'
  if (n === 1) return 'Mañana'
  return new Date(d + 'T12:00:00Z').toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' })
}

export function NoticesDrawer({ open, onClose, notices, today, noticeDays }: { open: boolean; onClose: () => void; notices: Notice[]; today: string; noticeDays: number }) {
  const { openBlock } = useAdmin()
  const groups: { label: string; items: Notice[] }[] = []
  for (const n of notices) {
    const label = DAY_LABEL(today, n.date)
    const g = groups.find((x) => x.label === label)
    if (g) g.items.push(n)
    else groups.push({ label, items: [n] })
  }

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="Avisos"
      subtitle={`Llegadas de ${noticeDays === 0 ? 'hoy' : `hoy y los próximos ${noticeDays} ${noticeDays === 1 ? 'día' : 'días'}`} (web, manuales, por fuera, Airbnb y Booking), la recarga de DIRECTV y cabañas cerradas solo en Airbnb.`}
      width={460}
    >
      <div className="flex flex-col gap-5">
        {groups.length ? (
          groups.map((g) => (
            <section key={g.label} className="flex flex-col gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-[1.5px] text-muted first-letter:uppercase">{g.label}</h3>
              <ul className="flex flex-col gap-2">
                {g.items.map((n) => (
                  <li key={n.key} className={`rounded-xl border transition-colors hover:border-cream/25 ${TONE[n.tone]}`}>
                    <Link href={n.href} onClick={onClose} className="flex items-start gap-3 p-3.5">
                      <span aria-hidden="true" className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${n.type === 'tv' ? 'bg-[#4A1F1A] text-[#F9CFC9]' : n.type === 'block' ? 'bg-surface-2 text-sub' : 'bg-amber/15 text-amber-light'}`}>
                        {n.type === 'tv' ? <IconTv size={16} /> : <IconCalendar size={16} />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[15px] font-semibold leading-snug">{n.title}</span>
                        <span className="mt-0.5 block text-[13px] leading-relaxed text-sub">{n.body}</span>
                      </span>
                    </Link>
                    {(n.block || n.links) && (
                      <div className="flex flex-wrap items-center gap-2 px-3.5 pb-3.5">
                        {n.block && (
                          <button type="button" onClick={() => { onClose(); openBlock(n.block) }} className={cls.btnSm}>{n.block.label}</button>
                        )}
                        {n.links?.map((l) =>
                          l.external ? (
                            <a key={l.label} href={l.href} target="_blank" rel="noreferrer" className={cls.ghostSm}>{l.label} ↗</a>
                          ) : (
                            <Link key={l.label} href={l.href} onClick={onClose} className={cls.ghostSm}>{l.label}</Link>
                          ),
                        )}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ))
        ) : (
          <p className="rounded-xl border border-cream/[0.07] bg-surface px-4 py-6 text-center text-sm text-muted">Nada por ahora. Aquí aparecerán las llegadas próximas, cuándo recargar DIRECTV y si una cabaña quedó cerrada solo en Airbnb.</p>
        )}
        <div className="flex flex-col gap-3 border-t border-cream/[0.06] pt-4">
          <PushToggle compact />
          <Link href="/admin/configuracion#avisos" onClick={onClose} className="self-start text-[13px] text-amber underline underline-offset-2">
            Cambiar con cuántos días y a qué hora avisar
          </Link>
        </div>
      </div>
    </Drawer>
  )
}
