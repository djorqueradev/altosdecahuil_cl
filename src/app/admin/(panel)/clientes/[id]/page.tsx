import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { IconChat, IconMail } from '@/components/icons'
import { formatDate, formatDateShort, todayInChile } from '@/lib/dates'
import { bookingPartyLabel } from '@/lib/guests'
import { formatCLP } from '@/lib/money'
import { OpenDetail } from '../../../_components/clickable'
import { STATUS } from '../../../_components/model'
import { Badge, Card, cls, Stat } from '../../../_components/ui'
import { WaLink } from '../../../_components/wa-link'
import { loadClient, stayKey, whatsappLink, type ClientBooking } from '../../../_lib/clients'
import { EVENT, listSentEmails } from '../../../_lib/sent-emails'
import { toAdminBooking } from '../../../_lib/queries'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Cliente' }

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('') || '?'

/** Abre el detalle que corresponde: la reserva o, si es por fuera, el bloqueo con sus datos. */
const detailOf = (b: ClientBooking) => (b.offline ? { item: b.offline, cabinName: b.cabins?.name } : { booking: toAdminBooking(b) })

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 py-2.5 sm:flex-row sm:justify-between sm:gap-6">
      <dt className="text-[13px] text-muted">{label}</dt>
      <dd className="text-[15px] sm:text-right">{children}</dd>
    </div>
  )
}

