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
}

export type GuideSection = { id: string; title: string; intro: string; places: GuidePlace[] }

export const guide: GuideSection[] = [
  {
    id: 'que-hacer',
    title: 'Qué hacer',
    intro: 'Salinas, lagunas, miradores y algunas de las mejores olas de Chile, a pocos minutos de las cabañas.',
    places: [
      {
        name: 'Mirador Salinas de Barrancas',
        tag: 'Cultura',
        text: 'Explorar las tradicionales salinas y aprender sobre la extracción de sal. Es una experiencia cultural única y hermosa para fotografías.',
        placeId: 'ChIJm5a_9RdVYZYRpd9N6a2E4-4',
      },
      {
        name: 'Camino a Cáhuil',
        tag: 'Paseo',
        text: 'Cáhuil es un tranquilo pueblo costero cerca de Pichilemu, conocido por sus salinas tradicionales, playas como Barrancas y su laguna, ideal para paseos en bote y deportes acuáticos. Perfecto para quienes buscan naturaleza, descanso y conexión con las tradiciones locales.',
        query: 'Camino a Cahuil, Pichilemu',
      },
      {
        name: 'Punta de Lobos',
        tag: 'Mirador',
        text: 'Reconocida internacionalmente como uno de los mejores lugares para surfear, con paisajes impresionantes y un mirador para disfrutar de vistas espectaculares.',
        placeId: 'ChIJNSqRATNXYZYRIZj4BNkvdrQ',
      },
      {
        name: 'Clases de surf en Punta de Lobos',
        tag: 'Surf',
        text: 'Para principiantes y surfistas avanzados que quieren probar las olas de este famoso punto de surf.',
        placeId: 'ChIJNSqRATNXYZYRIZj4BNkvdrQ',
        query: 'Punta de Lobos',
      },
      {
        name: 'Laguna de Cáhuil',
        tag: 'Naturaleza',
        text: 'Ideal para kayak, paddleboard o paseos en bote, en un entorno tranquilo y pintoresco.',
        placeId: 'ChIJQSchZiBUYZYREmhxknK7ONA',
      },
      {
        name: 'Infiernillo',
        tag: 'Atardecer',
        text: 'Ideal para caminatas al atardecer y para ver las olas rompiendo contra las rocas, en un ambiente sereno.',
        placeId: 'ChIJRfndVN5ZYZYRe4fB1ots_uU',
        query: 'Infiernillo, Pichilemu',
      },
      {
        name: 'La Puntilla',
        tag: 'Playa',
        text: 'Playa popular para deportes acuáticos como windsurf y kitesurf, y un excelente lugar para relajarse.',
        placeId: 'ChIJKzKxe9xZYZYRIjMh_pokAZM',
        query: 'La Puntilla, Pichilemu',
      },
      {
        name: 'Museo del Niño Rural',
        tag: 'Familia',
        text: 'Una experiencia educativa que muestra la vida rural de la zona, ideal para familias y para quienes se interesan por la cultura local.',
        placeId: 'ChIJ7cakVgxWYZYR3op7DmHEqws',
      },
      {
        name: 'Feria Artesanal de Cáhuil',
        tag: 'Compras',
        text: 'Para encontrar recuerdos únicos y apoyar a los artesanos locales.',
        placeId: 'ChIJH29hbABVYZYRaZ4F5eW7YDE',
      },
    ],
  },
  {
    id: 'donde-comer',
    title: 'Dónde comer',
    intro: 'Pescados y mariscos frente a la laguna, cocina de tradición y pizzas artesanales.',
    places: [
      {
        name: 'Restaurant Las Salinas',
        tag: 'Pescados y mariscos',
        text: 'En Cáhuil, a 13 km al sur de Pichilemu. Restaurante familiar con pescados y mariscos frescos de la zona, amplios espacios y una terraza con vista a la laguna de Cáhuil.',
        placeId: 'ChIJeRQ04S9UYZYRhzTYz1OGdPI',
        query: 'Restaurant Las Salinas Cahuil',
      },
      {
        name: 'Restorán El Buzo',
        tag: 'Cocina chilena',
        text: 'Con tradición desde 1982, conocido por sus platos abundantes y sabrosos. El segundo piso es muy acogedor y tiene vista al mar de Cáhuil.',
        placeId: 'ChIJN0yj-yVUYZYRZ4ITOmYFF3o',
        query: 'Restorán El Buzo Cahuil',
      },
      {
        name: 'Marea Baja Pizzería',
        tag: 'Pizzas y café',
        text: 'Desde 2017, pizzas artesanales de masa delgada y crujiente con ingredientes frescos, café de especialidad y una terraza con ambiente relajado y familiar.',
        hours: 'Mié y jue 17:00–22:00 · Vie y sáb 13:00–22:00 · Dom 13:00–21:00',
        placeId: 'ChIJ75TQqidUYZYRPBQSm-mcOl4',
        query: 'Marea Baja Pizzeria Cahuil',
      },
    ],
  },
]

export function mapsUrl(p: GuidePlace): string {
  const q = new URLSearchParams({ api: '1', query: p.query ?? `${p.name}, Pichilemu` })
  if (p.placeId) q.set('query_place_id', p.placeId)
  return `https://www.google.com/maps/search/?${q}`
}
