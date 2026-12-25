'use client'

import { useCallback, useEffect, useState } from 'react'
import { IconClose } from '@/components/icons'
import { pushPublicKeyAction, subscribePushAction, testPushAction, unsubscribePushAction } from '../actions'
import { useAdmin } from './admin-provider'
import { cls } from './ui'

type State = 'loading' | 'unsupported' | 'needs-install' | 'denied' | 'off' | 'on'

const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true

function deviceName() {
  const ua = navigator.userAgent
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : 'Dispositivo'
  const br = /CriOS|Chrome/.test(ua) ? 'Chrome' : /Firefox|FxiOS/.test(ua) ? 'Firefox' : /Safari/.test(ua) ? 'Safari' : ''
  return `${os}${br ? ` · ${br}` : ''}${isStandalone() ? ' (app)' : ''}`
}

function keyBytes(base64: string) {
  const pad = '='.repeat((4 - (base64.length % 4)) % 4)
  const raw = atob((base64 + pad).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(raw, (c) => c.charCodeAt(0))
}

// Ámbito "/admin" (sin barra final) para cubrir también la página /admin (Hoy).
const SCOPE = '/admin'

async function currentSub() {
  const reg = await navigator.serviceWorker.getRegistration(SCOPE)
  return reg ? reg.pushManager.getSubscription() : null
}

/** Registra el service worker y espera a que quede activo (sin depender de serviceWorker.ready). */
async function activeRegistration() {
  // Limpia el registro anterior con ámbito "/admin/" (no cubría /admin).
  for (const r of await navigator.serviceWorker.getRegistrations()) {
    if (new URL(r.scope).pathname === '/admin/') await r.unregister()
  }
  const reg = await navigator.serviceWorker.register('/sw.js', { scope: SCOPE })
  if (reg.active) return reg
  const sw = reg.installing ?? reg.waiting
  await new Promise<void>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('El celular tardó demasiado en preparar los avisos. Cierra la app, ábrela de nuevo e intenta otra vez.')), 15000)
    sw?.addEventListener('statechange', () => {
      if (sw.state === 'activated') {
        clearTimeout(t)
        resolve()
      }
    })
    if (!sw) {
      clearTimeout(t)
      resolve()
    }
  })
  return reg
}

/** Activar / desactivar los avisos de reservas en este celular o computador. */
export function PushToggle({ compact = false }: { compact?: boolean }) {
  const { run } = useAdmin()
  const [state, setState] = useState<State>('loading')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [hidden, setHidden] = useState(false)

  const check = useCallback(async () => {
    const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
    if (!supported) return setState(isIOS() && !isStandalone() ? 'needs-install' : 'unsupported')
    if (Notification.permission === 'denied') return setState('denied')
    const sub = await currentSub().catch(() => null)
    setState(sub && Notification.permission === 'granted' ? 'on' : 'off')
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- leer el estado del navegador al montar
    check()
    try {
      if (compact && localStorage.getItem('ac_push_hint') === 'off') setHidden(true)
    } catch {}
  }, [check, compact])

  async function enable() {
    setError(null)
    setBusy(true)
    try {
      const perm = await Notification.requestPermission()
      if (perm !== 'granted') {
        setState(perm === 'denied' ? 'denied' : 'off')
        return
      }
      const reg = await activeRegistration()
      const key = await pushPublicKeyAction()
      if (!key) {
        setError('Falta correr el SQL de notificaciones en Supabase.')
        return
      }
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) }))
      const json = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } }
      const r = await run(() => subscribePushAction(json, deviceName()))
      if (r.ok) setState('on')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudieron activar las notificaciones.')
    } finally {
      setBusy(false)
    }
  }

  async function disable() {
    setBusy(true)
    try {
      const sub = await currentSub()
      if (sub) {
        await run(() => unsubscribePushAction(sub.endpoint))
        await sub.unsubscribe()
      }
      setState('off')
    } finally {
      setBusy(false)
    }
  }

  const installHelp = (
    <ol className="list-decimal space-y-1 pl-5 text-[13px] leading-relaxed text-sub">
      <li>En Safari, toca <strong className="text-cream">Compartir</strong> (el cuadrado con la flecha).</li>
      <li>Elige <strong className="text-cream">Agregar a inicio</strong> y confirma.</li>
      <li>Abre <strong className="text-cream">Panel Altos</strong> desde la pantalla de inicio, entra a Configuración y toca <strong className="text-cream">Activar notificaciones</strong>.</li>
    </ol>
  )

  // Versión corta para "Hoy": solo aparece si falta activarlas en este dispositivo.
  if (compact) {
    if (hidden || !(state === 'off' || state === 'needs-install')) return null
    return (
      <div className="mb-6 flex flex-wrap items-center gap-3 rounded-xl border border-amber/30 bg-amber/[0.07] px-4 py-3 text-sm">
        <p className="min-w-0 flex-1 text-sub">
          <strong className="text-cream">¿Avisos en este {/Mobi|Android|iPhone/.test(typeof navigator === 'undefined' ? '' : navigator.userAgent) ? 'celular' : 'dispositivo'}?</strong>{' '}
          {state === 'needs-install' ? 'Instala el panel como app (Compartir → Agregar a inicio) y actívalos desde Configuración.' : 'Te avisamos cuando alguien reserve y antes de cada llegada.'}
        </p>
        {state === 'off' && (
          <button type="button" disabled={busy} onClick={enable} className={cls.btnSm}>
            {busy ? 'Activando…' : 'Activar'}
          </button>
        )}
        <button
          type="button"
          aria-label="No mostrar más"
          onClick={() => {
            setHidden(true)
            try {
              localStorage.setItem('ac_push_hint', 'off')
            } catch {}
          }}
          className="flex h-8 w-8 items-center justify-center rounded-full text-muted hover:bg-surface-2 hover:text-cream"
        >
          <IconClose size={15} />
        </button>
        {error && <p className="w-full text-xs text-[#F4B4AC]">{error}</p>}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-3 text-sm">
      {state === 'loading' && <p className="text-muted">Revisando este dispositivo…</p>}
      {state === 'unsupported' && <p className="text-sub">Este navegador no permite notificaciones. Prueba con Chrome, Edge o Safari actualizados.</p>}
      {state === 'needs-install' && (
        <>
          <p className="text-sub">En iPhone, las notificaciones funcionan con el panel instalado como app:</p>
          {installHelp}
        </>
      )}
      {state === 'denied' && (
        <p className="text-sub">
          Las notificaciones están bloqueadas para este sitio. Actívalas en los ajustes del navegador
          {isIOS() ? ' (Ajustes → Notificaciones → Panel Altos)' : ' (el candado junto a la dirección → Notificaciones → Permitir)'} y vuelve aquí.
        </p>
      )}
      {state === 'off' && (
        <>
          <p className="text-sub">Recibe un aviso al instante cuando entre una reserva (web, link de pago, Airbnb o Booking) o cuando algo necesite tu atención.</p>
          <button type="button" disabled={busy} onClick={enable} className={`${cls.btn} self-start`}>
            {busy ? 'Activando…' : 'Activar notificaciones'}
          </button>
        </>
      )}
      {state === 'on' && (
        <>
          <p className="text-[#A7E3BC]">✓ Este dispositivo recibe las notificaciones.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => run(testPushAction)} className={cls.btnSm}>
              Enviar prueba
            </button>
            <button type="button" disabled={busy} onClick={disable} className={cls.ghostSm}>
              Desactivar en este dispositivo
            </button>
          </div>
        </>
      )}
      {error && <p className="text-xs text-[#F4B4AC]">{error}</p>}
    </div>
  )
}
