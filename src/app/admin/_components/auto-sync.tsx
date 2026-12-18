'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useRef } from 'react'
import { autoSyncAction } from '../actions'

/**
 * Mientras el panel está abierto y a la vista: sincroniza Booking/Airbnb al abrir, al volver a la app
 * y cada minuto, y refresca la pantalla si leyó algo. Con la app cerrada no corre (el celular la pausa):
 * para eso están la revisión cada 5 minutos y el aviso por correo.
 */
export function AutoSync() {
  const router = useRouter()
  const busy = useRef(false)

  useEffect(() => {
    const tick = async () => {
      if (busy.current || document.visibilityState !== 'visible') return
      busy.current = true
      try {
        const r = await autoSyncAction()
        if (r.ran) router.refresh()
      } catch {
        // sin conexión o sesión vencida: se intenta en el próximo minuto
      } finally {
        busy.current = false
      }
    }
    tick()
    const id = setInterval(tick, 60_000)
    const onVisible = () => document.visibilityState === 'visible' && tick()
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onVisible)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onVisible)
    }
  }, [router])

  return null
}
