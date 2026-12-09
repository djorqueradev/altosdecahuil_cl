'use client'

import Link from 'next/link'
import { useMemo, useState } from 'react'
import { Badge, cls } from './ui'

export type SentRow = {
  id: string
  to: string
  subject: string
  at: string
  status: { label: string; tone: 'green' | 'amber' | 'red' | 'gray' | 'blue' }
  owner: boolean
  clientId: string | null
  clientName: string | null
}

const FILTERS = [
  { id: 'huespedes', label: 'A huéspedes' },
  { id: 'ustedes', label: 'Avisos para ustedes' },
  { id: 'problemas', label: 'Rebotados o con problemas' },
  { id: 'todos', label: 'Todos' },
] as const

const when = (iso: string) =>
  new Date(iso).toLocaleString('es-CL', { timeZone: 'America/Santiago', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

export function SentEmailsTable({ rows: all }: { rows: SentRow[] }) {
  const [f, setF] = useState<(typeof FILTERS)[number]['id']>('huespedes')
  const [q, setQ] = useState('')
  const rows = useMemo(() => {
    const t = q.trim().toLowerCase()
    return all.filter((r) => {
      if (f === 'huespedes' && r.owner) return false
      if (f === 'ustedes' && !r.owner) return false
      if (f === 'problemas' && r.status.tone !== 'red' && r.status.tone !== 'amber') return false
      return !t || [r.to, r.subject, r.clientName ?? ''].join(' ').toLowerCase().includes(t)
    })
  }, [all, f, q])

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
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por cliente, correo o asunto…" aria-label="Buscar correos" className={`${cls.input} max-w-[420px] flex-1`} />
        <p className="text-[13px] text-muted">{rows.length} {rows.length === 1 ? 'correo' : 'correos'}</p>
      </div>
      <ul className={`${cls.card} divide-y divide-cream/[0.06] overflow-hidden`}>
        {rows.length === 0 && <li className="py-8 text-center text-sm text-muted">No hay correos con ese filtro.</li>}
        {rows.map((r) => (
          <li key={r.id}>
            <Link href={`/admin/clientes/correos/${r.id}`} className="flex items-center gap-4 px-4 py-3.5 transition-colors hover:bg-cream/[0.035] md:px-5">
              <span className="w-[92px] shrink-0 text-[13px] tabular-nums text-muted">{when(r.at)}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{r.subject}</span>
                <span className="block truncate text-[13px] text-muted">
                  {r.clientName ? `${r.clientName} · ` : ''}
                  {r.to}
                </span>
              </span>
              <Badge tone={r.status.tone}>{r.status.label}</Badge>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}
