'use client'

import { useState } from 'react'
import { formatDate } from '@/lib/dates'
import { formatCLP } from '@/lib/money'
import type { InboundRow } from '@/lib/channel-inbox'
import { dismissInboundAction, retryInboundAction, rotateInboxTokenAction, testEmailAction, type EmailTest } from '../actions'
import { useAdmin } from './admin-provider'
import { Badge, cls } from './ui'

type Props = {
  script: string | null
  missing: boolean
  lastAt: string | null
  rows: InboundRow[]
}

const when = (iso: string) => new Date(iso).toLocaleString('es-CL', { timeZone: 'America/Santiago', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

const STATUS: Record<string, { label: string; tone: 'green' | 'red' | 'gray' | 'amber' }> = {
  procesado: { label: 'Registrada', tone: 'green' },
  fallido: { label: 'No se pudo', tone: 'red' },
  pendiente: { label: 'Pendiente', tone: 'amber' },
  ignorado: { label: 'Ignorado', tone: 'gray' },
}

function Tester() {
  const [channel, setChannel] = useState<'airbnb' | 'booking'>('airbnb')
  const [subject, setSubject] = useState('')
  const [text, setText] = useState('')
  const [res, setRes] = useState<EmailTest | null>(null)
  const [busy, setBusy] = useState(false)
  const p = res?.parsed
  return (
    <details className="rounded-xl bg-ink p-4">
      <summary className="cursor-pointer text-sm font-semibold">Probar con un correo</summary>
      <div className="mt-3 flex flex-col gap-3">
        <p className="text-xs text-muted">Copia el asunto y el texto de un correo de reserva para ver qué datos saca. No guarda nada.</p>
        <div className="flex gap-2">
          {(['airbnb', 'booking'] as const).map((c) => (
            <button key={c} type="button" aria-pressed={channel === c} onClick={() => setChannel(c)} className={`min-h-9 rounded-full border px-3.5 text-[13px] font-semibold ${channel === c ? 'border-amber bg-amber/15 text-amber-light' : 'border-cream/15 text-sub'}`}>
              {c === 'airbnb' ? 'Airbnb' : 'Booking.com'}
            </button>
          ))}
        </div>
        <input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Asunto del correo" aria-label="Asunto del correo" className={cls.input} />
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={6} placeholder="Texto del correo" aria-label="Texto del correo" className={`${cls.input} h-auto py-2.5 text-[13px]`} />
        <button
          type="button"
          disabled={busy || (!subject && !text)}
          onClick={async () => {
            setBusy(true)
            setRes(await testEmailAction({ from: channel === 'airbnb' ? 'automated@airbnb.com' : 'noreply@booking.com', subject, text }))
            setBusy(false)
          }}
          className={`${cls.btnSm} self-start`}
        >
          {busy ? 'Leyendo…' : 'Probar'}
        </button>
        {p && (
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 rounded-lg border border-cream/10 p-3 text-[13px]">
            <dt className="text-muted">Tipo</dt><dd>{p.kind === 'otro' ? 'No es una reserva (se ignora)' : p.kind}</dd>
            <dt className="text-muted">Código</dt><dd>{p.code ?? '—'}</dd>
            <dt className="text-muted">Llegada → salida</dt><dd>{p.checkIn ? formatDate(p.checkIn) : '—'} → {p.checkOut ? formatDate(p.checkOut) : '—'}</dd>
            <dt className="text-muted">Huésped</dt><dd>{p.guestName ?? '—'}{p.guests ? ` · ${p.guests} pers.` : ''}</dd>
            <dt className="text-muted">Monto</dt><dd>{p.total ? formatCLP(p.total) : '—'}</dd>
            <dt className="text-muted">Cabaña</dt><dd className={res?.cabin ? '' : 'text-amber-light'}>{res?.cabin ?? 'No la reconocí: agrega el nombre del anuncio abajo'}</dd>
            {p.missing.length > 0 && p.kind !== 'otro' && <><dt className="text-muted">Falta</dt><dd className="text-[#F4B4AC]">{p.missing.join(', ')}</dd></>}
          </dl>
        )}
      </div>
    </details>
  )
}

export function EmailInbox({ script, missing, lastAt, rows }: Props) {
  const { run, cabins } = useAdmin()
  const [copied, setCopied] = useState(false)
  const [pick, setPick] = useState<Record<string, string>>({})

  if (missing)
    return <p className="rounded-xl border border-amber/30 bg-amber/10 px-3.5 py-2.5 text-[13px] text-amber-light">Falta aplicar el SQL de correos en Supabase (archivo 20261231140000_channel_emails.sql).</p>

  return (
    <div className="flex flex-col gap-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        {lastAt ? <Badge tone="green">Funcionando · último correo {when(lastAt)}</Badge> : <Badge tone="gray">Todavía no llega ningún correo</Badge>}
      </div>
      <ol className="list-decimal space-y-1.5 pl-5 text-sub">
        <li>Entra a <strong className="text-cream">script.google.com</strong> con la cuenta de Gmail que recibe los correos de Airbnb y Booking. Si ya tienes el proyecto <strong className="text-cream">Altos_sync</strong>, ábrelo (este script lo reemplaza); si no, crea un <strong className="text-cream">Proyecto nuevo</strong>.</li>
        <li>Borra lo que aparece, pega el script de abajo y guarda (ícono de disquete).</li>
        <li>Arriba elige la función <strong className="text-cream">instalar</strong> y toca <strong className="text-cream">Ejecutar</strong>. Google te pedirá permiso para leer el correo: acéptalo (el script solo busca correos de airbnb.com y booking.com).</li>
        <li>Listo: revisa el correo cada minuto. Cuando llegue una reserva, aparece aquí y en el calendario.</li>
      </ol>
      {script ? (
        <div className="flex flex-col gap-2">
          <textarea readOnly value={script} rows={8} aria-label="Script para Google" onFocus={(e) => e.currentTarget.select()} className={`${cls.input} h-auto py-2.5 font-mono text-[11px] leading-relaxed`} />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={async () => {
                await navigator.clipboard.writeText(script)
                setCopied(true)
                setTimeout(() => setCopied(false), 2000)
              }}
              className={cls.btnSm}
            >
              {copied ? '¡Copiado!' : 'Copiar script'}
            </button>
            <button
              type="button"
              onClick={() => {
                if (window.confirm('¿Cambiar la clave? El script que ya instalaste deja de funcionar hasta que pegues el nuevo.')) run(() => rotateInboxTokenAction())
              }}
              className={cls.ghostSm}
            >
              Cambiar clave
            </button>
          </div>
          <p className="text-xs text-muted">El script lleva una clave privada: no lo compartas. Si se filtra, toca «Cambiar clave».</p>
        </div>
      ) : (
        <p className="text-[13px] text-[#F4B4AC]">No se pudo crear la clave (falta la tabla app_secrets).</p>
      )}

      <p className="text-xs leading-relaxed text-muted">
        Si un correo no se puede leer, te avisamos al celular y en Errores, y la reserva igual llega por la sincronización de calendario. Las reservas leídas del correo se ven como Airbnb/Booking con nombre, código y monto, bloquean la web al instante y la otra plataforma en su próxima lectura (te avisamos para que toques «Importar ahora»).
      </p>

      <Tester />

      {rows.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-[1.5px] text-muted">Últimos correos de reservas</h3>
          <ul className="flex flex-col divide-y divide-cream/[0.06] rounded-xl bg-ink">
            {rows.map((r) => {
              const s = STATUS[r.status] ?? STATUS.pendiente
              const p = r.parsed
              return (
                <li key={r.id} className="flex flex-col gap-2 p-3.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">{r.subject || '(sin asunto)'}</span>
                      <span className="block text-xs text-muted">
                        {r.channel === 'booking' ? 'Booking.com' : 'Airbnb'} · {r.kind} · {when(r.created_at)}
                        {p?.code ? ` · ${p.code}` : ''}
                        {p?.checkIn && p?.checkOut ? ` · ${formatDate(p.checkIn)} → ${formatDate(p.checkOut)}` : ''}
                      </span>
                    </span>
                    <Badge tone={s.tone}>{s.label}</Badge>
                  </div>
                  {r.status === 'ignorado' && r.error && <p className="text-xs text-muted">{r.error}</p>}
                  {r.body && (
                    <details>
                      <summary className="cursor-pointer text-xs text-muted hover:text-cream">Ver texto del correo</summary>
                      <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap rounded-lg border border-cream/10 p-3 text-[11px] leading-relaxed text-sub">{r.body.slice(0, 8000)}</pre>
                    </details>
                  )}
                  {r.status === 'fallido' && (
                    <>
                      <p className="text-[13px] text-[#F4B4AC]">{r.error}</p>
                      <div className="flex flex-wrap items-center gap-2">
                        <select value={pick[r.id] ?? ''} onChange={(e) => setPick({ ...pick, [r.id]: e.target.value })} aria-label="Cabaña" className={`${cls.input} h-9 w-auto py-0 text-[13px]`}>
                          <option value="">Cabaña: detectar</option>
                          {cabins.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </select>
                        <button type="button" onClick={() => run(() => retryInboundAction(r.message_id, pick[r.id]))} className={cls.btnSm}>Registrar de nuevo</button>
                        <button type="button" onClick={() => run(() => dismissInboundAction(r.message_id))} className={cls.ghostSm}>Descartar</button>
                      </div>
                    </>
                  )}
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </div>
  )
}
