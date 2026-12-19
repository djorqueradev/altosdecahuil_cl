import { buildCalendarFeed, isCalendarFeedToken } from '@/lib/calendar-feed'

/**
 * Calendario de reservas para el teléfono (suscripción iCal).
 * /api/calendario/<clave>.ics            todas las cabañas
 * /api/calendario/<clave>.ics?cabana=…   una cabaña
 */
export async function GET(req: Request, ctx: RouteContext<'/api/calendario/[token]'>) {
  const { token } = await ctx.params
  if (!(await isCalendarFeedToken(token.replace(/\.ics$/i, '')))) return new Response('No encontrado', { status: 404 })
  const cabana = new URL(req.url).searchParams.get('cabana') || undefined
  const ics = await buildCalendarFeed(cabana)
  return new Response(ics, {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'inline; filename="altos-de-cahuil.ics"',
      'Cache-Control': 'private, no-store',
      'X-Robots-Tag': 'noindex',
    },
  })
}
