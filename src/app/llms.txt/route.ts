import { getCabins } from '@/lib/data'
import { env } from '@/lib/env'
import { formatCLP } from '@/lib/money'
import { getSettings } from '@/lib/settings'
import { site } from '@/lib/site'

export const revalidate = 3600

/** Resumen del sitio para asistentes con IA (https://llmstxt.org). */
export async function GET() {
  const url = env.canonicalUrl()
  const [cabins, s] = await Promise.all([getCabins().catch(() => []), getSettings()])
  const lines = [
    `# ${site.name}`,
    '',
    `> Dos cabañas de madera con terraza, cocina equipada y fogón en la costa de Cáhuil, Pichilemu (Región de O'Higgins, Chile), pasado Punta de Lobos. Se reservan directo en ${url} con pago en línea (Mercado Pago o PayPal).`,
    '',
    `- Dirección: ${site.address}, ${site.locality}, ${site.region}`,
    `- Contacto: ${site.phone} (WhatsApp) · ${site.email}`,
    s.check_in_from ? `- Check-in desde las ${s.check_in_from}${s.check_out_until ? ` · check-out hasta las ${s.check_out_until}` : ''}` : '',
    s.pets_policy ? `- Mascotas: ${s.pets_policy}` : '',
    s.cancellation_policy ? `- Cancelación: ${s.cancellation_policy}` : '',
    ...site.listings.map((l) => `- También en ${l.name}: ${l.rating}/${l.scale} (${l.reviews}) · ${l.url}`),
    '',
    '## Cabañas',
    '',
    ...cabins.map((c) => `- [${c.name}](${url}/cabanas/${c.slug}): ${c.short_description} Hasta ${c.capacity} personas · ${c.bedrooms_summary}${c.price_per_night ? ` · desde ${formatCLP(c.price_per_night)} por noche` : ''}${c.min_nights > 1 ? ` · mínimo ${c.min_nights} noches` : ''}.`),
    '',
    '## Páginas',
    '',
    `- [Reservar](${url}/reservar): disponibilidad y pago en línea`,
    `- [Guía de la zona](${url}/guia)`,
    `- [Condiciones](${url}/condiciones)`,
    '',
  ].filter((l, i, a) => l !== '' || a[i - 1] !== '')
  return new Response(lines.join('\n'), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
}
