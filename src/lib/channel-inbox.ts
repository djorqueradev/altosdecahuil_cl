import 'server-only'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { addDays, diffDays, formatDate, todayInChile } from './dates'
import { formatCLP } from './money'
import { supabaseAdmin } from './supabase/admin'
import { isRangeFree } from './data'
import { autoResolve, logError } from './errors'
import { notifyAdmins } from './push'
import { matchCabin, parseChannelEmail, splitName, type CabinHint, type Channel, type ParsedEmail } from './channel-email'

/**
 * Reservas de Airbnb y Booking leídas desde sus correos (opción a).
 * Si un correo no se puede registrar, avisa en Errores y al celular (opción b).
 * Siempre queda además la sincronización por calendario (opción c), que confirma o corrige.
 */

const KEY = 'email_inbox'
const CHANNEL_NAME: Record<Channel, string> = { airbnb: 'Airbnb', booking: 'Booking.com' }

async function readToken(): Promise<string | null | undefined> {
  const { data, error } = await supabaseAdmin().from('app_secrets').select('value').eq('key', KEY).maybeSingle()
  if (error) return undefined
  return data?.value ?? null
}
const newToken = () => randomBytes(24).toString('base64url')

export async function emailInboxToken(): Promise<string | null> {
  const t = await readToken()
  if (t === undefined) return null
  if (t) return t
  await supabaseAdmin().from('app_secrets').insert({ key: KEY, value: newToken() })
  return (await readToken()) ?? null
}

export async function rotateEmailInboxToken(): Promise<string | null> {
  const value = newToken()
  const { error } = await supabaseAdmin().from('app_secrets').upsert({ key: KEY, value }, { onConflict: 'key' })
  return error ? null : value
}

export async function isEmailInboxToken(candidate: string): Promise<boolean> {
  const t = await readToken()
  if (!t || !candidate) return false
  const a = Buffer.from(t)
  const b = Buffer.from(candidate)
  return a.length === b.length && timingSafeEqual(a, b)
}

const SINCE_KEY = 'email_inbox_since'

/**
 * Desde cuándo se leen correos: el primer contacto del script. Los anteriores no se registran
 * (esas reservas ya están en la web por el calendario y se duplicarían).
 */
export async function inboxSince(): Promise<string> {
  const db = supabaseAdmin()
  const { data } = await db.from('app_secrets').select('value').eq('key', SINCE_KEY).maybeSingle()
  if (data?.value) return data.value
  // Se activó el 31 dic 2026 a las 18:35 (Chile): lo anterior ya estaba en la web por el calendario
  const now = '2026-12-31T21:35:00.000Z'
  await db.from('app_secrets').insert({ key: SINCE_KEY, value: now })
  // Lo que llegó antes de activarlo queda como ignorado, y se limpian sus avisos en Errores
  const { data: old } = await db.from('inbound_emails').update({ status: 'ignorado', error: 'Anterior a la activación: no se lee para no duplicar reservas' }).neq('status', 'procesado').select('message_id')
  for (const r of old ?? []) await autoResolve('sincronizacion', `inbox-${r.message_id}`)
  return now
}

/** Cabañas con los nombres con que aparecen en cada canal. */
export async function cabinHints(channel: Channel | null): Promise<CabinHint[]> {
  const db = supabaseAdmin()
  const [{ data: cabins }, { data: feeds }] = await Promise.all([
    db.from('cabins').select('id, name').eq('active', true).order('sort_order'),
    db.from('channel_feeds').select('*'),
  ])
  return (cabins ?? []).map((c) => {
    const mine = (feeds ?? []).filter((f) => f.cabin_id === c.id)
    const air = mine.find((f) => f.channel === 'airbnb')
    const hints = mine
      .filter((f) => !channel || f.channel === channel)
      .flatMap((f) => String(f.listing_hint ?? '').split(/[\n;]/))
      .map((s) => s.trim())
      .filter(Boolean)
    return { id: c.id, name: c.name, hints, airbnbListingId: String(air?.ical_url ?? '').match(/ical\/(\d+)\.ics/)?.[1] ?? null }
  })
}

