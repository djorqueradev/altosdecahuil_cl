'use client'

import { useState } from 'react'
import { DatePicker } from '@/components/date-picker'
import { addDays, diffDays, formatDate, todayInChile } from '@/lib/dates'
import { formatCLP } from '@/lib/money'
import { clearChannelGuestAction, deleteBlockAction, moveBlockCabinAction, openDatesAction, saveChannelGuestAction, updateBlockAction } from '../actions'
import { BlockFields, blockInput, cleanGuest, EMPTY_GUEST, GuestFields } from './block-form'
import { useAdmin } from './admin-provider'
import { balanceHow, stayMessages, waLink } from './guest-messages'
import { MessageButtons } from './message-buttons'
import { Drawer } from './drawer'
import { BLOCK_CATEGORIES, CHANNEL_NAME, CONTACT_CHANNELS, KIND_LABEL, type BlockCategory, type BlockGuest, type CalItem } from './model'
import { cls } from './ui'
import { WaLink } from './wa-link'

const CHANNEL_LINK: Record<string, string> = {
  booking: 'https://admin.booking.com',
  airbnb: 'https://www.airbnb.cl/hosting/reservations',
  hospitable: 'https://my.hospitable.com/inbox',
}

/** Formulario para abrir (liberar) noches de un bloqueo o de un cierre de Booking/Airbnb. */
function OpenDatesForm({ item, warn, onDone }: { item: CalItem; warn?: string; onDone: () => void }) {
  const { run } = useAdmin()
  const today = todayInChile()
  const first0 = item.start < today ? today : item.start
  const [first, setFirst] = useState(first0)
  const [last, setLast] = useState(addDays(item.end, -1))
  const [busy, setBusy] = useState(false)
  const nights = first && last && last >= first ? diffDays(first, last) + 1 : 0

  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-cream/10 p-4">
      <h3 className="text-sm font-semibold">Abrir fechas</h3>
      <p className="text-[13px] leading-relaxed text-muted">
        Las noches que abras quedan disponibles en la web y se informan libres a Booking y Airbnb. Si después aparece una reserva nueva en esas fechas, se respeta.
      </p>
      <div className="grid grid-cols-2 gap-3">
        <div className={cls.label}>
          <span aria-hidden="true">Primera noche</span>
          <DatePicker aria-label="Primera noche" value={first} min={first0} onChange={setFirst} className={`${cls.input} flex items-center`} />
        </div>
        <div className={cls.label}>
          <span aria-hidden="true">Última noche</span>
          <DatePicker aria-label="Última noche" value={last} min={first} openTo={first} onChange={setLast} className={`${cls.input} flex items-center`} />
        </div>
      </div>
      {warn && <p className="rounded-xl border border-amber/30 bg-amber/10 px-3.5 py-2.5 text-[13px] text-amber-light">{warn}</p>}
      <button
        type="button"
        disabled={busy || !nights}
        onClick={async () => {
          if (warn && !window.confirm('¿Seguro que no es una reserva real? Si la abres, otra persona podría reservar esas noches.')) return
          setBusy(true)
          const r = await run(() => openDatesAction(item.cabinId, first, last))
          setBusy(false)
          if (r.ok) onDone()
        }}
        className={`${cls.btnSm} self-start`}
      >
        Abrir {nights ? `${nights} ${nights === 1 ? 'noche' : 'noches'}` : 'fechas'}
      </button>
    </section>
  )
}

/** Editar el tipo del bloqueo y los datos del cliente. */
function EditBlockForm({ item, onDone }: { item: CalItem; onDone: () => void }) {
  const { run } = useAdmin()
  const [category, setCategory] = useState<BlockCategory | null>(item.category ?? (item.kind === 'offline' ? 'reserva' : 'otro'))
  const [reason, setReason] = useState(item.category === 'reserva' ? '' : item.reason ?? '')
  const [guest, setGuest] = useState<BlockGuest>({ ...EMPTY_GUEST, ...(item.guest ?? {}), phone: item.guest?.phone || EMPTY_GUEST.phone, guests: item.guest?.guests ?? 2, channel: item.guest?.channel || 'whatsapp' })
  const [busy, setBusy] = useState(false)
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        if (!item.blockId || !category) return
        setBusy(true)
        const r = await run(() => updateBlockAction(item.blockId!, blockInput(category, reason, guest)))
        setBusy(false)
        if (r.ok) onDone()
      }}
      className="flex flex-col gap-5 rounded-2xl border border-cream/10 p-4"
    >
      <BlockFields category={category} setCategory={setCategory} reason={reason} setReason={setReason} guest={guest} setGuest={setGuest} />
      <div className="flex gap-2">
        <button type="submit" disabled={busy || !category || (category === 'reserva' && !guest.name.trim())} className={cls.btnSm}>{busy ? 'Guardando…' : 'Guardar'}</button>
        <button type="button" onClick={onDone} className={cls.ghostSm}>Cancelar</button>
      </div>
    </form>
  )
}

