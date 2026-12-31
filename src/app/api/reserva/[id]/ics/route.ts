import { buildICS } from '@/lib/ical'
import { env } from '@/lib/env'
import { site } from '@/lib/site'
import { supabaseAdmin } from '@/lib/supabase/admin'

// Archivo .ics para que el huésped agregue su estadía al calendario.
export async function GET(_req: Request, ctx: RouteContext<'/api/reserva/[id]/ics'>) {
  const { id } = await ctx.params
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response('No encontrado', { status: 404 })
  const { data } = await supabaseAdmin()
    .from('bookings')
    .select('id, code, check_in, check_out, status, cabins!bookings_cabin_id_fkey(name)')
    .eq('id', id)
    .maybeSingle()
  if (!data || data.status !== 'confirmed') return new Response('No encontrado', { status: 404 })
  const cabin = (data.cabins as unknown as { name: string } | null)?.name ?? 'Cabaña'
  const ics = buildICS(site.name, [
    {
      uid: `${data.code}@altosdecahuil`,
      start: data.check_in,
      end: data.check_out,
      summary: `${site.name} · ${cabin}`,
      location: `${site.address}, ${site.locality}`,
      url: `${env.siteUrl()}/reserva/${data.id}/gestionar`,
      description: [
        `Reserva ${data.code} en ${cabin}.`,
        '',
        `Ver mi reserva: ${env.siteUrl()}/reserva/${data.id}`,
        `Cambiar fechas o cancelar: ${env.siteUrl()}/reserva/${data.id}/gestionar`,
        `Cómo llegar: ${site.mapsHref}`,
      ].join('\n'),
    },
  ])
  return new Response(ics, {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': `attachment; filename="reserva-${data.code}.ics"`,
    },
  })
}
