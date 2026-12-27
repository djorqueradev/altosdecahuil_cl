// Plantillas de todos los correos. Funciones puras: reciben los datos y devuelven
// asunto, texto oculto de vista previa, HTML y versión en texto plano.
import { addDays, diffDays, formatDateFull, formatDateShort } from '@/lib/dates'
import { formatCLP } from '@/lib/money'
import { site } from '@/lib/site'
import { bookingPartyLabel } from '@/lib/guests'
import { checkInText, checkOutText } from '@/lib/settings-format'
import { PAID_BY, payViaOf, transferReady } from '@/lib/pay-via'
import type { Settings } from '@/lib/settings'
import type { Booking } from '@/lib/types'
import {
  C,
  button,
  buttons,
  codePill,
  details,
  divider,
  esc,
  eyebrow,
  h1,
  h2,
  infoList,
  layout,
  notice,
  p,
  type FooterInfo,
  type Row,
} from './layout'

export type EmailCabin = { name: string; slug: string }
export type EmailContext = { siteUrl: string; settings: Settings; booking: Booking; cabin: EmailCabin; /** Pagó por transferencia y falta que adjunte el comprobante. */ askReceipt?: boolean }
export type Email = { subject: string; preheader: string; html: string; text: string }

export type TemplateId =
  | 'guest-confirmed'
  | 'guest-reminder-early'
  | 'guest-reminder'
  | 'guest-thanks'
  | 'guest-abandoned'
  | 'guest-cancelled'
  | 'guest-payment-link'
  | 'guest-payment-received'
  | 'guest-balance'
  | 'guest-receipt-received'
  | 'guest-receipt-rejected'
  | 'owner-new'
  | 'owner-abandoned'
  | 'owner-alert'

export const TEMPLATES: { id: TemplateId; to: 'huésped' | 'ustedes'; name: string; when: string }[] = [
  { id: 'guest-confirmed', to: 'huésped', name: 'Reserva confirmada', when: 'Apenas Mercado Pago aprueba el pago (o al crear una reserva manual, si marcas "enviar confirmación").' },
  { id: 'guest-reminder-early', to: 'huésped', name: 'Recordatorio (una semana antes)', when: 'Una semana antes del check-in (se puede cambiar), para que vayan organizando el viaje.' },
  { id: 'guest-reminder', to: 'huésped', name: 'Recordatorio de llegada', when: 'Unos días antes del check-in (por defecto 3), con la dirección, horarios y cómo avisar la hora de llegada.' },
  { id: 'guest-payment-link', to: 'huésped', name: 'Link de pago', when: 'Cuando le mandan el link desde el panel: puede pagar el abono o el total (o el saldo, si ya abonó), con el medio que eligieron.' },
  { id: 'guest-payment-received', to: 'huésped', name: 'Pago recibido', when: 'Cuando se acredita un pago: por el link, al aprobar una transferencia o al registrarlo en el panel.' },
  { id: 'guest-balance', to: 'huésped', name: 'Saldo por pagar', when: 'El día de llegada, a la hora del check-in, si todavía queda algo por pagar.' },
  { id: 'guest-receipt-received', to: 'huésped', name: 'Comprobante recibido', when: 'Cuando el huésped sube el comprobante de su transferencia y queda por revisar.' },
  { id: 'guest-receipt-rejected', to: 'huésped', name: 'Comprobante con problemas', when: 'Cuando rechazan un comprobante en el panel, para que lo vuelva a subir.' },
  { id: 'guest-thanks', to: 'huésped', name: 'Gracias por tu visita', when: 'El mismo día de salida, después de la hora de check-out, invitando a volver a reservar directo.' },
  { id: 'guest-abandoned', to: 'huésped', name: 'Pago no completado', when: 'Cuando vence el plazo para pagar y las fechas se liberan; trae un botón para reintentar.' },
  { id: 'guest-cancelled', to: 'huésped', name: 'Reserva cancelada', when: 'Cuando cancelan una reserva desde el panel.' },
  { id: 'owner-new', to: 'ustedes', name: 'Nueva reserva pagada', when: 'Cada vez que alguien reserva y paga en la web.' },
  { id: 'owner-abandoned', to: 'ustedes', name: 'Reserva sin pagar', when: 'Cuando alguien empezó a reservar pero no pagó: útil para contactarlo.' },
  { id: 'owner-alert', to: 'ustedes', name: 'Alerta', when: 'Si un pago no cuadra o llega tarde y las fechas ya se ocuparon.' },
]

/* ---------------- utilidades ---------------- */

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const longDate = (d: string) => cap(formatDateFull(d))
const shortRange = (b: Booking) => `${formatDateShort(b.check_in)} – ${formatDateShort(b.check_out)}`
const nightsLabel = (n: number) => `${n} ${n === 1 ? 'noche' : 'noches'}`
const hasEmail = (s: string | null | undefined) => !!s && /.+@.+\..+/.test(s)
const hasPhone = (s: string | null | undefined) => !!s && s.replace(/\D/g, '').length >= 8

function wa(number: string, text?: string) {
  const n = number.replace(/\D/g, '')
  return `https://wa.me/${n}${text ? `?text=${encodeURIComponent(text)}` : ''}`
}

/** WhatsApp del huésped (asume Chile si escribió 9 dígitos). */
function guestWa(phone: string, text: string) {
  let n = phone.replace(/\D/g, '')
  if (n.length === 9 && n.startsWith('9')) n = `56${n}`
  return wa(n, text)
}

