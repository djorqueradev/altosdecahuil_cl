'use client'

import Link from 'next/link'
import { useMemo, useState } from 'react'
import { formatDate } from '@/lib/dates'
import { formatCLP } from '@/lib/money'
import { Badge, cls } from './ui'

export type ClientRow = {
  id: string
  name: string
  email: string
  phone: string
  stays: number
  nights: number
  spent: number
  cancelled: number
  attempts: number
  lastStay: string | null
  nextStay: string | null
  current: boolean
  pets: boolean
}

const FILTERS = [
  { id: 'todos', label: 'Todos' },
  { id: 'proximos', label: 'Con estadía próxima' },
  { id: 'recurrentes', label: 'Volvieron 2+ veces' },
  { id: 'mascotas', label: 'Con mascota' },
  { id: 'intentos', label: 'No terminaron de pagar' },
] as const

function norm(s: string) {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('') || '?'

export function ClientsTable({ clients }: { clients: ClientRow[] }) {
  const [q, setQ] = useState('')
  const [f, setF] = useState<(typeof FILTERS)[number]['id']>('todos')

  const rows = useMemo(() => {
    const t = norm(q.trim())
    return clients.filter((c) => {
      if (f === 'todos' && c.stays === 0 && !c.cancelled) return false
      if (f === 'proximos' && !c.nextStay && !c.current) return false
      if (f === 'recurrentes' && c.stays < 2) return false
      if (f === 'mascotas' && !c.pets) return false
      if (f === 'intentos' && (c.stays > 0 || c.attempts === 0)) return false
      return !t || norm([c.name, c.email, c.phone].join(' ')).includes(t)
    })
  }, [clients, q, f])

  return (
    <div className="flex flex-col gap-3">
      <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
        {FILTERS.map((x) => (
          <button
            key={x.id}
            type="button"
            onClick={() => setF(x.id)}
            className={`flex min-h-9 shrink-0 items-center rounded-full border px-3.5 text-[13px] font-semibold ${f === x.id ? 'border-amber bg-amber/15 text-amber-light' : 'border-cream/15 text-sub hover:text-cream'}`}
          >
            {x.label}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar por nombre, correo o teléfono…"
          aria-label="Buscar clientes"
          className={`${cls.input} max-w-[420px] flex-1`}
        />
        <p className="text-[13px] text-muted">
          {rows.length} {rows.length === 1 ? 'cliente' : 'clientes'}
        </p>
      </div>

      <ul className={`${cls.card} divide-y divide-cream/[0.06] overflow-hidden`}>
        {rows.length === 0 && <li className="py-8 text-center text-sm text-muted">No hay clientes con ese filtro.</li>}
        {rows.map((c) => (
          <li key={c.id}>
            <Link href={`/admin/clientes/${c.id}`} className="flex items-center gap-4 px-4 py-3.5 transition-colors hover:bg-cream/[0.035] md:px-5">
              <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-surface-2 text-sm font-bold text-amber-light">
                {initials(c.name)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="truncate font-semibold">{c.name}</span>
                  {c.current && <Badge tone="green">Hospedado ahora</Badge>}
                  {!c.current && c.nextStay && <Badge tone="blue">Llega {formatDate(c.nextStay)}</Badge>}
                  {c.stays >= 2 && <Badge tone="amber">Volvió {c.stays} veces</Badge>}
                  {c.pets && <Badge>Con mascota</Badge>}
                  {c.stays === 0 && c.attempts > 0 && <Badge tone="red">No pagó</Badge>}
                </span>
                <span className="mt-0.5 block truncate text-[13px] text-muted">{[c.email, c.phone].filter(Boolean).join(' · ')}</span>
              </span>
              <span className="hidden shrink-0 text-right text-[13px] md:block">
                <span className="block font-semibold tabular-nums">{formatCLP(c.spent)}</span>
                <span className="text-muted">
                  {c.stays} {c.stays === 1 ? 'estadía' : 'estadías'} · {c.nights} {c.nights === 1 ? 'noche' : 'noches'}
                </span>
              </span>
              <span className="hidden w-[120px] shrink-0 text-right text-[13px] text-muted lg:block">
                {c.lastStay ? <>Última: {formatDate(c.lastStay)}</> : '—'}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}
