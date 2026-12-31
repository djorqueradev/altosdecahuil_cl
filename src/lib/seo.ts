// Datos estructurados (schema.org) para que Google y los asistentes con IA entiendan el sitio.
import { site } from './site'
import { env } from './env'
import type { PublicCabin } from './types'

const abs = (path: string) => (path.startsWith('http') ? path : `${env.canonicalUrl()}${path.startsWith('/') ? '' : '/'}${path}`)
const time = (s: string) => (/^\d{1,2}:\d{2}$/.test(s) ? (s.length === 4 ? `0${s}` : s) : undefined)

export function lodgingJsonLd(cabins: PublicCabin[], opts: { checkIn?: string; checkOut?: string; petsAllowed?: boolean | null }) {
  const prices = cabins.map((c) => c.price_per_night).filter((n) => n > 0)
  const url = env.canonicalUrl()
  return {
    '@context': 'https://schema.org',
    '@type': 'LodgingBusiness',
    '@id': `${url}/#negocio`,
    name: site.name,
    description: 'Dos cabañas de madera con terraza, cocina equipada y fogón en la costa de Cáhuil, pasado Punta de Lobos, Pichilemu.',
    url,
    image: [abs('/fotos/hero_lobos.jpg'), ...cabins.map((c) => abs(c.cover_image))],
    telephone: site.phone,
    email: site.email,
    address: {
      '@type': 'PostalAddress',
      streetAddress: site.address,
      addressLocality: 'Cáhuil, Pichilemu',
      addressRegion: "O'Higgins",
      addressCountry: 'CL',
    },
    hasMap: site.mapsHref,
    ...(prices.length ? { priceRange: `$${Math.min(...prices).toLocaleString('es-CL')} – $${Math.max(...prices).toLocaleString('es-CL')} CLP por noche` } : {}),
    currenciesAccepted: 'CLP',
    paymentAccepted: 'Tarjeta de crédito, tarjeta de débito, Mercado Pago, PayPal, transferencia',
    ...(time(opts.checkIn ?? '') ? { checkinTime: time(opts.checkIn!) } : {}),
    ...(time(opts.checkOut ?? '') ? { checkoutTime: time(opts.checkOut!) } : {}),
    ...(typeof opts.petsAllowed === 'boolean' ? { petsAllowed: opts.petsAllowed } : {}),
    numberOfRooms: cabins.length,
    sameAs: site.listings.map((l) => l.url),
    containsPlace: cabins.map((c) => ({ '@id': `${url}/cabanas/${c.slug}#alojamiento` })),
  }
}

export function cabinJsonLd(c: PublicCabin) {
  const url = env.canonicalUrl()
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'Accommodation',
      '@id': `${url}/cabanas/${c.slug}#alojamiento`,
      name: `${c.name} · ${site.name}`,
      description: c.short_description || c.description,
      url: `${url}/cabanas/${c.slug}`,
      image: (c.gallery.length ? c.gallery : [c.cover_image]).slice(0, 8).map(abs),
      occupancy: { '@type': 'QuantitativeValue', maxValue: c.capacity, unitText: 'personas' },
      amenityFeature: c.amenities.map((a) => ({ '@type': 'LocationFeatureSpecification', name: a, value: true })),
      containedInPlace: { '@id': `${url}/#negocio` },
      ...(c.price_per_night > 0
        ? {
            offers: {
              '@type': 'Offer',
              url: `${url}/cabanas/${c.slug}`,
              priceCurrency: 'CLP',
              priceSpecification: { '@type': 'UnitPriceSpecification', price: c.price_per_night, priceCurrency: 'CLP', unitText: 'noche' },
              availability: 'https://schema.org/InStock',
            },
          }
        : {}),
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Inicio', item: url },
        { '@type': 'ListItem', position: 2, name: 'Cabañas', item: `${url}/cabanas` },
        { '@type': 'ListItem', position: 3, name: c.name, item: `${url}/cabanas/${c.slug}` },
      ],
    },
  ]
}

/** <script type="application/ld+json"> seguro (sin cerrar la etiqueta con "</"). */
export const jsonLdHtml = (data: unknown) => ({ __html: JSON.stringify(data).replace(/</g, '\\u003c') })