/** Datos del huésped de una reserva (o cierre) que llegó del calendario de Airbnb/Booking. */
function ChannelGuestForm({ item, onDone, onCancel }: { item: CalItem; onDone: () => void; onCancel: () => void }) {
  const { run } = useAdmin()
  const fromChannel = item.channel === 'hospitable' && !CHANNEL_NAMES.includes(item.label) ? item.label : ''
  const [guest, setGuest] = useState<BlockGuest>({ ...EMPTY_GUEST, name: fromChannel, ...(item.guest ?? {}), phone: item.guest?.phone || EMPTY_GUEST.phone, guests: item.guest?.guests ?? 2 })
  const [busy, setBusy] = useState(false)
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        if (!item.eventId) return
        setBusy(true)
        const r = await run(() => saveChannelGuestAction(item.eventId!, cleanGuest(guest)))
        setBusy(false)
        if (r.ok) onDone()
      }}
      className="flex flex-col gap-5 rounded-2xl border border-cream/10 p-4"
    >
      <GuestFields guest={guest} setGuest={setGuest} showContact={false} />
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy || !guest.name.trim()} className={cls.btnSm}>{busy ? 'Guardando…' : 'Guardar'}</button>
        <button type="button" onClick={onCancel} className={cls.ghostSm}>Cancelar</button>
        {item.guest && (
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              if (!window.confirm('¿Borrar los datos de este huésped? Las fechas siguen como las informa el canal.')) return
              setBusy(true)
              const r = await run(() => clearChannelGuestAction(item.eventId!))
              setBusy(false)
              if (r.ok) onDone()
            }}
            className={cls.ghostSm}
          >
            Borrar datos
          </button>
        )}
      </div>
    </form>
  )
}

const CHANNEL_NAMES: string[] = Object.values(CHANNEL_NAME)

function GuestCard({ g, item, cabinName }: { g: BlockGuest; item: CalItem; cabinName: string }) {
  const { times } = useAdmin()
  const balance = Math.max(0, g.total - g.paid)
  const channel = CONTACT_CHANNELS.find((c) => c.id === g.channel)?.label
  const messages = stayMessages({
    name: g.name.split(' ')[0],
    cabin: cabinName,
    checkIn: item.start,
    checkOut: item.end,
    times,
    today: todayInChile(),
    total: g.total,
    paid: g.paid,
    balanceHow: balanceHow('otro', '', false),
  }).filter((m) => m.id !== 'confirmacion' || item.kind === 'offline') // Airbnb y Booking ya le confirmaron
  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-[#7B5EA7]/40 bg-[#7B5EA7]/[0.07] p-4 text-sm">
      <div>
        <p className="text-xs text-muted">Cliente</p>
        <p className="mt-0.5 text-base font-semibold">{g.name || 'Sin nombre'}</p>
        <p className="text-xs text-muted">{[g.guests ? `${g.guests} ${g.guests === 1 ? 'persona' : 'personas'}` : '', channel ? `reservó por ${channel}` : '', g.arrivalTime ? `llega ${g.arrivalTime}` : ''].filter(Boolean).join(' · ')}</p>
      </div>
      {(g.phone || g.email) && (
        <div className="flex flex-wrap gap-2">
          {g.phone && <WaLink href={waLink(g.phone, '')} className={cls.btnSm}>WhatsApp {g.phone}</WaLink>}
          {g.phone && <a href={`tel:${g.phone.replace(/[^\d+]/g, '')}`} className={cls.ghostSm}>Llamar</a>}
          {g.email && <a href={`mailto:${g.email}`} className={cls.ghostSm}>{g.email}</a>}
        </div>
      )}
      {g.phone && <MessageButtons phone={g.phone} messages={messages} />}
      {g.total > 0 && (
        <div className="grid grid-cols-3 gap-2 rounded-xl bg-ink p-3">
          <div><p className="text-xs text-muted">Total</p><p className="font-semibold tabular-nums">{formatCLP(g.total)}</p></div>
          <div><p className="text-xs text-muted">Pagado</p><p className="font-semibold tabular-nums">{formatCLP(g.paid)}</p></div>
          <div><p className="text-xs text-muted">Saldo</p><p className={`font-semibold tabular-nums ${balance ? 'text-amber-light' : 'text-[#A7E3BC]'}`}>{balance ? formatCLP(balance) : 'Pagada'}</p></div>
        </div>
      )}
      {g.notes && <p className="whitespace-pre-line rounded-xl bg-ink p-3 text-[13px] leading-relaxed text-sub">{g.notes}</p>}
    </section>
  )
}

