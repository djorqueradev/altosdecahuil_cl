/**
 * Calendario de una cabaña dentro de Airbnb o Booking. Airbnb trae el número del anuncio en el enlace iCal;
 * el de Booking no identifica la cabaña, así que abre el inicio de la extranet.
 */
export function channelCalendarUrl(channel: 'airbnb' | 'booking', icalUrl = ''): string {
  if (channel === 'booking') return 'https://admin.booking.com/'
  const id = /ical\/(\d+)\.ics/.exec(icalUrl)?.[1]
  return id ? `https://www.airbnb.cl/multicalendar/${id}` : 'https://www.airbnb.cl/multicalendar'
}
