import type { Instrumentation } from 'next'

export function register() {}

/** Cualquier error no controlado del servidor queda en Panel → Errores (además de los logs de Vercel). */
export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return
  const digest = typeof err === 'object' && err !== null && 'digest' in err ? String((err as { digest?: unknown }).digest) : ''
  // Redirecciones y "no encontrado" de Next no son errores.
  if (/^(NEXT_REDIRECT|NEXT_NOT_FOUND|NEXT_HTTP_ERROR_FALLBACK|DYNAMIC_SERVER_USAGE|BAILOUT_TO_CLIENT_SIDE_RENDERING)/.test(digest)) return
  // Clientes con una versión vieja de la página después de publicar cambios: no es una falla real.
  if (err instanceof Error && /Failed to find Server Action|This request might be from an older or newer deployment/i.test(err.message)) return
  const { logError, categoryForPath } = await import('@/lib/errors')
  const path = request.path.split('?')[0]
  await logError({
    category: categoryForPath(path),
    error: err,
    context: { ruta: path, metodo: request.method, archivo: context.routePath, tipo: context.routeType },
    key: `${path}|${err instanceof Error ? err.message.slice(0, 120) : ''}`,
  })
}
