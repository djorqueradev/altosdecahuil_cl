// Guía del lugar: la misma que Carolina publicó en Airbnb ("Altos de Cahuil: Guía del viajero").

export type GuidePlace = {
  name: string
  tag: string
  text: string
  /** Google Place ID, para abrir el lugar exacto en Google Maps. */
  placeId?: string
  /** Texto de búsqueda en Maps (por defecto, el nombre + Pichilemu). */
  query?: string
  hours?: string
  /** Foto en /public. Las de Wikimedia Commons llevan su crédito (licencias CC). */
  photo?: string
  credit?: { author: string; license: string; url: string }
}

export type GuideGroup = { title: string; places: GuidePlace[] }
export type GuideSection = { id: string; title: string; intro: string; groups: GuideGroup[] }

const commons = (file: string, author: string, license: string) => ({
  author,
  license,
  url: `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(file.replace(/ /g, '_'))}`,
})

export const guide: GuideSection[] = [
  {
    id: 'que-hacer',
    title: 'Qué hacer',
    intro: 'Salinas, lagunas, miradores y algunas de las mejores olas de Chile, a pocos minutos de las cabañas.',
    groups: [
      {
        title: 'Mar y surf',
        places: [
          {
            name: 'Punta de Lobos',
            tag: 'Mirador',
            text: 'Reconocida internacionalmente como uno de los mejores lugares para surfear, con paisajes impresionantes y un mirador para disfrutar de vistas espectaculares.',
            placeId: 'ChIJNSqRATNXYZYRIZj4BNkvdrQ',
            photo: '/fotos/hero_lobos.jpg',
          },
          {
            name: 'Clases de surf',
            tag: 'Surf',
            text: 'Para principiantes y surfistas avanzados que quieren probar las olas de este famoso punto de surf.',
            placeId: 'ChIJNSqRATNXYZYRIZj4BNkvdrQ',
            query: 'Punta de Lobos',
            photo: '/guia/surf.jpg',
            credit: commons('Surfer in Punta de Lobos, Pichilemu - 1.jpg', 'Christian Córdova', 'CC BY 2.0'),
          },
          {
            name: 'Infiernillo',
            tag: 'Atardecer',
            text: 'Ideal para caminatas al atardecer y para ver las olas rompiendo contra las rocas, en un ambiente sereno.',
            placeId: 'ChIJRfndVN5ZYZYRe4fB1ots_uU',
            query: 'Infiernillo, Pichilemu',
            photo: '/guia/infiernillo.jpg',
            credit: commons('Playa Infiernillo, Pichilemu 20200125 01.jpg', 'Carlos Figueroa', 'CC BY-SA 4.0'),
          },
          {
            name: 'La Puntilla',
            tag: 'Playa',
            text: 'Playa popular para deportes acuáticos como windsurf y kitesurf, y un excelente lugar para relajarse.',
            placeId: 'ChIJKzKxe9xZYZYRIjMh_pokAZM',
            query: 'La Puntilla, Pichilemu',
            photo: '/guia/puntilla.jpg',
            credit: commons('Playa Pichilemu - panoramio (1).jpg', 'Nelson Pérez', 'CC BY-SA 3.0'),
          },
        ],
      },
      {
        title: 'Cáhuil y alrededores',
        places: [
          {
            name: 'Laguna de Cáhuil',
            tag: 'Naturaleza',
            text: 'Ideal para kayak, paddleboard o paseos en bote, en un entorno tranquilo y pintoresco.',
            placeId: 'ChIJQSchZiBUYZYREmhxknK7ONA',
            photo: '/guia/laguna.jpg',
            credit: commons('Botes En Cahuil (72478537).jpeg', 'Rosario Nieto Chadwick', 'CC BY 3.0'),
          },
          {
            name: 'Mirador Salinas de Barrancas',
            tag: 'Cultura',
            text: 'Las tradicionales salinas, donde se puede aprender sobre la extracción de sal. Una experiencia única y muy linda para fotografías.',
            placeId: 'ChIJm5a_9RdVYZYRpd9N6a2E4-4',
            photo: '/guia/salinas.jpg',
            credit: commons('Salinas Cahuil.jpg', 'Javier Rubilar', 'CC BY-SA 2.0'),
          },
          {
            name: 'Camino a Cáhuil',
            tag: 'Paseo',
            text: 'Un tranquilo pueblo costero conocido por sus salinas, playas como Barrancas y su laguna, ideal para paseos en bote. Naturaleza, descanso y tradiciones locales.',
            query: 'Cahuil, Pichilemu',
            photo: '/guia/camino-cahuil.jpg',
            credit: commons('Laguna y Puente Cähuil, comuna de Pichilemu, Chile.jpg', 'Marco Antonio Correa Flores', 'CC BY-SA 4.0'),
          },
          {
            name: 'Feria Artesanal de Cáhuil',
            tag: 'Compras',
            text: 'Para encontrar recuerdos únicos, como la sal de Cáhuil, y apoyar a los artesanos locales.',
            placeId: 'ChIJH29hbABVYZYRaZ4F5eW7YDE',
            photo: '/guia/feria.jpg',
            credit: commons('Montículo de Sal en Cahuil.JPG', 'Hprmedina', 'Dominio público'),
          },
          {
            name: 'Museo del Niño Rural',
            tag: 'Familia',
            text: 'Una experiencia educativa sobre la vida rural de la zona, ideal para familias y para quienes se interesan por la cultura local.',
            placeId: 'ChIJ7cakVgxWYZYR3op7DmHEqws',
            photo: '/guia/museo.jpg',
            credit: commons('Museo los ciruelos 01.JPG', 'Gallardoval', 'CC BY-SA 3.0'),
          },
        ],
      },
    ],
  },
  {
    id: 'donde-comer',
    title: 'Dónde comer',
    intro: 'Pescados y mariscos frente a la laguna, cocina de tradición y pizzas artesanales.',
    groups: [
      {
        title: 'En Cáhuil',
        places: [
          {
            name: 'Restaurant Las Salinas',
            tag: 'Pescados y mariscos',
            text: 'Restaurante familiar con pescados y mariscos frescos de la zona, amplios espacios y una terraza con vista a la laguna de Cáhuil.',
            placeId: 'ChIJeRQ04S9UYZYRhzTYz1OGdPI',
            query: 'Restaurant Las Salinas Cahuil',
          },
          {
            name: 'Restorán El Buzo',
            tag: 'Cocina chilena',
            text: 'Con tradición desde 1982, conocido por sus platos abundantes y sabrosos. El segundo piso es muy acogedor y tiene vista al mar.',
            placeId: 'ChIJN0yj-yVUYZYRZ4ITOmYFF3o',
            query: 'Restorán El Buzo Cahuil',
          },
          {
            name: 'Marea Baja Pizzería',
            tag: 'Pizzas y café',
            text: 'Desde 2017, pizzas artesanales de masa delgada y crujiente, café de especialidad y una terraza con ambiente relajado y familiar.',
            hours: 'Mié y jue 17–22 h · Vie y sáb 13–22 h · Dom 13–21 h',
            placeId: 'ChIJ75TQqidUYZYRPBQSm-mcOl4',
            query: 'Marea Baja Pizzeria Cahuil',
          },
        ],
      },
    ],
  },
]

export function mapsUrl(p: GuidePlace): string {
  const q = new URLSearchParams({ api: '1', query: p.query ?? `${p.name}, Pichilemu` })
  if (p.placeId) q.set('query_place_id', p.placeId)
  return `https://www.google.com/maps/search/?${q}`
}