/** Si hay clave de Claude, completa lo que el lector normal no encontró (opcional). */
async function fillWithAI(p: ParsedEmail, subject: string, text: string, ref: string): Promise<ParsedEmail> {
  const key = process.env.ANTHROPIC_API_KEY
  if (!key || !p.missing.length || p.kind === 'otro') return p
  try {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({
        model: process.env.ANTHROPIC_MODEL || 'claude-haiku-5-5',
        max_tokens: 300,
        messages: [
          {
            role: 'user',
            content: `Correo de ${p.channel} recibido el ${ref}. Devuelve SOLO un JSON {"code":string|null,"checkIn":"YYYY-MM-DD"|null,"checkOut":"YYYY-MM-DD"|null,"guestName":string|null,"guests":number|null,"total":number|null} con el código de reserva, fechas de llegada y salida, nombre del huésped, número de personas y monto en pesos chilenos. No inventes datos.\n\nAsunto: ${subject}\n\n${text.slice(0, 8000)}`,
          },
        ],
      }),
      signal: AbortSignal.timeout(15000),
    })
    if (!res.ok) return p
    const j = await res.json()
    const raw = String(j?.content?.[0]?.text ?? '').match(/\{[\s\S]*\}/)?.[0]
    if (!raw) return p
    const ai = JSON.parse(raw)
    const isIso = (s: unknown) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s)
    const out: ParsedEmail = {
      ...p,
      code: p.code ?? (typeof ai.code === 'string' ? ai.code : null),
      checkIn: p.checkIn ?? (isIso(ai.checkIn) ? ai.checkIn : null),
      checkOut: p.checkOut ?? (isIso(ai.checkOut) ? ai.checkOut : null),
      guestName: p.guestName ?? (typeof ai.guestName === 'string' ? ai.guestName : null),
      guests: p.guests ?? (Number.isInteger(ai.guests) ? ai.guests : null),
      total: p.total ?? (Number.isFinite(ai.total) && ai.total > 0 ? Math.round(ai.total) : null),
    }
    out.missing = p.missing.filter((m) => (m === 'código de reserva' ? !out.code : m === 'fecha de llegada' ? !out.checkIn : m === 'fecha de salida' ? !out.checkOut : true))
    return out
  } catch {
    return p
  }
}

export type InboundMessage = { id: string; from: string; subject: string; date?: string; text: string }
export type ProcessResult = { id: string; status: 'procesado' | 'fallido' | 'ignorado' | 'duplicado'; message: string; bookingId?: string }

const isOverlap = (e: { code?: string; message?: string } | null) => !!e && (e.code === '23P01' || /bookings_no_overlap|exclusion/i.test(e.message ?? ''))

/** Qué otra cabaña está libre esas noches (para proponer el cambio). */
export async function freeCabinFor(cabinId: string, checkIn: string, checkOut: string): Promise<{ id: string; name: string } | null> {
  const db = supabaseAdmin()
  const { data: cabins } = await db.from('cabins').select('id, name').eq('active', true).neq('id', cabinId).order('sort_order')
  for (const c of cabins ?? []) if (await isRangeFree(c.id, checkIn, checkOut).catch(() => false)) return c
  return null
}

async function fail(id: string, msg: InboundMessage, p: ParsedEmail | null, reason: string, extra?: Record<string, unknown>): Promise<ProcessResult> {
  await supabaseAdmin().from('inbound_emails').update({ status: 'fallido', error: reason, parsed: p }).eq('message_id', id)
  const ch = p?.channel ? CHANNEL_NAME[p.channel] : 'Airbnb/Booking'
  await logError({ category: 'sincronizacion', message: `Correo de ${ch} sin registrar: ${reason}`, context: { asunto: msg.subject, ...p, ...extra }, key: `inbox-${id}` })
  await notifyAdmins({
    title: `No pude registrar un correo de ${ch}`,
    body: `${reason}. ${p?.code ? `Código ${p.code}. ` : ''}Revísalo en Booking y Airbnb → Correos. Mientras, sigue la sincronización normal.`,
    url: '/admin/canales#correos',
    tag: `inbox-${id}`,
  })
  return { id, status: 'fallido', message: reason }
}

