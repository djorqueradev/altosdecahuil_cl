// Lee los correos que mandan Airbnb y Booking.com (reserva confirmada, cancelada o modificada)
// y saca de ellos: código de reserva, fechas, huésped, personas, monto y a qué anuncio corresponde.
// Sin dependencias de servidor: se puede probar con texto de ejemplo.

export type Channel = 'airbnb' | 'booking'
export type EmailKind = 'confirmada' | 'cancelada' | 'modificada' | 'otro'

export type ParsedEmail = {
  channel: Channel | null
  kind: EmailKind
  code: string | null
  checkIn: string | null
  checkOut: string | null
  guestName: string | null
  guests: number | null
  total: number | null
  /** Número del anuncio de Airbnb (o de la propiedad en Booking) si aparece en los enlaces del correo. */
  listingIds: string[]
  /** Faltan para poder crear la reserva. */
  missing: string[]
}

export type CabinHint = { id: string; name: string; hints: string[]; airbnbListingId?: string | null }

const MONTHS: Record<string, number> = {
  ene: 1, enero: 1, jan: 1, january: 1,
  feb: 2, febrero: 2, february: 2,
  mar: 3, marzo: 3, march: 3,
  abr: 4, abril: 4, apr: 4, april: 4,
  may: 5, mayo: 5,
  jun: 6, junio: 6, june: 6,
  jul: 7, julio: 7, july: 7,
  ago: 8, agosto: 8, aug: 8, august: 8,
  sep: 9, sept: 9, set: 9, septiembre: 9, setiembre: 9, september: 9,
  oct: 10, octubre: 10, october: 10,
  nov: 11, noviembre: 11, november: 11,
  dic: 12, diciembre: 12, dec: 12, december: 12,
}
const MONTH_RE = '(ene(?:ro)?|feb(?:rero|ruary)?|mar(?:zo|ch)?|abr(?:il)?|apr(?:il)?|may(?:o)?|jun(?:io|e)?|jul(?:io|y)?|ago(?:sto)?|aug(?:ust)?|sept?(?:iembre|ember)?|set(?:iembre)?|oct(?:ubre|ober)?|nov(?:iembre|ember)?|dic(?:iembre)?|dec(?:ember)?|jan(?:uary)?)'