/** Detalle de un bloqueo, de un cierre o de una reserva importada de Booking/Airbnb. */
export function ItemDetail({ item, cabinName, onClose }: { item: CalItem; cabinName: string; onClose: () => void }) {
  const { run, openBlock, cabins } = useAdmin()
  const [busy, setBusy] = useState(false)
  const [showOpen, setShowOpen] = useState(false)
  const [editing, setEditing] = useState(false)
  const nights = diffDays(item.start, item.end)
  const isOffline = item.kind === 'offline'
  const isBlock = item.kind === 'block' || isOffline
  const isClosed = item.kind === 'closed'
  const viaHospitable = item.channel === 'hospitable'
  const channel = item.channel && !viaHospitable ? CHANNEL_NAME[item.channel] : KIND_LABEL[item.kind]
  const airbnbUrl = item.channel === 'airbnb' && item.code ? `${CHANNEL_LINK.airbnb}/details/${item.code}` : undefined
  const canAddGuest = !isBlock && !!item.eventId
  const nightLabels = (isBlock && !isOffline) || isClosed
  const title = isOffline ? 'Reserva por fuera' : isBlock ? 'Fechas bloqueadas' : isClosed ? `Cerrado en ${channel}` : `Reserva de ${channel}`

  return (
    <Drawer open onClose={onClose} title={title} subtitle={cabinName} width={460}>
      <div className="flex flex-col gap-5">
        <section className="grid grid-cols-2 gap-3 rounded-2xl bg-ink p-4 text-sm">
          <div><p className="text-xs text-muted">{nightLabels ? 'Primera noche' : 'Llegada'}</p><p className="mt-0.5 font-semibold">{formatDate(item.start)}</p></div>
          <div><p className="text-xs text-muted">{nightLabels ? 'Última noche' : 'Salida'}</p><p className="mt-0.5 font-semibold">{formatDate(nightLabels ? addDays(item.end, -1) : item.end)}</p></div>
          <div><p className="text-xs text-muted">Noches</p><p className="mt-0.5 font-semibold">{nights}</p></div>
          {isBlock && !isOffline && <div><p className="text-xs text-muted">Motivo</p><p className="mt-0.5 font-semibold">{BLOCK_CATEGORIES.find((c) => c.id === item.category && c.id !== 'otro')?.label ?? item.reason}{item.category && item.category !== 'otro' && item.reason && !BLOCK_CATEGORIES.some((c) => c.label === item.reason) ? ` · ${item.reason}` : ''}</p></div>}
          {viaHospitable && <div className="col-span-2"><p className="text-xs text-muted">Huésped</p><p className="mt-0.5 font-semibold">{item.label}</p></div>}
          {item.code && <div className="col-span-2"><p className="text-xs text-muted">Código en {channel}</p><p className="mt-0.5 font-semibold tracking-wide">{item.code}</p></div>}
        </section>

        {isOffline && !editing && (item.guest?.name || item.guest?.phone ? <GuestCard g={item.guest} item={item} cabinName={cabinName} /> : (
          <p className="rounded-2xl border border-[#7B5EA7]/40 bg-[#7B5EA7]/[0.07] p-4 text-sm text-sub">Esta reserva aún no tiene los datos del cliente. Tócala en «Editar datos de la reserva» para agregar nombre, teléfono y monto.</p>
        ))}
        {isOffline && !editing && item.blockId && cabins.filter((c) => c.id !== item.cabinId).map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={async () => {
              if (!window.confirm(`¿Mover esta reserva a ${c.name}? Solo se puede si está libre esas noches.`)) return
              const r = await run(() => moveBlockCabinAction(item.blockId!, c.id))
              if (r.ok) onClose()
            }}
            className={`${cls.ghostSm} self-start`}
          >
            Mover a {c.name}
          </button>
        ))}
        {isBlock && (editing ? (
          <EditBlockForm item={item} onDone={() => { setEditing(false); onClose() }} />
        ) : (
          <button type="button" onClick={() => setEditing(true)} className={`${cls.ghostSm} self-start`}>
            {isOffline ? 'Editar datos de la reserva' : 'Editar motivo / agregar datos del cliente'}
          </button>
        ))}
        {isBlock && !editing && (
          <>
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                if (!item.blockId || !window.confirm(isOffline ? '¿Eliminar esta reserva por fuera? Las fechas quedarán disponibles para reservar.' : '¿Quitar todo este bloqueo? Las fechas quedarán disponibles para reservar.')) return
                setBusy(true)
                const r = await run(() => deleteBlockAction(item.blockId!))
                setBusy(false)
                if (r.ok) onClose()
              }}
              className={`${cls.danger} self-start`}
            >
              {isOffline ? 'Eliminar reserva (libera las fechas)' : 'Quitar todo el bloqueo'}
            </button>
            <OpenDatesForm item={item} onDone={onClose} />
          </>
        )}

        {canAddGuest && (editing ? (
          <ChannelGuestForm item={item} onDone={onClose} onCancel={() => setEditing(false)} />
        ) : (
          <>
            {item.guest && <GuestCard g={item.guest} item={item} cabinName={cabinName} />}
            {isClosed && <p className="text-sm leading-relaxed text-sub">¿Es una reserva? Agrega los datos del huésped y estas noches quedan como <strong className="text-cream">reserva de {channel}</strong>: se bloquean en la web y en el otro canal, y te avisamos antes de que lleguen.</p>}
            <button type="button" onClick={() => setEditing(true)} className={`${item.guest ? cls.ghostSm : cls.btnSm} self-start`}>
              {item.guest ? 'Editar datos del huésped' : 'Agregar datos del huésped'}
            </button>
          </>
        ))}

        {isClosed && !editing && (
          <>
            <p className="text-sm leading-relaxed text-sub">
              {channel} tiene estas noches <strong className="text-cream">cerradas</strong>, pero no es una reserva. Puede ser que no hayas abierto esas fechas allá
              {item.channel === 'booking' ? ' (por ejemplo, "habitaciones a la venta" en 0)' : ''}, o que las bloqueaste en {channel}.
            </p>
            <p className="text-sm leading-relaxed text-sub">
              Estos cierres no se copian: donde la {cabinName} esté libre, <strong className="text-cream">sigue a la venta</strong>. Si no quieres recibir a nadie, bloquéala aquí y se cierra en todos lados. Si fue un error, ábrela en {channel}.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => openBlock({ cabinId: item.cabinId, firstNight: item.start < todayInChile() ? todayInChile() : item.start, lastNight: addDays(item.end, -1) })}
                className={cls.btnSm}
              >
                Bloquear {cabinName} en todos lados
              </button>
              <a href={item.channelUrl ?? CHANNEL_LINK[item.channel ?? 'booking']} target="_blank" rel="noreferrer" className={cls.ghostSm}>{item.channel === 'airbnb' ? `${cabinName} en Airbnb` : `Ir a ${channel}`} ↗</a>
            </div>
            <OpenDatesForm item={item} onDone={onClose} />
          </>
        )}

        {!isBlock && !isClosed && !editing && (
          <>
            <p className="text-sm leading-relaxed text-sub">
              {viaHospitable
                ? `Reserva hecha en ${channel}. Los mensajes con el huésped y el detalle del pago están en Hospitable.`
                : airbnbUrl
                ? `Airbnb no nos manda el nombre del huésped. Abre la reserva allá y ${item.guest ? 'revisa sus datos y mensajes.' : 'cópialo aquí con «Agregar datos del huésped».'}`
                : `Esta reserva viene del calendario de ${channel}, que solo nos informa las fechas. Los mensajes y el pago se ven allá; los datos del huésped los puedes agregar aquí.`}
            </p>
            <a href={airbnbUrl ?? CHANNEL_LINK[item.channel ?? item.kind]} target="_blank" rel="noreferrer" className={`${cls.btnSm} self-start`}>Abrir {airbnbUrl ? 'esta reserva en Airbnb' : viaHospitable ? 'Hospitable' : channel} ↗</a>
            {item.channel === 'booking' &&
              (showOpen ? (
                <OpenDatesForm
                  item={item}
                  onDone={onClose}
                  warn="Booking no distingue reservas de fechas cerradas. Abre estas noches solo si confirmaste en el extranet que NO hay una reserva."
                />
              ) : (
                <button type="button" onClick={() => setShowOpen(true)} className="self-start text-[13px] text-muted underline underline-offset-2 hover:text-cream">
                  ¿No es una reserva? Abrir estas fechas
                </button>
              ))}
          </>
        )}
      </div>
    </Drawer>
  )
}
