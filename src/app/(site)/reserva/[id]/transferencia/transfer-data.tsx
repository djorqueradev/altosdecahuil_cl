'use client'

import { useState } from 'react'

/** Datos de la cuenta, con copiar por línea y copiar todo (sirve para pegarlos en la app del banco). */
export function TransferData({ rows }: { rows: { label: string; value: string }[] }) {
  const [copied, setCopied] = useState<string | null>(null)
  async function copy(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(key)
      setTimeout(() => setCopied(null), 2000)
    } catch {
      setCopied(null)
    }
  }
  return (
    <section aria-label="Datos para transferir" className="flex flex-col gap-4 rounded-[18px] border border-cream/12 bg-surface/90 p-5 backdrop-blur-md md:p-6">
      <h2 className="text-[12px] font-semibold uppercase tracking-[3px] text-amber">Datos para transferir</h2>
      <dl className="flex flex-col divide-y divide-cream/10 rounded-[14px] bg-ink px-4">
        {rows.map((r) => (
          <div key={r.label} className="flex items-center justify-between gap-4 py-3">
            <div className="min-w-0">
              <dt className="text-[11px] uppercase tracking-[2px] text-muted">{r.label}</dt>
              <dd className="mt-1 break-words text-[17px] font-semibold">{r.value}</dd>
            </div>
            <button type="button" onClick={() => copy(r.label, r.value)} aria-label={`Copiar ${r.label.toLowerCase()}`} className="fx-link shrink-0 text-sm font-semibold text-amber">
              {copied === r.label ? '¡Copiado!' : 'Copiar'}
            </button>
          </div>
        ))}
      </dl>
      <button type="button" onClick={() => copy('todo', rows.map((r) => `${r.label}: ${r.value}`).join('\n'))} className="fx-ghost flex min-h-[52px] w-full items-center justify-center rounded-full border border-cream/35 font-semibold">
        {copied === 'todo' ? '¡Copiado!' : 'Copiar todos los datos'}
      </button>
    </section>
  )
}