const pad = (n: number) => String(n).padStart(2, '0')
const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`
const validDate = (y: number, m: number, d: number) => {
  if (m < 1 || m > 12 || d < 1 || d > 31) return false
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCMonth() === m - 1
}
/** Sin año: el más cercano que no quede más de 60 días en el pasado respecto del correo. */
function withYear(m: number, d: number, y: number | null, ref: Date): string | null {
  if (y) return validDate(y, m, d) ? iso(y, m, d) : null
  const base = ref.getUTCFullYear()
  for (const yy of [base, base + 1]) {
    if (!validDate(yy, m, d)) continue
    const t = Date.UTC(yy, m - 1, d)
    if (t >= ref.getTime() - 60 * 86_400_000) return iso(yy, m, d)
  }
  return null
}
const monthOf = (s: string) => MONTHS[s.toLowerCase().replace(/\.$/, '')] ?? MONTHS[s.toLowerCase().slice(0, 3)] ?? null

/** Primera fecha que aparezca en el texto. */
export function findDate(text: string, ref: Date): string | null {
  const s = text.toLowerCase()
  const candidates: { at: number; v: string | null }[] = []
  // 2027-03-04
  for (const m of s.matchAll(/\b(20\d{2})-(\d{2})-(\d{2})\b/g)) candidates.push({ at: m.index!, v: validDate(+m[1], +m[2], +m[3]) ? iso(+m[1], +m[2], +m[3]) : null })
  // 04/03/2027 (día/mes/año, como en Chile)
  for (const m of s.matchAll(/\b(\d{1,2})\/(\d{1,2})\/(20\d{2})\b/g)) candidates.push({ at: m.index!, v: validDate(+m[3], +m[2], +m[1]) ? iso(+m[3], +m[2], +m[1]) : null })
  // 4 de marzo de 2027 · 4 mar. 2027 · 4 mar
  for (const m of s.matchAll(new RegExp(`\\b(\\d{1,2})\\s*(?:de\\s+)?${MONTH_RE}\\.?(?:,?\\s*(?:de\\s+)?(20\\d{2}))?`, 'g'))) {
    const mo = monthOf(m[2])
    if (mo) candidates.push({ at: m.index!, v: withYear(mo, +m[1], m[3] ? +m[3] : null, ref) })
  }
  // Mar 4, 2027 · March 4
  for (const m of s.matchAll(new RegExp(`\\b${MONTH_RE}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s*(20\\d{2}))?`, 'g'))) {
    const mo = monthOf(m[1])
    if (mo) candidates.push({ at: m.index!, v: withYear(mo, +m[2], m[3] ? +m[3] : null, ref) })
  }
  const ok = candidates.filter((c) => c.v).sort((a, b) => a.at - b.at)
  return ok[0]?.v ?? null
}

/** Fecha que aparece justo después de una etiqueta (Llegada, Check-in…). */
function dateAfter(text: string, label: RegExp, ref: Date, after?: string | null): string | null {
  const re = new RegExp(label.source, 'gi')
  for (const m of text.matchAll(re)) {
    let tail = text.slice(m.index! + m[0].length, m.index! + m[0].length + 120)
    // "Llegada Salida / sáb, 2 ene 2027 dom, 3 ene 2027": la salida es la primera fecha posterior a la llegada
    for (let k = 0; k < 4 && tail; k++) {
      const d = findDate(tail, ref)
      if (!d) break
      if (!after || d > after) return d
      const at = tail.search(/\d{1,2}\s*(?:de\s+)?[a-záéíóú]{3}|\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{4}/i)
      tail = at >= 0 ? tail.slice(at + 6) : ''
    }
  }
  return null
}

/** Rangos como "31 may – 1 jun 2027", "4–7 mar", "del 4 al 7 de marzo". */
function findRange(text: string, ref: Date): [string, string] | null {
  const s = text.toLowerCase()
  const dash = '\\s*(?:[–—-]|al|a|to|hasta)\\s*'
  const full = new RegExp(`\\b(\\d{1,2})\\s*(?:de\\s+)?${MONTH_RE}?\\.?(?:,?\\s*(?:de\\s+)?(20\\d{2}))?${dash}(\\d{1,2})\\s*(?:de\\s+)?${MONTH_RE}\\.?(?:,?\\s*(?:de\\s+)?(20\\d{2}))?`, 'g')
  for (const m of s.matchAll(full)) {
    const m2 = monthOf(m[5])
    const m1 = m[2] ? monthOf(m[2]) : m2
    if (!m1 || !m2) continue
    const y2 = m[6] ? +m[6] : m[3] ? +m[3] : null
    const end = withYear(m2, +m[4], y2, ref)
    if (!end) continue
    let y1 = m[3] ? +m[3] : y2 ?? +end.slice(0, 4)
    if (!m[3] && m1 > m2) y1 = +end.slice(0, 4) - 1
    const start = validDate(y1, m1, +m[1]) ? iso(y1, m1, +m[1]) : null
    if (start && start < end) return [start, end]
  }
  return null
}

const addDaysIso = (d: string, n: number) => {
  const t = new Date(d + 'T12:00:00Z')
  t.setUTCDate(t.getUTCDate() + n)
  return t.toISOString().slice(0, 10)
}

/** "$120.000", "CLP 120.000", "120.000 CLP", "$ 1.250.000" → pesos enteros. */
export function parseAmount(s: string): number | null {
  const m = s.match(/(?:clp|\$)\s*([\d][\d.,]*)|([\d][\d.,]*)\s*(?:clp|\$)/i)
  const raw = m?.[1] ?? m?.[2]
  if (!raw) return null
  const clean = raw.replace(/[.,](\d{1,2})$/, '').replace(/[.,]/g, '') // sin decimales
  const n = Number(clean)
  return Number.isFinite(n) && n > 0 && n < 100_000_000 ? n : null
}

function amountAfter(text: string, label: RegExp): number | null {
  for (const m of text.matchAll(new RegExp(label.source, 'gi'))) {
    const tail = text.slice(m.index! + m[0].length, m.index! + m[0].length + 60)
    const n = parseAmount(tail)
    if (n) return n
  }
  return null
}

function lineAfter(text: string, label: RegExp): string | null {
  for (const m of text.matchAll(new RegExp(label.source, 'gi'))) {
    const tail = text.slice(m.index! + m[0].length).replace(/^[\s:–-]+/, '')
    const line = tail.split(/\r?\n/)[0].trim()
    if (line && line.length <= 80) return line
  }
  return null
}

const cleanName = (s: string | null) => {
  if (!s) return null
  const n = s.replace(/[*_]/g, '').replace(/\s+/g, ' ').trim().replace(/[.,;:]+$/, '')
  return n && n.length >= 2 && n.length <= 80 && !/\d{3}/.test(n) ? n : null
}

export function detectChannel(from: string, text: string): Channel | null {
  if (/airbnb\./i.test(from)) return 'airbnb'
  if (/booking\.com/i.test(from)) return 'booking'
  if (/airbnb/i.test(text.slice(0, 400))) return 'airbnb'
  if (/booking\.com/i.test(text.slice(0, 400))) return 'booking'
  return null
}

export function detectKind(subject: string, text: string): EmailKind {
  const head = `${subject}\n${text.slice(0, 600)}`
  // Consultas, mensajes, solicitudes y reseñas no son reservas
  if (/^\s*(re|rv|fw|fwd):|consulta|inquiry|solicitud de reserva|reservation request|request to book|mensaje de|message from|reseña|review|pago enviado|payout|informaci[oó]n de contacto|contact (info|details)|datos de contacto|factura|invoice|comisi[oó]n|commission/i.test(subject)) return 'otro'
  if (/cancelad|cancelaci[oó]n|cancel(l)?ed|cancellation/i.test(head)) return 'cancelada'
  if (/modificad|modificaci[oó]n|cambio de fechas|cambi[oó] (las )?fechas|alteration|altered|modified|changed (the )?dates/i.test(head)) return 'modificada'
  if (/reserva confirmada|reservaci[oó]n confirmada|reservation confirmed|booking confirmed|nueva reserva|new reservation|new booking|instant book/i.test(head)) return 'confirmada'
  return 'otro'
}

export function parseChannelEmail(input: { from: string; subject: string; text: string; date?: string | Date }): ParsedEmail {
  const subject = input.subject ?? ''
  const text = (input.text ?? '').replace(/\u00a0/g, ' ')
  const all = `${subject}\n${text}`
  const ref = input.date ? new Date(input.date) : new Date()
  const channel = detectChannel(input.from ?? '', all)
  const kind = detectKind(subject, text)

  // Código
  let code: string | null = null
  if (channel === 'airbnb') code = all.match(/\b(HM[A-Z0-9]{8})\b/)?.[1] ?? null
  if (channel === 'booking') {
    code =
      all.match(/(?:n[úu]mero de (?:reserva|confirmaci[oó]n)|reserva n[º°o.]*|n\.?º de reserva|confirmation number|booking number|reservation number|booking id|id de (?:la )?reserva)[^\d\n]{0,25}(\d{8,12})/i)?.[1] ??
      subject.match(/\((\d{8,12})[,)\s]/)?.[1] ??
      null
  }

  // Fechas: primero por etiqueta, después rangos, después "llega el …" + noches
  let checkIn = dateAfter(text, /(?:fecha de )?(?:llegada|check-?in|entrada|arrival|arrives|llega)\b/, ref)
  let checkOut = dateAfter(text, /(?:fecha de )?(?:salida|check-?out|departure|departs|se va)\b/, ref, checkIn)
  if (!checkIn || !checkOut) {
    const r = findRange(subject, ref) ?? findRange(text, ref)
    if (r) {
      checkIn = checkIn ?? r[0]
      checkOut = checkOut ?? r[1]
    }
  }
  if (!checkIn) checkIn = dateAfter(subject, /(?:llega(?: el)?|arrives(?: on)?|llegada)/, ref)
  if (checkIn && !checkOut) {
    const n = all.match(/(\d{1,2})\s*(?:noches?|nights?)\b/i)
    if (n) checkOut = addDaysIso(checkIn, +n[1])
  }
  if (checkIn && checkOut && checkOut <= checkIn) checkOut = null

  // Huésped
  let guestName =
    cleanName(subject.match(/(?:reserva(?:ci[oó]n)? confirmada|nueva reserva(?: confirmada)?|reservation confirmed)\s*[-–:]\s*(.+?)\s+(?:llega|arrives|lleg)/i)?.[1] ?? null) ??
    cleanName(lineAfter(text, /(?:nombre del (?:cliente|hu[ée]sped)|nombre del titular|hu[ée]sped principal|guest name|booker name|booked by|reservado por)\s*:?/))
  if (!guestName && channel === 'airbnb') guestName = cleanName(all.match(/\n\s*([A-ZÁÉÍÓÚÑ][\wáéíóúñ'-]+(?: [A-ZÁÉÍÓÚÑ][\wáéíóúñ'-]+){0,3})\s+(?:llega|arrives)\b/)?.[1] ?? null)

  // Personas
  let guests: number | null = null
  const adults = all.match(/(\d{1,2})\s*(?:adultos?|adults?)/i)
  const kids = all.match(/(\d{1,2})\s*(?:niñ[oa]s?|children|child|menores)/i)
  if (adults) guests = +adults[1] + (kids ? +kids[1] : 0)
  else {
    const g = all.match(/(\d{1,2})\s*(?:hu[ée]spedes|hu[ée]sped|personas?|guests?)\b/i)
    if (g) guests = +g[1]
  }
  if (guests !== null && (guests < 1 || guests > 30)) guests = null

  // Monto (lo que recibe el anfitrión si aparece; si no, el total)
  const total =
    amountAfter(text, /(?:t[úu] ganas|ganas|ganancias?|recibir[áa]s|pago al anfitri[oó]n|you earn|host payout|total payout|payout)\b/) ??
    amountAfter(text, /(?:importe total|precio total|total de la reserva|total price|total amount|total \(clp\)|total)\b/)

  const missing: string[] = []
  if (!channel) missing.push('canal')
  if (!code) missing.push('código de reserva')
  if (kind !== 'cancelada') {
    if (!checkIn) missing.push('fecha de llegada')
    if (!checkOut) missing.push('fecha de salida')
  }
  const listingIds = [...new Set([...all.matchAll(/(?:\/rooms\/|\/listings\/(?:editor\/)?|listing_id=|hotel_id=|[?&]hotel(?:_id)?=)(\d{6,20})/gi)].map((m) => m[1]))]
  return { channel, kind, code, checkIn, checkOut, guestName, guests, total, listingIds, missing }
}

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')

/** A qué cabaña corresponde el correo: por ID del anuncio de Airbnb, por el nombre en el canal, o por el nombre de la cabaña. */
export function matchCabin(text: string, cabins: CabinHint[]): string | null {
  const t = norm(text)
  // Números de anuncio escritos en la cabaña (o sacados del enlace del calendario)
  const ids = (c: CabinHint) => [c.airbnbListingId, ...c.hints.filter((h) => /^\d{6,20}$/.test(h.trim()))].filter(Boolean) as string[]
  const byId = cabins.filter((c) => ids(c).some((id) => new RegExp(`(^|\\D)${id}(\\D|$)`).test(t)))
  if (byId.length === 1) return byId[0].id
  const score = cabins.map((c) => {
    let s = 0
    for (const h of c.hints.map(norm).filter((h) => h.length >= 3 && !/^\d+$/.test(h))) if (t.includes(h)) s += 2 + h.length / 100
    const n = norm(c.name)
    if (new RegExp(`(^|[^\\w])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w])`).test(t)) s += 1
    return { id: c.id, s }
  })
  const best = score.filter((x) => x.s > 0).sort((a, b) => b.s - a.s)
  if (!best.length) return null
  if (best.length > 1 && best[0].s === best[1].s) return null // empate: no adivinar
  return best[0].id
}

export function splitName(full: string | null): { first: string; last: string } {
  const parts = (full ?? '').trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return { first: 'Huésped', last: '-' }
  if (parts.length === 1) return { first: parts[0], last: '-' }
  return { first: parts.slice(0, -1).join(' '), last: parts.at(-1)! }
}
