'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { formatCLP } from '@/lib/money'
import { RECEIPT_MAX_BYTES, RECEIPT_TYPES } from '@/lib/pay-via'
import { ChoiceCards, type Choice } from '../pagar/pay-choices'
import { prepareReceiptAction, sendReceiptAction } from './actions'

const RETRY = 'No pudimos subir tu comprobante. Revisa tu conexión e intenta de nuevo.'

/** Adjuntar el comprobante. Sin opciones = el pago ya está acreditado y solo falta el archivo. */
export function ReceiptForm({ bookingId, choices, initialKind, deadline }: { bookingId: string; choices: Choice[]; initialKind?: string; deadline?: string | null }) {
  const router = useRouter()
  const [kind, setKind] = useState((choices.find((c) => c.kind === initialKind) ?? choices[0])?.kind ?? '')
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const current = choices.find((c) => c.kind === kind)

  function pick(f: File | undefined) {
    if (!f) return
    setError(null)
    if (!RECEIPT_TYPES[f.type]) return setError('Sube una foto (JPG, PNG) o un PDF.')
    if (f.size > RECEIPT_MAX_BYTES) return setError('El archivo es muy pesado: el máximo son 10 MB.')
    setFile(f)
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (busy) return
    if (!file) return setError('Adjunta el comprobante de tu transferencia.')
    setBusy(true)
    setError(null)
    try {
      const up = await prepareReceiptAction(bookingId, { type: file.type, size: file.size })
      if ('error' in up) throw new Error(up.error)
      const { supabaseBrowser } = await import('@/lib/supabase/browser')
      const { error: upErr } = await supabaseBrowser().storage.from('comprobantes').uploadToSignedUrl(up.path, up.token, file, { contentType: file.type })
      if (upErr) throw new Error(RETRY)
      const r = await sendReceiptAction(bookingId, { path: up.path, name: file.name, kind })
      if ('error' in r) throw new Error(r.error)
      router.refresh()
    } catch (err) {
      setError(err instanceof Error && !(err instanceof TypeError) ? err.message : RETRY)
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} aria-label="Adjuntar comprobante" className="flex flex-col gap-4 rounded-[18px] border border-cream/12 bg-surface/90 p-5 backdrop-blur-md md:p-6">
      {choices.length > 0 && <ChoiceCards choices={choices} kind={kind} setKind={setKind} />}
      <div className="flex flex-col gap-3">
        <p className="text-[12px] font-semibold uppercase tracking-[3px] text-amber">Tu comprobante</p>
        <label className="fx-ghost flex min-h-[52px] w-full cursor-pointer items-center justify-center rounded-full border border-cream/35 px-4 text-center font-semibold focus-within:border-amber">
          <input type="file" accept={Object.keys(RECEIPT_TYPES).join(',')} disabled={busy} onChange={(e) => { pick(e.target.files?.[0]); e.target.value = '' }} className="sr-only" />
          {file ? 'Cambiar archivo' : 'Elegir foto o PDF'}
        </label>
        <p aria-live="polite" className="break-words text-[14px] text-sub">{file ? file.name : 'JPG, PNG o PDF, hasta 10 MB.'}</p>
      </div>
      {error && <p role="alert" className="rounded-xl border border-[#e07a6a]/50 bg-[#e07a6a]/10 px-4 py-3 text-sm text-[#f3b9ae]">{error}</p>}
      <button type="submit" disabled={busy} className="fx-btn flex min-h-[56px] w-full items-center justify-center rounded-full bg-amber px-4 text-center text-[17px] font-bold text-amber-ink disabled:opacity-70">
        {busy ? 'Enviando…' : current ? `Ya transferí ${formatCLP(current.amount)}: enviar comprobante` : 'Enviar comprobante'}
      </button>
      {deadline && <p className="text-[14px] text-amber-light">Guardamos tus fechas hasta el {deadline}.</p>}
    </form>
  )
}