function instagramUrl(handle: string) {
  const h = handle.trim()
  if (!h) return undefined
  if (/^https?:\/\//.test(h)) return h
  return `https://instagram.com/${h.replace(/^@/, '')}`
}

function footer(ctx: { siteUrl: string; settings: Settings }, reason: string): FooterInfo {
  const s = ctx.settings
  return {
    siteUrl: ctx.siteUrl,
    address: `${site.address}, ${site.locality} · ${site.region}`,
    phone: s.contact_phone,
    email: s.contact_email,
    whatsappUrl: wa(s.whatsapp),
    instagramUrl: instagramUrl(s.instagram),
    reason,
  }
}

const hero = (siteUrl: string, name: string, alt: string) => ({ src: `${siteUrl}/email/${name}.jpg`, alt })

function stayRows(b: Booking, cabin: EmailCabin, s: Settings): Row[] {
  return [
    { label: 'Cabaña', value: cabin.name },
    { label: 'Llegada', value: longDate(b.check_in), hint: checkInText(s) || 'Te confirmamos el horario' },
    { label: 'Salida', value: longDate(b.check_out), hint: checkOutText(s) || 'Te confirmamos el horario' },
    { label: 'Estadía', value: `${nightsLabel(b.nights || diffDays(b.check_in, b.check_out))} · ${bookingPartyLabel(b)}` },
  ]
}

const VIA: Record<string, string> = { mercadopago: 'Mercado Pago', paypal: 'PayPal', transferencia: 'Transferencia', efectivo: 'Efectivo' }
const via = (b: Booking) => VIA[b.payment_method ?? ''] ?? 'Mercado Pago'

/** Cómo se paga lo que falta, según el medio elegido en el panel. cta = null: no hay nada que pagar en línea. */
function balanceText(b: Booking, s: Settings): { hint: string; sentence: string; cta: string | null; plain: string } {
  const due = formatCLP(b.total - b.amount_paid)
  const via = payViaOf(b, transferReady(s))
  if (via === 'transferencia')
    return {
      hint: 'Se paga por transferencia',
      sentence: `Queda un saldo de <strong>${due}</strong> por transferencia. En tu página de pago están los datos de la cuenta y ahí mismo adjuntas el comprobante.`,
      cta: 'Ver datos y subir comprobante',
      plain: 'datos para transferir y subir el comprobante',
    }
  if (via === 'efectivo') return { hint: 'Se paga en efectivo al llegar', sentence: `Queda un saldo de <strong>${due}</strong>, que se paga en efectivo al llegar.`, cta: null, plain: 'se paga en efectivo al llegar' }
  if (via === 'otro') return { hint: 'Se paga al llegar', sentence: `Queda un saldo de <strong>${due}</strong>, que se paga al llegar.`, cta: null, plain: 'se paga al llegar' }
  const name = via === 'paypal' ? 'PayPal' : 'Mercado Pago'
  return {
    hint: `Se paga al llegar (o antes, con ${name})`,
    sentence: `Queda un saldo de <strong>${due}</strong>, que se paga al llegar. Si prefieres dejarlo listo antes, puedes pagarlo ahora con ${name}.`,
    cta: `Pagar saldo ${due}`,
    plain: 'se paga al llegar, o antes aquí',
  }
}
const balancePlain = (b: Booking, s: Settings, siteUrl: string) => {
  const t = balanceText(b, s)
  return `Saldo por pagar: ${formatCLP(b.total - b.amount_paid)} (${t.plain}${t.cta ? `: ${payUrl(siteUrl, b)}` : ''})`
}

function moneyRows(b: Booking, s: Settings): Row[] {
  const due = b.total - b.amount_paid
  if (b.source === 'manual' || due > 0) {
    const rows: Row[] = [{ label: 'Total de la estadía', value: formatCLP(b.total), strong: true }]
    if (b.amount_paid > 0) rows.push({ label: 'Abonado', value: formatCLP(b.amount_paid), hint: VIA[b.payment_method ?? ''] })
    if (due > 0) rows.push({ label: 'Saldo por pagar', value: formatCLP(due), hint: balanceText(b, s).hint })
    return rows
  }
  const rows: Row[] = [{ label: `Estadía (${nightsLabel(b.nights)})`, value: formatCLP(b.subtotal) }]
  if (b.cleaning_fee > 0) rows.push({ label: 'Aseo', value: formatCLP(b.cleaning_fee) })
  rows.push({ label: 'Total pagado', value: formatCLP(b.amount_paid || b.total), strong: true, hint: via(b) })
  return rows
}

/** Link para pagar (abono, total o saldo). Si es por transferencia, lleva a los datos de la cuenta. */
export const payUrl = (siteUrl: string, b: Booking) => `${siteUrl}/reserva/${b.id}/pagar`

/** Aviso de saldo con botón opcional para pagarlo ahora. */
function balanceBlock({ booking: b, siteUrl, settings: s, askReceipt }: EmailContext) {
  const due = b.total - b.amount_paid
  if (due <= 0) return askReceipt ? receiptBlock(b, siteUrl) : ''
  const t = balanceText(b, s)
  return notice(t.sentence) + (t.cta ? buttons(button(payUrl(siteUrl, b), t.cta)) : '')
}

const transferUrl = (siteUrl: string, b: Booking) => `${siteUrl}/reserva/${b.id}/transferencia`
const receiptBlock = (b: Booking, siteUrl: string) =>
  notice('Para dejar todo en orden, adjunta el comprobante de tu transferencia en tu página de pago.') + buttons(button(transferUrl(siteUrl, b), 'Subir comprobante'))

function policies(s: Settings) {
  return infoList([
    { title: 'Cancelación', text: s.cancellation_policy },
    { title: 'Mascotas', text: s.pets_policy },
    { title: 'Normas de la casa', text: s.house_rules },
  ])
}

function directions() {
  return (
    h2('Cómo llegar') +
    p(`<strong>${esc(site.address)}, ${esc(site.locality)}</strong><br>${esc(site.directionsHint)}`) +
    buttons(button(site.mapsHref, 'Abrir en Google Maps', 'secondary'), button(site.wazeHref, 'Abrir en Waze', 'secondary'))
  )
}

/** Texto plano: une líneas y quita vacías repetidas. */
function text(...lines: (string | false | null | undefined)[]) {
  return lines
    .filter((l) => l !== false && l !== null && l !== undefined)
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function textStay(b: Booking, cabin: EmailCabin, s: Settings) {
  return text(
    `Código: ${b.code}`,
    `Cabaña: ${cabin.name}`,
    `Llegada: ${longDate(b.check_in)}${checkInText(s) ? ` (${checkInText(s).toLowerCase()})` : ''}`,
    `Salida: ${longDate(b.check_out)}${checkOutText(s) ? ` (${checkOutText(s).toLowerCase()})` : ''}`,
    `Estadía: ${nightsLabel(b.nights)} · ${bookingPartyLabel(b)}`,
  )
}

function textFooter(ctx: { siteUrl: string; settings: Settings }) {
  const s = ctx.settings
  return text('—', 'Altos de Cahuil', `${site.address}, ${site.locality}`, `WhatsApp / teléfono: ${s.contact_phone}`, s.contact_email, ctx.siteUrl)
}

/* ---------------- huésped ---------------- */

export function guestConfirmed(ctx: EmailContext): Email {
  const { booking: b, cabin, settings: s, siteUrl } = ctx
  const bookingUrl = `${siteUrl}/reserva/${b.id}`
  const icsUrl = `${siteUrl}/api/reserva/${b.id}/ics`
  const helloWa = wa(s.whatsapp, `Hola, tengo una reserva (${b.code}) para el ${formatDateShort(b.check_in)}.`)
  const due = b.total - b.amount_paid
  const subject = `¡Reserva confirmada! ${cabin.name} · ${shortRange(b)}`
  const preheader = `Te esperamos el ${formatDateFull(b.check_in)}. Aquí tienes todos los detalles de tu estadía.`

  const body =
    eyebrow('Reserva confirmada') +
    h1(`¡Nos vemos pronto, ${b.guest_first_name}!`) +
    p(`Tu estadía en <strong>${esc(cabin.name)}</strong> está confirmada. Guarda este correo: tiene todo lo que necesitas para llegar.`) +
    codePill(b.code) +
    details(stayRows(b, cabin, s), { title: 'Tu estadía' }) +
    details(moneyRows(b, s), { title: b.source === 'manual' || due > 0 ? 'Pago' : 'Pago recibido' }) +
    buttons(button(bookingUrl, 'Ver mi reserva'), button(icsUrl, 'Agregar a mi calendario', 'secondary')) +
    divider() +
    directions() +
    divider() +
    h2('Antes de llegar') +
    p(
      b.arrival_window
        ? `Nos contaste que llegas <strong>${esc(b.arrival_window)}</strong>. Unos días antes te escribiremos por WhatsApp para coordinar la entrega de la cabaña.`
        : 'Unos días antes te escribiremos por WhatsApp para coordinar tu hora de llegada y la entrega de la cabaña.',
    ) +
    balanceBlock(ctx) +
    policies(s) +
    buttons(button(`${bookingUrl}/gestionar`, 'Cambiar fechas o cancelar', 'secondary')) +
    divider() +
    p('¿Alguna pregunta o necesitas algo especial? Respóndenos este correo o escríbenos por WhatsApp.', { mb: 10 }) +
    buttons(button(helloWa, 'Escribir por WhatsApp', 'dark'))

  return {
    subject,
    preheader,
    html: layout({ title: subject, preheader, body, hero: hero(siteUrl, 'confirmada', 'Las cabañas de Altos de Cahuil al atardecer'), footer: footer(ctx, `Recibes este correo por tu reserva ${b.code}`) }),
    text: text(
      `¡Nos vemos pronto, ${b.guest_first_name}!`,
      '',
      `Tu estadía en ${cabin.name} está confirmada.`,
      '',
      textStay(b, cabin, s),
      b.source === 'manual' || due > 0
        ? text(`Total: ${formatCLP(b.total)}`, b.amount_paid > 0 && `Abonado: ${formatCLP(b.amount_paid)}`, due > 0 && balancePlain(b, s, siteUrl), due <= 0 && ctx.askReceipt && `Sube el comprobante de tu transferencia: ${transferUrl(siteUrl, b)}`)
        : `Total pagado: ${formatCLP(b.amount_paid || b.total)} (${via(b)})`,
      '',
      `Ver tu reserva: ${bookingUrl}`,
      `Agregar al calendario: ${icsUrl}`,
      `Cambiar fechas o cancelar: ${bookingUrl}/gestionar`,
      '',
      `Cómo llegar: ${site.address}, ${site.locality}. ${site.directionsHint}`,
      `Google Maps: ${site.mapsHref}`,
      '',
      'Unos días antes te escribiremos por WhatsApp para coordinar tu llegada.',
      s.cancellation_policy && `Cancelación: ${s.cancellation_policy}`,
      s.pets_policy && `Mascotas: ${s.pets_policy}`,
      s.house_rules && `Normas de la casa: ${s.house_rules}`,
      '',
      textFooter(ctx),
    ),
  }
}

export function guestReminder(ctx: EmailContext, today: string): Email {
  const { booking: b, cabin, settings: s, siteUrl } = ctx
  const days = Math.max(0, diffDays(today, b.check_in))
  const when = days <= 1 ? 'mañana' : days === 7 ? 'en una semana' : `en ${days} días`
  const subject =
    days <= 1 ? `Mañana te esperamos en Altos de Cahuil` : days === 7 ? `Falta una semana para tu llegada a Altos de Cahuil` : `Faltan ${days} días para tu llegada a Altos de Cahuil`
  const preheader = `Llegas ${when}: dirección, horarios y cómo avisarnos tu hora de llegada.`
  const name = `${b.guest_first_name} ${b.guest_last_name}`.replace(/\s+-$/, '')
  const arrivalWa = wa(s.whatsapp, `Hola, soy ${name} (reserva ${b.code}). Llegaré el ${formatDateShort(b.check_in)} aproximadamente a las `)
  const due = b.total - b.amount_paid

  const body =
    eyebrow(`Llegas ${when}`) +
    h1(days > 4 ? `Falta poco, ${b.guest_first_name}` : `Ya casi, ${b.guest_first_name}`) +
    p(`Todo está listo para recibirte en <strong>${esc(cabin.name)}</strong>. Te dejamos lo importante para el viaje.`) +
    details([...stayRows(b, cabin, s), { label: 'Código', value: b.code }], { title: 'Tu estadía' }) +
    h2('Avísanos tu hora de llegada') +
    p('Así tenemos la cabaña lista y alguien esperándote. Solo toma un mensaje:') +
    buttons(button(arrivalWa, 'Avisar por WhatsApp')) +
    balanceBlock(ctx) +
    divider() +
    directions() +
    p('Te recomendamos guardar la dirección en tu GPS antes de salir.', { size: 14, color: C.sub }) +
    divider() +
    h2('Bueno saber') +
    infoList([
      { title: 'Check-in', text: checkInText(s) ? `${checkInText(s)}. Si llegas fuera de ese horario, avísanos antes.` : 'Coordinamos el horario contigo.' },
      { title: 'Check-out', text: checkOutText(s) ? `${checkOutText(s)}.` : 'Coordinamos el horario contigo.' },
      ...site.stayTips.map((t) => ({ title: t.title, text: t.text })),
      { title: 'Mascotas', text: s.pets_policy },
      { title: 'Normas de la casa', text: s.house_rules },
    ]) +
    p(`¿Qué hacer y dónde comer? Armamos una <a href="${siteUrl}/guia" style="color:${C.amberInk};font-weight:700">guía del lugar</a> con nuestros favoritos.`) +
    buttons(button(`${siteUrl}/reserva/${b.id}`, 'Ver mi reserva', 'secondary'), button(`${siteUrl}/reserva/${b.id}/gestionar`, 'Cambiar fechas o cancelar', 'secondary'))

  return {
    subject,
    preheader,
    html: layout({ title: subject, preheader, body, hero: hero(siteUrl, 'recordatorio', 'Sendero hacia las cabañas'), footer: footer(ctx, `Recibes este correo por tu reserva ${b.code}`) }),
    text: text(
      `${days > 4 ? 'Falta poco' : 'Ya casi'}, ${b.guest_first_name}: llegas ${when}.`,
      '',
      textStay(b, cabin, s),
      '',
      `Avísanos tu hora de llegada por WhatsApp: ${arrivalWa}`,
      due > 0 && balancePlain(b, s, siteUrl), due <= 0 && ctx.askReceipt && `Sube el comprobante de tu transferencia: ${transferUrl(siteUrl, b)}`,
      '',
      `Cómo llegar: ${site.address}, ${site.locality}. ${site.directionsHint}`,
      `Google Maps: ${site.mapsHref}`,
      `Waze: ${site.wazeHref}`,
      '',
      s.pets_policy && `Mascotas: ${s.pets_policy}`,
      s.house_rules && `Normas de la casa: ${s.house_rules}`,
      '',
      `Guía del lugar (qué hacer y dónde comer): ${siteUrl}/guia`,
      `Cambiar fechas o cancelar: ${siteUrl}/reserva/${b.id}/gestionar`,
      '',
      textFooter(ctx),
    ),
  }
}

export function guestThanks(ctx: EmailContext): Email {
  const { booking: b, settings: s, siteUrl } = ctx
  const subject = `Gracias por tu visita, ${b.guest_first_name}`
  const preheader = 'Fue un gusto recibirte. Las cabañas te esperan para la próxima.'
  const ig = instagramUrl(s.instagram)

  const body =
    eyebrow('Gracias por venir') +
    h1('Fue un gusto recibirte') +
    p(`Esperamos que hayas descansado y disfrutado del mar, los atardeceres y la tranquilidad de Cáhuil. Gracias por elegirnos, ${esc(b.guest_first_name)}.`) +
    p('Si algo pudo ser mejor, <strong>respóndenos este correo</strong>: lo leemos nosotros mismos y nos ayuda muchísimo.') +
    notice('La próxima vez reserva directo en nuestra web: ves la disponibilidad real de ambas cabañas y pagas seguro con Mercado Pago.', 'green') +
    buttons(button(siteUrl, 'Volver a reservar'), ig ? button(ig, 'Síguenos en Instagram', 'secondary') : '') +
    divider() +
    p('¿Conoces a alguien que necesite unos días frente al mar? Comparte nuestra web con quien quieras.', { size: 14, color: C.sub, mb: 0 })

  return {
    subject,
    preheader,
    html: layout({ title: subject, preheader, body, hero: hero(siteUrl, 'gracias', 'Atardecer sobre el mar en Cáhuil'), footer: footer(ctx, `Recibes este correo por tu estadía ${b.code}`) }),
    text: text(
      `Gracias por tu visita, ${b.guest_first_name}.`,
      '',
      'Esperamos que hayas descansado y disfrutado de Cáhuil. Si algo pudo ser mejor, respóndenos este correo: lo leemos nosotros mismos.',
      '',
      `Vuelve a reservar directo: ${siteUrl}`,
      ig && `Instagram: ${ig}`,
      '',
      textFooter(ctx),
    ),
  }
}

export function guestAbandoned(ctx: EmailContext): Email {
  const { booking: b, cabin, settings: s, siteUrl } = ctx
  const retryUrl = `${siteUrl}/cabanas/${cabin.slug}?${new URLSearchParams({ llegada: b.check_in, salida: b.check_out, huespedes: String(b.guests), ...(b.adults ? { adultos: String(b.adults) } : {}), ...(b.children ? { ninos: String(b.children) } : {}), ...(b.pets ? { mascotas: String(b.pets) } : {}) })}`
  const helpWa = wa(s.whatsapp, `Hola, intenté reservar ${cabin.name} del ${formatDateShort(b.check_in)} al ${formatDateShort(b.check_out)} y tuve un problema con el pago.`)
  const subject = `Tu reserva en ${cabin.name} no se completó`
  const preheader = 'No alcanzamos a recibir tu pago y las fechas se liberaron. Puedes intentarlo de nuevo.'

  const body =
    eyebrow('Pago no completado') +
    h1(`¿Lo intentamos de nuevo, ${b.guest_first_name}?`) +
    p(`Apartamos tus fechas mientras pagabas, pero no recibimos la confirmación de Mercado Pago a tiempo, así que <strong>las fechas volvieron a quedar disponibles</strong>.`) +
    details(
      [
        { label: 'Cabaña', value: cabin.name },
        { label: 'Fechas', value: `${cap(formatDateShort(b.check_in))} – ${formatDateShort(b.check_out)}`, hint: nightsLabel(b.nights) },
        { label: 'Huéspedes', value: bookingPartyLabel(b) },
        { label: 'Total', value: formatCLP(b.total), strong: true },
      ],
      { title: 'Lo que estabas reservando' },
    ) +
    buttons(button(retryUrl, 'Reintentar mi reserva')) +
    p('El botón te lleva a la cabaña con tus fechas listas (sujeto a disponibilidad).', { size: 14, color: C.sub }) +
    divider() +
    p('<strong>¿Tuviste un problema con el pago?</strong> Escríbenos y te ayudamos a terminar la reserva.', { mb: 10 }) +
    buttons(button(helpWa, 'Pedir ayuda por WhatsApp', 'dark')) +
    p('Si alcanzaste a pagar, no te preocupes: apenas Mercado Pago nos confirme, te llegará el correo de reserva confirmada.', { size: 14, color: C.sub, mb: 0 })

  return {
    subject,
    preheader,
    html: layout({ title: subject, preheader, body, hero: hero(siteUrl, 'reintentar', 'Terraza de la cabaña'), footer: footer(ctx, 'Recibes este correo porque empezaste una reserva en nuestra web') }),
    text: text(
      `Hola ${b.guest_first_name}:`,
      '',
      'No recibimos la confirmación de tu pago a tiempo, así que las fechas volvieron a quedar disponibles.',
      '',
      `Cabaña: ${cabin.name}`,
      `Fechas: ${longDate(b.check_in)} – ${longDate(b.check_out)}`,
      `Total: ${formatCLP(b.total)}`,
      '',
      `Reintentar tu reserva: ${retryUrl}`,
      `¿Problemas con el pago? WhatsApp: ${helpWa}`,
      '',
      'Si alcanzaste a pagar, te llegará la confirmación apenas Mercado Pago nos avise.',
      '',
      textFooter(ctx),
    ),
  }
}

export type CancelRefund = { refund: number; charged: number; automatic: boolean; reason?: string; via?: string }

export function guestCancelled(ctx: EmailContext, r?: CancelRefund): Email {
  const { booking: b, cabin, settings: s, siteUrl } = ctx
  const subject = `Reserva ${b.code} cancelada`
  const preheader = `Tu reserva en ${cabin.name} para el ${formatDateShort(b.check_in)} fue cancelada.`
  const helpWa = wa(s.whatsapp, `Hola, recibí la cancelación de mi reserva ${b.code}.`)

  const body =
    eyebrow('Reserva cancelada', C.red) +
    h1('Tu reserva fue cancelada') +
    p(`Hola ${esc(b.guest_first_name)}, te confirmamos que la siguiente reserva quedó cancelada y sus fechas fueron liberadas.`) +
    details(
      [
        { label: 'Código', value: b.code },
        { label: 'Cabaña', value: cabin.name },
        { label: 'Fechas', value: `${cap(formatDateShort(b.check_in))} – ${formatDateShort(b.check_out)}`, hint: nightsLabel(b.nights) },
      ],
      { title: 'Reserva' },
    ) +
    (r
      ? notice(
          r.refund > 0
            ? `Te devolvemos <strong>${formatCLP(r.refund)}</strong>${r.charged > 0 ? ` (se cobraron ${formatCLP(r.charged)} según la política de cancelación)` : ''}. ${r.automatic ? (r.via === 'PayPal' ? 'El reembolso ya está en proceso en PayPal, en dólares y sin el recargo de PayPal: puede tardar unos días en verse.' : `El reembolso ya está en proceso en ${r.via ?? 'Mercado Pago'}: según tu banco, puede tardar hasta 10 días hábiles en verse en tu tarjeta.`) : 'Te contactaremos para coordinar la devolución.'}`
            : `Según nuestra <a href="${esc(siteUrl)}/condiciones" style="color:inherit">política de cancelación</a> no corresponde devolución${r.reason ? `, porque ${esc(r.reason)}` : ''}. Se cobró el total pagado (${formatCLP(r.charged)}).`,
        )
      : b.amount_paid > 0
      ? notice(
          `Habías pagado <strong>${formatCLP(b.amount_paid)}</strong>. Si corresponde un reembolso según nuestra política de cancelación, te contactaremos para coordinarlo.${s.cancellation_policy ? `<br><br><span style="color:${C.sub}">${esc(s.cancellation_policy)}</span>` : ''}`,
        )
      : '') +
    p('¿Fue un error o quieres cambiar las fechas? Escríbenos y lo vemos juntos.', { mb: 10 }) +
    buttons(button(helpWa, 'Escribir por WhatsApp', 'dark'), button(siteUrl, 'Ver otras fechas', 'secondary'))

  return {
    subject,
    preheader,
    html: layout({ title: subject, preheader, body, hero: hero(siteUrl, 'cancelada', 'Vista al mar desde Altos de Cahuil'), footer: footer(ctx, `Recibes este correo por tu reserva ${b.code}`) }),
    text: text(
      `Hola ${b.guest_first_name}:`,
      '',
      `Tu reserva ${b.code} en ${cabin.name} (${longDate(b.check_in)} – ${longDate(b.check_out)}) fue cancelada.`,
      r
        ? r.refund > 0
          ? `Te devolvemos ${formatCLP(r.refund)}${r.automatic ? (r.via === 'PayPal' ? ' por PayPal, en dólares y sin el recargo de PayPal (puede tardar unos días).' : ` por ${r.via ?? 'Mercado Pago'} (puede tardar hasta 10 días hábiles en verse en tu tarjeta).`) : '. Te contactaremos para coordinarlo.'}`
          : `Según nuestra política de cancelación no corresponde devolución${r.reason ? `, porque ${r.reason}` : ''}. Política: ${siteUrl}/condiciones`
        : b.amount_paid > 0 && `Habías pagado ${formatCLP(b.amount_paid)}. Si corresponde un reembolso, te contactaremos para coordinarlo.`,
      '',
      `¿Fue un error? WhatsApp: ${helpWa}`,
      '',
      textFooter(ctx),
    ),
  }
}

/* ---------------- para ustedes ---------------- */

function guestContactRows(b: Booking): Row[] {
  const rows: Row[] = [{ label: 'Nombre', value: `${b.guest_first_name} ${b.guest_last_name}`.replace(/\s+-$/, '') }]
  if (hasPhone(b.guest_phone)) rows.push({ label: 'Teléfono', value: `<a href="tel:${esc(b.guest_phone.replace(/[^\d+]/g, ''))}" style="color:${C.ink}">${esc(b.guest_phone)}</a>`, html: true })
  if (hasEmail(b.guest_email)) rows.push({ label: 'Correo', value: `<a href="mailto:${esc(b.guest_email)}" style="color:${C.ink}">${esc(b.guest_email)}</a>`, html: true })
  if (b.guest_document) rows.push({ label: 'RUT / documento', value: b.guest_document })
  if (b.arrival_window) rows.push({ label: 'Hora de llegada', value: b.arrival_window })
  return rows
}

function contactButtons(b: Booking, greeting: string) {
  const items = []
  if (hasPhone(b.guest_phone)) items.push(button(guestWa(b.guest_phone, greeting), 'WhatsApp al huésped', 'secondary'))
  if (hasEmail(b.guest_email)) items.push(button(`mailto:${b.guest_email}`, 'Enviarle un correo', 'secondary'))
  return items
}

export function ownerNew(ctx: EmailContext): Email {
  const { booking: b, cabin, siteUrl } = ctx
  const subject = `Nueva reserva pagada · ${cabin.name} · ${shortRange(b)}`
  const preheader = `${b.guest_first_name} ${b.guest_last_name} pagó ${formatCLP(b.amount_paid || b.total)} por ${nightsLabel(b.nights)}.`
  const greeting = `Hola ${b.guest_first_name}, te escribimos de Altos de Cahuil por tu reserva ${b.code}. `

  const body =
    eyebrow('Nueva reserva · web', C.green) +
    h1(`${b.guest_first_name} ${b.guest_last_name}`) +
    p(`Reservó <strong>${esc(cabin.name)}</strong> y pagó con Mercado Pago. Las fechas ya están bloqueadas en el calendario y en Booking/Airbnb en la próxima sincronización.`) +
    details(
      [
        { label: 'Código', value: b.code },
        { label: 'Cabaña', value: cabin.name },
        { label: 'Llegada', value: longDate(b.check_in) },
        { label: 'Salida', value: longDate(b.check_out) },
        { label: 'Estadía', value: `${nightsLabel(b.nights)} · ${bookingPartyLabel(b)}` },
        { label: 'Pagado', value: formatCLP(b.amount_paid || b.total), strong: true },
      ],
      { title: 'Reserva' },
    ) +
    details(guestContactRows(b), { title: 'Huésped' }) +
    (b.notes ? notice(`<strong>Comentario del huésped:</strong><br>${esc(b.notes)}`) : '') +
    buttons(button(`${siteUrl}/admin/reservas`, 'Abrir en el panel', 'dark'), ...contactButtons(b, greeting))

  return {
    subject,
    preheader,
    html: layout({ title: subject, preheader, body, internal: true, footer: footer(ctx, 'Aviso automático del panel de reservas') }),
    text: text(
      `Nueva reserva pagada: ${b.code}`,
      '',
      `Cabaña: ${cabin.name}`,
      `Llegada: ${longDate(b.check_in)}`,
      `Salida: ${longDate(b.check_out)}`,
      `Estadía: ${nightsLabel(b.nights)} · ${bookingPartyLabel(b)}`,
      `Pagado: ${formatCLP(b.amount_paid || b.total)}`,
      '',
      `Huésped: ${b.guest_first_name} ${b.guest_last_name}`,
      `Teléfono: ${b.guest_phone}`,
      `Correo: ${b.guest_email}`,
      b.guest_document && `Documento: ${b.guest_document}`,
      b.arrival_window && `Llegada: ${b.arrival_window}`,
      b.notes && `Comentario: ${b.notes}`,
      '',
      `Panel: ${siteUrl}/admin/reservas`,
    ),
  }
}

export function ownerAbandoned(ctx: EmailContext): Email {
  const { booking: b, cabin, siteUrl } = ctx
  const subject = `Reserva sin pagar · ${b.guest_first_name} ${b.guest_last_name} · ${shortRange(b)}`
  const preheader = `Intentó reservar ${cabin.name} pero no completó el pago. Las fechas se liberaron.`
  const greeting = `Hola ${b.guest_first_name}, te escribimos de Altos de Cahuil. Vimos que intentaste reservar ${cabin.name} del ${formatDateShort(b.check_in)} al ${formatDateShort(b.check_out)}. ¿Te podemos ayudar a terminar la reserva?`

  const body =
    eyebrow('Reserva sin pagar', C.amberDark) +
    h1(`${b.guest_first_name} no terminó de pagar`) +
    p(`Empezó a reservar <strong>${esc(cabin.name)}</strong>, pero el pago no se completó y las fechas volvieron a quedar libres. Ya le enviamos un correo para que lo reintente; si quieres, contáctalo directamente.`) +
    details(
      [
        { label: 'Fechas', value: `${cap(formatDateShort(b.check_in))} – ${formatDateShort(b.check_out)}`, hint: nightsLabel(b.nights) },
        { label: 'Huéspedes', value: bookingPartyLabel(b) },
        { label: 'Total', value: formatCLP(b.total), strong: true },
      ],
      { title: 'Intento de reserva' },
    ) +
    details(guestContactRows(b), { title: 'Contacto' }) +
    buttons(...contactButtons(b, greeting), button(`${siteUrl}/admin/reservas?filtro=canceladas`, 'Ver en el panel', 'dark'))

  return {
    subject,
    preheader,
    html: layout({ title: subject, preheader, body, internal: true, footer: footer(ctx, 'Aviso automático del panel de reservas') }),
    text: text(
      `Reserva sin pagar (${b.code})`,
      '',
      `${b.guest_first_name} ${b.guest_last_name} intentó reservar ${cabin.name} del ${longDate(b.check_in)} al ${longDate(b.check_out)} por ${formatCLP(b.total)}, pero no pagó.`,
      `Teléfono: ${b.guest_phone}`,
      `Correo: ${b.guest_email}`,
      '',
      `Panel: ${siteUrl}/admin/reservas?filtro=canceladas`,
    ),
  }
}

export function ownerAlert(ctx: { siteUrl: string; settings: Settings }, title: string, message: string, booking?: Booking, cabin?: EmailCabin): Email {
  const subject = title
  const preheader = message
  const rows: Row[] = booking
    ? [
        { label: 'Código', value: booking.code },
        ...(cabin ? [{ label: 'Cabaña', value: cabin.name }] : []),
        { label: 'Fechas', value: `${cap(formatDateShort(booking.check_in))} – ${formatDateShort(booking.check_out)}` },
        { label: 'Huésped', value: `${booking.guest_first_name} ${booking.guest_last_name}` },
        ...(hasPhone(booking.guest_phone) ? [{ label: 'Teléfono', value: booking.guest_phone }] : []),
        { label: 'Total', value: formatCLP(booking.total) },
      ]
    : []

  const body =
    eyebrow('Requiere tu atención', C.red) +
    h1(title) +
    notice(esc(message), 'red') +
    (rows.length ? details(rows, { title: 'Reserva' }) : '') +
    buttons(button(`${ctx.siteUrl}/admin/reservas?filtro=alertas`, 'Revisar en el panel', 'dark'))

  return {
    subject,
    preheader,
    html: layout({ title: subject, preheader, body, internal: true, footer: footer(ctx, 'Aviso automático del panel de reservas') }),
    text: text(title, '', message, booking && `Reserva ${booking.code} · ${booking.guest_first_name} ${booking.guest_last_name}`, '', `Panel: ${ctx.siteUrl}/admin/reservas?filtro=alertas`),
  }
}

/** Renderiza cualquier plantilla por id (lo usa la vista previa del panel). */
/** Link para pagar: abono o total (o el saldo, si ya abonó). Lo mandan desde el panel. */
export function guestPaymentLink(ctx: EmailContext): Email {
  const { booking: b, cabin, settings: s, siteUrl } = ctx
  const url = payUrl(siteUrl, b)
  const due = b.total - b.amount_paid
  const deposit = b.amount_paid === 0 && b.deposit_amount && b.deposit_amount < b.total ? b.deposit_amount : null
  const pct = deposit ? Math.round((deposit / b.total) * 100) : 0
  const balance = b.amount_paid > 0
  const via = payViaOf(b, transferReady(s))
  const transfer = via === 'transferencia'
  const how = transfer ? 'por transferencia' : via === 'paypal' ? 'con PayPal' : 'con Mercado Pago'
  const deadline =
    b.status === 'pending' && b.expires_at
      ? new Date(b.expires_at).toLocaleString('es-CL', { timeZone: 'America/Santiago', weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      : null
  const helpWa = wa(s.whatsapp, `Hola, tengo una consulta sobre el pago de mi reserva ${b.code}.`)
  const subject = balance ? `Paga el saldo de tu reserva en Altos de Cahuil` : `Confirma tu reserva en ${cabin.name} · ${shortRange(b)}`
  const preheader = balance
    ? `Queda un saldo de ${formatCLP(due)}. ${transfer ? 'Aquí están los datos para transferir.' : `Puedes pagarlo ${how} o al llegar.`}`
    : deposit
      ? `Asegura tus fechas con un abono de ${formatCLP(deposit)} o paga el total de una vez.`
      : `Paga ${formatCLP(due)} ${how} y tu reserva queda confirmada.`

  const options: Row[] = balance
    ? [
        { label: 'Total de la estadía', value: formatCLP(b.total) },
        { label: 'Abonado', value: formatCLP(b.amount_paid) },
        { label: 'Saldo', value: formatCLP(due), strong: true, hint: transfer ? 'Se paga por transferencia' : 'Puedes pagarlo ahora o al llegar' },
      ]
    : deposit
      ? [
          { label: `Abono ${pct}%`, value: formatCLP(deposit), strong: true, hint: `Asegura tus fechas. El resto (${formatCLP(b.total - deposit)}) se paga al llegar` },
          { label: 'O el total', value: formatCLP(b.total), hint: 'En un solo pago y listo' },
        ]
      : [{ label: 'Total', value: formatCLP(due), strong: true }]

  const body =
    eyebrow(balance ? 'Saldo de tu reserva' : 'Tu reserva está apartada') +
    h1(balance ? `Hola, ${b.guest_first_name}` : `¡Ya casi, ${b.guest_first_name}!`) +
    p(
      balance
        ? `Te dejamos el link para pagar el saldo de tu estadía en <strong>${esc(cabin.name)}</strong>. ${transfer ? 'Ahí están los datos de la cuenta y puedes adjuntar el comprobante.' : 'Si prefieres, también puedes pagarlo al llegar.'}`
        : `Apartamos <strong>${esc(cabin.name)}</strong> para ti. Para confirmar la reserva, paga ${how}: ${deposit ? 'puedes dejar un abono o pagar el total de una vez.' : transfer ? 'apenas validemos tu comprobante, queda confirmada.' : 'apenas pagues, queda confirmada.'}`,
    ) +
    details(stayRows(b, cabin, s), { title: 'Tu estadía' }) +
    details(options, { title: balance ? 'Pago' : 'Elige cómo pagar' }) +
    buttons(button(url, transfer ? 'Ver datos y subir comprobante' : balance ? `Pagar saldo ${formatCLP(due)}` : `Pagar ${how}`)) +
    (deadline ? notice(`Guardamos tus fechas hasta el <strong>${esc(deadline)}</strong>. Si no alcanzas a pagar, escríbenos y lo vemos.`) : '') +
    p(transfer ? 'En el link están los datos de la cuenta. Después de transferir, adjunta ahí mismo el comprobante: lo revisamos y te llega la confirmación por correo.' : via === 'paypal' ? 'Pagas en el sitio seguro de PayPal, en dólares. Al terminar te llega la confirmación por correo.' : 'Pagas en el sitio seguro de Mercado Pago, con tarjeta de crédito, débito o saldo. Al terminar te llega la confirmación por correo.', { size: 14, color: C.sub }) +
    divider() +
    p('¿Dudas con el pago? Escríbenos y te ayudamos.', { mb: 10 }) +
    buttons(button(helpWa, 'Escribir por WhatsApp', 'dark'))

  return {
    subject,
    preheader,
    html: layout({ title: subject, preheader, body, hero: hero(siteUrl, 'confirmada', 'Las cabañas de Altos de Cahuil al atardecer'), footer: footer(ctx, `Recibes este correo por tu reserva ${b.code}`) }),
    text: text(
      `Hola ${b.guest_first_name}:`,
      '',
      balance ? `Queda un saldo de ${formatCLP(due)} de tu reserva en ${cabin.name}. ${transfer ? 'Se paga por transferencia.' : 'Puedes pagarlo ahora o al llegar.'}` : `Apartamos ${cabin.name} para ti. Para confirmar la reserva, paga ${how}.`,
      '',
      textStay(b, cabin, s),
      '',
      balance
        ? `Saldo: ${formatCLP(due)}`
        : deposit
          ? text(`Abono ${pct}%: ${formatCLP(deposit)} (el resto se paga al llegar)`, `O el total: ${formatCLP(b.total)}`)
          : `Total: ${formatCLP(due)}`,
      '',
      `${transfer ? 'Datos para transferir y subir el comprobante' : 'Pagar'}: ${url}`,
      deadline && `Guardamos tus fechas hasta el ${deadline}.`,
      '',
      textFooter(ctx),
    ),
  }
}

/** Se acreditó un pago (abono, total o saldo). */
export function guestPaymentReceived(ctx: EmailContext, paid: number): Email {
  const { booking: b, cabin, settings: s, siteUrl } = ctx
  const due = b.total - b.amount_paid
  const by = PAID_BY[b.payment_method ?? ''] ? ` ${PAID_BY[b.payment_method ?? '']}` : ''
  const subject = due > 0 ? `Recibimos tu pago de ${formatCLP(paid)}` : `¡Tu reserva está pagada completa!`
  const preheader = due > 0 ? `Queda un saldo de ${formatCLP(due)}.` : `Recibimos ${formatCLP(paid)}. Ya no queda nada por pagar: solo llegar.`
  const body =
    eyebrow('Pago recibido') +
    h1(due > 0 ? `Gracias, ${b.guest_first_name}` : `¡Todo listo, ${b.guest_first_name}!`) +
    p(`Recibimos tu pago de <strong>${formatCLP(paid)}</strong>${by} para tu estadía en <strong>${esc(cabin.name)}</strong>.${due > 0 ? '' : ' Tu reserva quedó pagada completa.'}`) +
    codePill(b.code) +
    details(
      [
        { label: 'Fechas', value: `${cap(formatDateShort(b.check_in))} – ${formatDateShort(b.check_out)}`, hint: nightsLabel(b.nights) },
        { label: 'Total de la estadía', value: formatCLP(b.total) },
        { label: 'Pagado', value: formatCLP(b.amount_paid), strong: true },
        ...(due > 0 ? [{ label: 'Saldo', value: formatCLP(due), hint: balanceText(b, s).hint }] : []),
      ],
      { title: 'Tu pago' },
    ) +
    balanceBlock(ctx) +
    buttons(button(`${siteUrl}/reserva/${b.id}`, 'Ver mi reserva', 'secondary'))
  return {
    subject,
    preheader,
    html: layout({ title: subject, preheader, body, footer: footer(ctx, `Recibes este correo por tu reserva ${b.code}`) }),
    text: text(
      `Hola ${b.guest_first_name}:`,
      '',
      `Recibimos tu pago de ${formatCLP(paid)}${by} (reserva ${b.code}, ${cabin.name}).`,
      `Total: ${formatCLP(b.total)} · Pagado: ${formatCLP(b.amount_paid)}${due > 0 ? '' : ' · Pagada completa'}`,
      due > 0 && balancePlain(b, s, siteUrl),
      due <= 0 && ctx.askReceipt && `Sube el comprobante de tu transferencia: ${transferUrl(siteUrl, b)}`,
      '',
      textFooter({ siteUrl, settings: s }),
    ),
  }
}

/** Empezó la estadía y queda saldo: cómo pagarlo, según el medio elegido en el panel. */
export function guestBalance(ctx: EmailContext): Email {
  const { booking: b, cabin, settings: s, siteUrl } = ctx
  const due = formatCLP(b.total - b.amount_paid)
  const via = payViaOf(b, transferReady(s))
  const how =
    via === 'transferencia'
      ? { text: 'Se paga por transferencia: en tu página de pago están los datos de la cuenta y ahí mismo adjuntas el comprobante.', cta: 'Ver datos y subir comprobante', hint: 'Por transferencia' }
      : via === 'efectivo'
        ? { text: 'Quedamos en que lo pagas en efectivo: puedes entregarlo a quien te recibe.', cta: null, hint: 'En efectivo' }
        : via === 'otro'
          ? { text: 'Escríbenos por WhatsApp y coordinamos el pago.', cta: null, hint: 'A coordinar' }
          : { text: `Puedes pagarlo ahora con ${via === 'paypal' ? 'PayPal' : 'Mercado Pago'}.`, cta: `Pagar saldo ${due}`, hint: `Con ${via === 'paypal' ? 'PayPal' : 'Mercado Pago'}` }
  const helpWa = wa(s.whatsapp, `Hola, tengo una consulta sobre el saldo de mi reserva ${b.code}.`)
  const subject = `Saldo de tu estadía: ${due} · ${b.code}`
  const preheader = `Ya empezó tu estadía en ${cabin.name}. Queda un saldo de ${due}.`
  const body =
    eyebrow('Saldo de tu reserva') +
    h1(`¡Que disfrutes tu estadía, ${b.guest_first_name}!`) +
    p(`Ya empezó tu estadía en <strong>${esc(cabin.name)}</strong> y queda un saldo de <strong>${due}</strong>. ${how.text}`) +
    codePill(b.code) +
    details(
      [
        { label: 'Total de la estadía', value: formatCLP(b.total) },
        ...(b.amount_paid > 0 ? [{ label: 'Abonado', value: formatCLP(b.amount_paid) }] : []),
        { label: 'Saldo por pagar', value: due, strong: true, hint: how.hint },
      ],
      { title: 'Tu pago' },
    ) +
    (how.cta ? buttons(button(payUrl(siteUrl, b), how.cta)) : '') +
    divider() +
    p('Si ya lo pagaste o tienes dudas, escríbenos y lo revisamos.', { mb: 10 }) +
    buttons(button(helpWa, 'Escribir por WhatsApp', 'dark'))
  return {
    subject,
    preheader,
    html: layout({ title: subject, preheader, body, footer: footer(ctx, `Recibes este correo por tu reserva ${b.code}`) }),
    text: text(
      `Hola ${b.guest_first_name}:`,
      '',
      `Ya empezó tu estadía en ${cabin.name} y queda un saldo de ${due} (reserva ${b.code}). ${how.text}`,
      how.cta && `${via === 'transferencia' ? 'Datos y comprobante' : 'Pagar'}: ${payUrl(siteUrl, b)}`,
      '',
      `Si ya lo pagaste o tienes dudas, escríbenos: ${helpWa}`,
      '',
      textFooter({ siteUrl, settings: s }),
    ),
  }
}

/** Subió el comprobante de su transferencia: queda por revisar. */
export function guestReceiptReceived(ctx: EmailContext, amount: number): Email {
  const { booking: b, cabin, settings: s, siteUrl } = ctx
  const subject = `Recibimos tu comprobante · ${b.code}`
  const preheader = 'Lo estamos revisando. Te avisamos por correo apenas quede acreditado.'
  const next = b.status === 'pending' ? 'Tus fechas siguen apartadas mientras lo revisamos. Apenas validemos la transferencia, te llega la confirmación de tu reserva.' : 'Tu reserva sigue confirmada. Apenas validemos la transferencia, te llega el correo de pago recibido.'
  const body =
    eyebrow('Comprobante recibido') +
    h1(`Gracias, ${b.guest_first_name}`) +
    p(`Recibimos el comprobante de tu transferencia de <strong>${formatCLP(amount)}</strong> para tu estadía en <strong>${esc(cabin.name)}</strong>.`) +
    codePill(b.code) +
    notice(next) +
    buttons(button(transferUrl(siteUrl, b), 'Ver el estado', 'secondary'))
  return {
    subject,
    preheader,
    html: layout({ title: subject, preheader, body, footer: footer(ctx, `Recibes este correo por tu reserva ${b.code}`) }),
    text: text(`Hola ${b.guest_first_name}:`, '', `Recibimos el comprobante de tu transferencia de ${formatCLP(amount)} (reserva ${b.code}, ${cabin.name}).`, next, '', `Ver el estado: ${transferUrl(siteUrl, b)}`, '', textFooter({ siteUrl, settings: s })),
  }
}

/** El comprobante no se pudo validar. */
export function guestReceiptRejected(ctx: EmailContext, reason: string): Email {
  const { booking: b, settings: s, siteUrl } = ctx
  const subject = `No pudimos validar tu comprobante · ${b.code}`
  const preheader = 'Revísalo y vuelve a subirlo en tu página de pago.'
  const helpWa = wa(s.whatsapp, `Hola, tengo una consulta sobre el comprobante de mi reserva ${b.code}.`)
  const body =
    eyebrow('Comprobante por corregir') +
    h1(`Hola, ${b.guest_first_name}`) +
    p('Revisamos el comprobante de tu transferencia, pero no pudimos validarlo.') +
    (reason ? notice(`<strong>Motivo:</strong> ${esc(reason)}`) : '') +
    p('Puedes subir otro en tu página de pago. Si ya transferiste y crees que es un error, escríbenos.') +
    buttons(button(transferUrl(siteUrl, b), 'Subir otro comprobante'), button(helpWa, 'Escribir por WhatsApp', 'dark'))
  return {
    subject,
    preheader,
    html: layout({ title: subject, preheader, body, footer: footer(ctx, `Recibes este correo por tu reserva ${b.code}`) }),
    text: text(`Hola ${b.guest_first_name}:`, '', 'No pudimos validar el comprobante de tu transferencia.', reason && `Motivo: ${reason}`, '', `Sube otro aquí: ${transferUrl(siteUrl, b)}`, `¿Dudas? WhatsApp: ${helpWa}`, '', textFooter({ siteUrl, settings: s })),
  }
}

export function renderTemplate(id: TemplateId, ctx: EmailContext): Email {
  switch (id) {
    case 'guest-confirmed':
      return guestConfirmed(ctx)
    case 'guest-reminder-early':
      return guestReminder(ctx, addDays(ctx.booking.check_in, -ctx.settings.early_reminder_days))
    case 'guest-reminder':
      return guestReminder(ctx, addDays(ctx.booking.check_in, -ctx.settings.reminder_days))
    case 'guest-thanks':
      return guestThanks(ctx)
    case 'guest-abandoned':
      return guestAbandoned(ctx)
    case 'guest-cancelled':
      return guestCancelled(ctx)
    case 'guest-payment-link': {
      const pct = ctx.settings.deposit_percent || 50
      const booking = { ...ctx.booking, status: 'pending' as const, source: 'manual' as const, amount_paid: 0, deposit_amount: Math.round((ctx.booking.total * pct) / 100), expires_at: new Date(Date.now() + 24 * 3600_000).toISOString() }
      return guestPaymentLink({ ...ctx, booking })
    }
    case 'guest-payment-received': {
      const half = Math.round(ctx.booking.total / 2)
      return guestPaymentReceived({ ...ctx, booking: { ...ctx.booking, amount_paid: ctx.booking.total } }, half)
    }
    case 'guest-balance':
      return guestBalance({ ...ctx, booking: { ...ctx.booking, source: 'manual', amount_paid: Math.round(ctx.booking.total / 2), ...(transferReady(ctx.settings) ? { pay_via: 'transferencia', payment_method: 'transferencia' } : {}) } })
    case 'guest-receipt-received':
      return guestReceiptReceived(ctx, ctx.booking.total)
    case 'guest-receipt-rejected':
      return guestReceiptRejected(ctx, 'El monto del comprobante no coincide con el de la reserva.')
    case 'owner-new':
      return ownerNew(ctx)
    case 'owner-abandoned':
      return ownerAbandoned(ctx)
    case 'owner-alert':
      return ownerAlert(ctx, `Revisar pago de reserva ${ctx.booking.code}`, 'El monto pagado en Mercado Pago no coincide con el total de la reserva. Revisa el pago antes de confirmar.', ctx.booking, ctx.cabin)
  }
}
