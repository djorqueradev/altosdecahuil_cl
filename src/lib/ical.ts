// Lectura y escritura mínima de iCalendar (RFC 5545), suficiente para Booking.com y Airbnb.

export type ICalEvent = { uid: string; start: string; end: string; summary: string; description?: string; url?: string; location?: string }

function unfold(text: string): string[] {
  return text.replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '').split(/\r?\n/)
}

function toISODate(value: string): string | null {
  const m = value.match(/^(\d{4})(\d{2})(\d{2})/)
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null
}

function addOneDay(d: string): string {
  const x = new Date(d + 'T00:00:00Z')
  x.setUTCDate(x.getUTCDate() + 1)
  return x.toISOString().slice(0, 10)
}

function unescapeText(v: string) {
  return v.replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1')
}

export function parseICS(text: string): ICalEvent[] {
  const events: ICalEvent[] = []
  let cur: Partial<ICalEvent> | null = null
  for (const line of unfold(text)) {
    if (line === 'BEGIN:VEVENT') {
      cur = {}
      continue
    }
    if (line === 'END:VEVENT') {
      if (cur?.start) {
        const end = cur.end && cur.end > cur.start ? cur.end : addOneDay(cur.start)
        events.push({
          uid: cur.uid || `${cur.start}-${end}-${events.length}`,
          start: cur.start,
          end,
          summary: cur.summary || '',
          description: cur.description,
        })
      }
      cur = null
      continue
    }
    if (!cur) continue
    const idx = line.indexOf(':')
    if (idx < 0) continue
    const name = line.slice(0, idx).split(';')[0].toUpperCase()
    const value = line.slice(idx + 1).trim()
    if (name === 'UID') cur.uid = value
    else if (name === 'DTSTART') cur.start = toISODate(value) ?? undefined
    else if (name === 'DTEND') cur.end = toISODate(value) ?? undefined
    else if (name === 'SUMMARY') cur.summary = unescapeText(value)
    else if (name === 'DESCRIPTION') cur.description = unescapeText(value)
  }
  return events
}

/** Corta las líneas largas en trozos de 75 bytes (RFC 5545), sin partir letras con tilde. */
function fold(line: string): string {
  const enc = new TextEncoder()
  const out: string[] = []
  let cur = ''
  let bytes = 0
  for (const ch of line) {
    const n = enc.encode(ch).length
    if (bytes + n > (out.length ? 74 : 75)) {
      out.push(cur)
      cur = ''
      bytes = 0
    }
    cur += ch
    bytes += n
  }
  out.push(cur)
  return out.join('\r\n ')
}

const icsDate = (d: string) => d.replace(/-/g, '')
const icsText = (v: string) => v.replace(/([,;\\])/g, '\\$1').replace(/\r?\n/g, '\\n')

export type ICalOptions = {
  /** Cada cuántos minutos sugerimos al teléfono volver a leer el calendario. */
  refreshMinutes?: number
  timezone?: string
  description?: string
}

export function buildICS(name: string, events: ICalEvent[], opts: ICalOptions = {}): string {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Altos de Cahuil//Reservas//ES',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${icsText(name)}`,
    ...(opts.description ? [`X-WR-CALDESC:${icsText(opts.description)}`] : []),
    ...(opts.timezone ? [`X-WR-TIMEZONE:${opts.timezone}`] : []),
    ...(opts.refreshMinutes ? [`REFRESH-INTERVAL;VALUE=DURATION:PT${opts.refreshMinutes}M`, `X-PUBLISHED-TTL:PT${opts.refreshMinutes}M`] : []),
    ...events.flatMap((e) => [
      'BEGIN:VEVENT',
      `UID:${e.uid}`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${icsDate(e.start)}`,
      `DTEND;VALUE=DATE:${icsDate(e.end)}`,
      `SUMMARY:${icsText(e.summary)}`,
      ...(e.location ? [`LOCATION:${icsText(e.location)}`] : []),
      ...(e.description ? [`DESCRIPTION:${icsText(e.description)}`] : []),
      ...(e.url ? [`URL;VALUE=URI:${e.url}`] : []),
      'END:VEVENT',
    ]),
    'END:VCALENDAR',
  ]
  return lines.map(fold).join('\r\n') + '\r\n'
}
