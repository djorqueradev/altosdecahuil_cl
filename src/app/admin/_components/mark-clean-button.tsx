'use client'

import { useState } from 'react'
import { markCleanAction } from '../actions'
import { useAdmin } from './admin-provider'

export function MarkCleanButton({ cabinId }: { cabinId: string }) {
  const { run } = useAdmin()
  const [busy, setBusy] = useState(false)
  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        setBusy(true)
        await run(() => markCleanAction(cabinId))
        setBusy(false)
      }}
      className="fx-ghost inline-flex h-8 shrink-0 items-center rounded-full border border-amber/40 px-3 text-xs font-semibold text-amber-light disabled:opacity-60"
    >
      {busy ? 'Guardando…' : 'Marcar limpia'}
    </button>
  )
}