export default async function ClientPage(props: PageProps<'/admin/clientes/[id]'>) {
  const { id } = await props.params
  const today = todayInChile()
  const c = await loadClient(id, today)
  if (!c) notFound()

  const first = c.name.split(' ')[0]
  const wa = c.phone ? whatsappLink(c.phone, `Hola ${first}, te escribimos de Altos de Cahuil.`) : null
  const upcoming = c.current ?? c.nextStay
  const upcomingAll = upcoming ? c.bookings.filter((b) => b.status === 'confirmed' && stayKey(b) === stayKey(upcoming)) : []
  const notes = c.bookings.filter((b) => b.notes).map((b) => ({ code: b.code, date: b.check_in, text: b.notes! }))
  const internal = c.bookings.filter((b) => b.internal_notes).map((b) => ({ id: b.id, code: b.offline ? `${b.cabins?.name} · ${formatDateShort(b.check_in)}` : b.code, text: b.internal_notes! }))
  const arrival = c.bookings.find((b) => b.arrival_window)?.arrival_window
  const mails = c.email
    ? await listSentEmails()
        .then((l) => l.filter((m) => (m.to ?? []).some((t) => t.toLowerCase() === c.email.toLowerCase())))
        .catch(() => null)
    : []

  return (
    <>
      <Link href="/admin/clientes" className="fx-link mb-4 inline-block text-sm text-amber">← Clientes</Link>

      {/* Encabezado */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-5">
        <div className="flex min-w-0 items-center gap-4">
          <span aria-hidden="true" className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-surface-2 text-xl font-bold text-amber-light">
            {initials(c.name)}
          </span>
          <div className="min-w-0">
            <h1 className="truncate text-[26px] font-semibold leading-tight md:text-[30px]">{c.name}</h1>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {c.current && <Badge tone="green">Hospedado ahora</Badge>}
              {!c.current && c.nextStay && <Badge tone="blue">Llega el {formatDate(c.nextStay.check_in)}</Badge>}
              {c.stays >= 2 && <Badge tone="amber">Cliente frecuente · {c.stays} estadías</Badge>}
              {c.stays === 1 && <Badge>1 estadía</Badge>}
              {c.pets && <Badge>Viaja con mascota</Badge>}
              {c.stays === 0 && <Badge tone="red">Aún no completa una reserva</Badge>}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {wa && (
            <WaLink href={wa} className={cls.btn}>
              <IconChat size={18} /> WhatsApp
            </WaLink>
          )}
          {c.phone && <a href={`tel:${c.phone.replace(/\s/g, '')}`} className={cls.ghost}>Llamar</a>}
          {c.email && (
            <a href={`mailto:${c.email}`} className={cls.ghost}>
              <IconMail size={16} /> Correo
            </a>
          )}
        </div>
      </div>

      {/* Números */}
      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Estadías" value={c.stays} hint={c.firstStay ? `Primera: ${formatDateShort(c.firstStay)}` : undefined} />
        <Stat label="Noches" value={c.nights} />
        <Stat label="Total pagado" value={formatCLP(c.spent)} tone="amber" hint={c.stays ? `${formatCLP(Math.round(c.spent / c.stays))} por estadía` : undefined} />
        <Stat label="Cancelaciones" value={c.cancelled} hint={c.attempts ? `${c.attempts} ${c.attempts === 1 ? 'intento' : 'intentos'} sin pagar` : undefined} tone={c.cancelled ? 'red' : undefined} />
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="flex flex-col gap-5">
          {upcoming && (
            <Card title={c.current ? 'Estadía en curso' : 'Próxima estadía'}>
              <div className="flex flex-col gap-5">
                {upcomingAll.map((b) => (
                  <OpenDetail key={b.id} {...detailOf(b)} className="-m-2 rounded-xl p-2">
                    <p className="text-[18px] font-semibold">
                      {b.cabins?.name} · {formatDate(b.check_in)} → {formatDate(b.check_out)}
                    </p>
                    <p className="mt-1 text-sm text-sub">
                      {b.nights} {b.nights === 1 ? 'noche' : 'noches'} · {bookingPartyLabel(b)} · {formatCLP(b.total)}
                      {b.amount_paid < b.total && <span className="text-amber-light"> · saldo {formatCLP(b.total - b.amount_paid)}</span>}
                    </p>
                    <p className="mt-2 text-[13px] text-amber">{b.offline ? 'Ver reserva por fuera' : `Ver reserva ${b.code}`} →</p>
                  </OpenDetail>
                ))}
              </div>
            </Card>
          )}

          <Card title={`Historial (${c.bookings.length})`} pad={false}>
            <ul className="divide-y divide-cream/[0.06]">
              {c.bookings.map((b) => {
                const st = STATUS[b.status] ?? { label: b.status, tone: 'gray' as const }
                return (
                  <li key={b.id}>
                    <OpenDetail {...detailOf(b)} className="flex items-center gap-4 px-5 py-3.5">
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold">
                          {formatDateShort(b.check_in)} → {formatDateShort(b.check_out)} · {b.cabins?.name}
                        </span>
                        <span className="block truncate text-[13px] text-muted">
                          {b.code} · {b.nights} {b.nights === 1 ? 'noche' : 'noches'} · {bookingPartyLabel(b)} · {b.source === 'manual' ? 'Ingresada a mano' : b.source === 'airbnb' ? 'Airbnb' : b.source === 'booking' ? 'Booking.com' : 'Web'}
                        </span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span className="block text-sm font-semibold tabular-nums">{formatCLP(b.total)}</span>
                        <Badge tone={st.tone}>{st.label}</Badge>
                      </span>
                    </OpenDetail>
                  </li>
                )
              })}
            </ul>
          </Card>

          {notes.length > 0 && (
            <Card title="Lo que nos contó">
              <ul className="flex flex-col gap-3">
                {notes.map((n) => (
                  <li key={n.code} className="rounded-xl bg-ink px-4 py-3">
                    <p className="whitespace-pre-line text-[15px]">“{n.text}”</p>
                    <p className="mt-1 text-xs text-muted">Reserva {n.code} · {formatDateShort(n.date)}</p>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>

        <div className="flex flex-col gap-5">
          <Card title="Datos">
            <dl className="-my-2.5 divide-y divide-cream/[0.06]">
              <Row label="Correo">{c.email ? <a href={`mailto:${c.email}`} className="fx-link break-all text-amber">{c.email}</a> : '—'}</Row>
              <Row label="Teléfono">{c.phone || '—'}</Row>
              <Row label="RUT o pasaporte">{c.document || '—'}</Row>
              <Row label="Grupo habitual">{c.usualParty || '—'}</Row>
              <Row label="Suele llegar">{arrival || '—'}</Row>
              <Row label="Cliente desde">{formatDateShort(c.since.slice(0, 10))}</Row>
              {c.lastStay && <Row label="Última estadía">{formatDateShort(c.lastStay)}</Row>}
            </dl>
          </Card>

          <Card title="Correos que le llegaron" pad={false}>
            {mails === null ? (
              <p className="p-5 text-sm text-muted">No se pudieron leer los correos de Resend. Revisa la pestaña Correos enviados.</p>
            ) : mails.length === 0 ? (
              <p className="p-5 text-sm text-muted">{c.email ? 'Todavía no se le ha enviado ningún correo.' : 'No tiene correo registrado.'}</p>
            ) : (
              <ul className="divide-y divide-cream/[0.06]">
                {mails.map((m) => {
                  const st = EVENT[m.last_event ?? ''] ?? { label: m.last_event ?? 'Enviado', tone: 'gray' as const }
                  return (
                    <li key={m.id}>
                      <Link href={`/admin/clientes/correos/${m.id}`} className="flex items-center gap-3 px-5 py-3 transition-colors hover:bg-cream/[0.035]">
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[14px] font-semibold">{m.subject}</span>
                          <span className="block text-xs text-muted">
                            {new Date(m.created_at).toLocaleString('es-CL', { timeZone: 'America/Santiago', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}
                          </span>
                        </span>
                        <Badge tone={st.tone}>{st.label}</Badge>
                      </Link>
                    </li>
                  )
                })}
              </ul>
            )}
          </Card>

          {internal.length > 0 && (
            <Card title="Notas internas">
              <ul className="flex flex-col gap-3 text-[14px] text-sub">
                {internal.map((n) => (
                  <li key={n.id}>
                    <p className="text-xs font-semibold text-muted">{n.code}</p>
                    <p className="mt-0.5 whitespace-pre-line">{n.text}</p>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-xs text-muted">Se editan desde cada reserva.</p>
            </Card>
          )}
        </div>
      </div>
    </>
  )
}
