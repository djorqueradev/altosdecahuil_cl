import 'server-only'
import webpush from 'web-push'
import { env } from '@/lib/env'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { logError } from '@/lib/errors'

/**
 * Notificaciones push para el panel (app instalada en el celular o el navegador del computador).
 * Las claves VAPID se generan solas la primera vez y quedan en Supabase (tabla app_secrets),
 * así no hay que manejar ninguna clave a mano.
 */

type Vapid = { publicKey: string; privateKey: string }
let cached: Vapid | null = null

export async function vapidKeys(): Promise<Vapid | null> {
  if (cached) return cached
  const db = supabaseAdmin()
  const read = async () => {
    const { data, error } = await db.from('app_secrets').select('value').eq('key', 'vapid').maybeSingle()
    if (error) return undefined // la tabla aún no existe
    return data ? (JSON.parse(data.value) as Vapid) : null
  }
  let v = await read()
  if (v === undefined) return null
  if (!v) {
    const k = webpush.generateVAPIDKeys()
    await db.from('app_secrets').insert({ key: 'vapid', value: JSON.stringify(k) }) // si otro lo creó antes, falla y leemos ese
    v = await read()
  }
  cached = v ?? null
  return cached
}

export type PushMessage = { title: string; body: string; url?: string; tag?: string }

/** Manda una notificación a todos los dispositivos del panel. Nunca lanza error. */
export async function notifyAdmins(msg: PushMessage) {
  try {
    const keys = await vapidKeys()
    if (!keys) return
    const db = supabaseAdmin()
    const { data: subs } = await db.from('push_subscriptions').select('id, endpoint, p256dh, auth')
    if (!subs?.length) return
    webpush.setVapidDetails(`mailto:${env.ownerEmail() || 'altos.cahuil@gmail.com'}`, keys.publicKey, keys.privateKey)
    const payload = JSON.stringify({ title: msg.title, body: msg.body, url: msg.url ?? '/admin', tag: msg.tag })
    await Promise.all(
      subs.map(async (s) => {
        try {
          await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 60 * 60 * 24, urgency: 'high' })
          await db.from('push_subscriptions').update({ last_ok_at: new Date().toISOString() }).eq('id', s.id)
        } catch (e) {
          const code = (e as { statusCode?: number }).statusCode
          // El dispositivo desactivó las notificaciones o desinstaló la app: lo sacamos de la lista.
          if (code === 404 || code === 410) await db.from('push_subscriptions').delete().eq('id', s.id)
          else await logError({ category: 'notificacion', message: `No llegó la notificación "${msg.title}" a un dispositivo (${code ?? 'sin respuesta'})`, error: e, key: `push-${code}` })
        }
      }),
    )
  } catch (e) {
    await logError({ category: 'notificacion', message: `No se pudo enviar la notificación "${msg.title}"`, error: e, key: 'push-general' })
  }
}