/**
 * Procesa un correo. `forceCabinId` sirve para registrar a mano uno que falló por no saber la cabaña.
 */
export async function processInboundEmail(msg: InboundMessage, forceCabinId?: string): Promise<ProcessResult> {
  const db = supabaseAdmin()
  const id = msg.id
  const { data: prev, error: prevErr } = await db.from('inbound_emails').select('id, status').eq('message_id', id).maybeSingle()
  if (prevErr) return { id, status: 'fallido', message: 'Falta aplicar el SQL de correos en Supabase (20261231140000_channel_emails.sql).' }
  if (prev && (prev.status === 'procesado' || prev.status === 'ignorado') && !forceCabinId) return { id, status: 'duplicado', message: 'Ya procesado' }

  let p = parseChannelEmail({ from: msg.from, subject: msg.subject, text: msg.text, date: msg.date })
  const row: Record<string, unknown> = { message_id: id, received_at: msg.date ?? null, from_addr: msg.from.slice(0, 200), subject: msg.subject.slice(0, 300), body: msg.text.slice(0, 20000), channel: p.channel, kind: p.kind }
  const since = await inboxSince()
  const old = !!msg.date && Date.parse(msg.date) < Date.parse(since)
  if (!prev) await db.from('inbound_emails').insert(old ? { ...row, status: 'ignorado', error: 'Anterior a la activación: no se lee para no duplicar reservas' } : row)
  if (old) return { id, status: 'ignorado', message: 'Anterior a la activación' }

  if (!p.channel || p.kind === 'otro') {
    await db.from('inbound_emails').update({ status: 'ignorado', parsed: p }).eq('message_id', id)
    return { id, status: 'ignorado', message: 'No es una reserva' }
  }
  p = await fillWithAI(p, msg.subject, msg.text, msg.date ?? new Date().toISOString())
  const channel = p.channel!

  const existing = p.code
    ? (await db.from('bookings').select('id, cabin_id, check_in, check_out, status, guest_first_name, guest_last_name').eq('source', channel).eq('channel_code', p.code).maybeSingle()).data
    : null

  // ---- Cancelada
  if (p.kind === 'cancelada') {
    if (!existing) {
      await db.from('inbound_emails').update({ status: 'ignorado', parsed: p, error: 'La reserva no estaba registrada desde un correo; el calendario la quitará solo.' }).eq('message_id', id)
      return { id, status: 'ignorado', message: 'No estaba registrada' }
    }
    if (existing.status !== 'cancelled') {
      await db.from('bookings').update({ status: 'cancelled', admin_alert: null, internal_notes: `Cancelada en ${CHANNEL_NAME[channel]} (correo del ${formatDate(todayInChile())}).` }).eq('id', existing.id)
      await notifyAdmins({
        title: `Cancelación en ${CHANNEL_NAME[channel]}`,
        body: `${existing.guest_first_name} ${existing.guest_last_name !== '-' ? existing.guest_last_name : ''} · ${formatDate(existing.check_in)} → ${formatDate(existing.check_out)}. Las fechas quedan libres en la web; la otra plataforma las libera en su próxima lectura.`,
        url: `/admin/calendario?mes=${existing.check_in.slice(0, 7)}`,
        tag: `cancel-${existing.id}`,
      })
    }
    await db.from('inbound_emails').update({ status: 'procesado', parsed: p, booking_id: existing.id, error: null }).eq('message_id', id)
    return { id, status: 'procesado', message: 'Reserva cancelada', bookingId: existing.id }
  }

  if (p.missing.length && p.kind === 'modificada' && !existing) {
    await db.from('inbound_emails').update({ status: 'ignorado', parsed: p, error: 'Cambio sin datos de una reserva registrada; el calendario la actualiza.' }).eq('message_id', id)
    return { id, status: 'ignorado', message: 'Cambio sin datos' }
  }
  if (p.missing.length) return fail(id, msg, p, `faltan datos (${p.missing.join(', ')})`)

  // ---- Modificada (o una confirmación de una reserva que ya teníamos)
  if (existing) {
    const { error } = await db
      .from('bookings')
      .update({
        check_in: p.checkIn,
        check_out: p.checkOut,
        status: 'confirmed',
        ...(p.guests ? { guests: p.guests } : {}),
        ...(p.total ? { total: p.total, subtotal: p.total, amount_paid: p.total, price_per_night: Math.round(p.total / Math.max(1, diffDays(p.checkIn!, p.checkOut!))) } : {}),
        ...(p.guestName ? { guest_first_name: splitName(p.guestName).first, guest_last_name: splitName(p.guestName).last } : {}),
      })
      .eq('id', existing.id)
    if (isOverlap(error)) {
      const free = await freeCabinFor(existing.cabin_id, p.checkIn!, p.checkOut!)
      return fail(id, msg, p, `las nuevas fechas se cruzan con otra reserva${free ? `; ${free.name} está libre` : ''}`)
    }
    if (error) return fail(id, msg, p, error.message)
    await db.from('inbound_emails').update({ status: 'procesado', parsed: p, booking_id: existing.id, error: null }).eq('message_id', id)
    if (p.kind === 'modificada' && (existing.check_in !== p.checkIn || existing.check_out !== p.checkOut)) {
      await notifyAdmins({ title: `Cambio de fechas en ${CHANNEL_NAME[channel]}`, body: `${p.guestName ?? 'Reserva'} ${p.code}: ahora ${formatDate(p.checkIn!)} → ${formatDate(p.checkOut!)}.`, url: `/admin/calendario?mes=${p.checkIn!.slice(0, 7)}&reserva=${existing.id}`, tag: `mod-${existing.id}` })
    }
    return { id, status: 'procesado', message: 'Reserva actualizada', bookingId: existing.id }
  }
  if (p.kind === 'modificada') {
    // Cambio de una reserva que no leímos del correo (p. ej. anterior a la activación): la sincronización por calendario la actualiza
    await db.from('inbound_emails').update({ status: 'ignorado', parsed: p, error: 'Cambio de una reserva que no estaba registrada desde un correo; el calendario la actualiza.' }).eq('message_id', id)
    return { id, status: 'ignorado', message: 'No estaba registrada' }
  }

  // ---- Nueva
  const cabinId = forceCabinId ?? matchCabin(`${msg.subject}\n${msg.text}`, await cabinHints(channel))
  if (!cabinId) return fail(id, msg, p, 'no supe a qué cabaña corresponde (agrega el nombre del anuncio en la cabaña, en Booking y Airbnb)')
  const nights = Math.max(1, diffDays(p.checkIn!, p.checkOut!))
  const name = splitName(p.guestName)
  const total = p.total ?? 0
  const now = new Date().toISOString()
  const { data: created, error } = await db
    .from('bookings')
    .insert({
      cabin_id: cabinId,
      channel_cabin_id: cabinId,
      check_in: p.checkIn,
      check_out: p.checkOut,
      guests: p.guests ?? 1,
      guest_first_name: name.first,
      guest_last_name: name.last,
      guest_email: '',
      guest_phone: '',
      price_per_night: Math.round(total / nights),
      subtotal: total,
      cleaning_fee: 0,
      total,
      amount_paid: total,
      payment_method: channel,
      status: 'confirmed',
      source: channel,
      channel_code: p.code,
      send_emails: false,
      paid_at: now,
      internal_notes: `Registrada desde el correo de ${CHANNEL_NAME[channel]}${total ? ' (monto que paga la plataforma)' : ''}.`,
      // Su propia plataforma ya la tiene bloqueada; la otra la bloquea en su próxima lectura
      ...(channel === 'airbnb' ? { airbnb_blocked_at: now } : { booking_blocked_at: now }),
    })
    .select('id')
    .single()

  if (isOverlap(error)) {
    const free = await freeCabinFor(cabinId, p.checkIn!, p.checkOut!)
    await notifyAdmins({
      title: `⚠ Reserva cruzada (${CHANNEL_NAME[channel]})`,
      body: `${p.guestName ?? 'Un huésped'} (${p.code}) reservó ${formatDate(p.checkIn!)} → ${formatDate(p.checkOut!)}, pero esas fechas ya estaban tomadas.${free ? ` ${free.name} está libre: ofrécele el cambio.` : ' No hay otra cabaña libre.'}`,
      url: '/admin/canales#correos',
      tag: `clash-${p.code}`,
    })
    return fail(id, msg, p, `se cruza con otra reserva${free ? `; ${free.name} está libre esas fechas` : ''}`, { cabinaLibre: free?.name })
  }
  if (error || !created) return fail(id, msg, p, error?.message ?? 'no se pudo guardar')

  await db.from('inbound_emails').update({ status: 'procesado', parsed: p, booking_id: created.id, error: null }).eq('message_id', id)
  // Si elegiste la cabaña a mano, recordar el número del anuncio para los próximos correos
  if (forceCabinId && p.listingIds.length) {
    const { data: feed } = await db.from('channel_feeds').select('listing_hint').eq('cabin_id', forceCabinId).eq('channel', channel).maybeSingle()
    const known = String(feed?.listing_hint ?? '').split(/[\n;]/).map((s) => s.trim()).filter(Boolean)
    const add = p.listingIds.filter((x) => !known.includes(x))
    if (feed && add.length) await db.from('channel_feeds').update({ listing_hint: [...known, ...add].join('; ') }).eq('cabin_id', forceCabinId).eq('channel', channel)
  }
  const other = channel === 'airbnb' ? 'Booking (Importar ahora)' : 'Airbnb (Actualizar)'
  await notifyAdmins({
    title: `Nueva reserva de ${CHANNEL_NAME[channel]}`,
    body: `${p.guestName ?? 'Huésped'} · ${formatDate(p.checkIn!)} → ${formatDate(p.checkOut!)} (${nights} ${nights === 1 ? 'noche' : 'noches'})${p.guests ? ` · ${p.guests} pers.` : ''}${total ? ` · ${formatCLP(total)}` : ''}. Ya está bloqueada en la web; para no esperar, actualiza ${other}.`,
    url: '/admin',
    tag: `new-${created.id}`,
  })
  return { id, status: 'procesado', message: 'Reserva registrada', bookingId: created.id }
}

export type InboundRow = {
  id: string
  message_id: string
  received_at: string | null
  subject: string | null
  channel: string | null
  kind: string | null
  status: string
  error: string | null
  booking_id: string | null
  parsed: ParsedEmail | null
  created_at: string
  body?: string | null
}

export async function loadInboundEmails(limit = 20): Promise<{ rows: InboundRow[]; missing: boolean }> {
  const { data, error } = await supabaseAdmin()
    .from('inbound_emails')
    .select('id, message_id, received_at, subject, channel, kind, status, error, booking_id, parsed, created_at, body')
    .or('status.neq.ignorado,kind.neq.otro')
    .order('created_at', { ascending: false })
    .limit(limit)
  return error ? { rows: [], missing: true } : { rows: (data ?? []) as InboundRow[], missing: false }
}

/** Último correo que llegó del script (para saber si está funcionando). */
export async function lastInboundAt(): Promise<string | null> {
  const { data } = await supabaseAdmin().from('inbound_emails').select('created_at').order('created_at', { ascending: false }).limit(1).maybeSingle()
  return data?.created_at ?? null
}

export const sinceDays = (d: number) => addDays(todayInChile(), -d)
