'use client'

import { useSyncExternalStore, type ReactNode } from 'react'

const KEY = 'ac_whatsapp_normal'
const listeners = new Set<() => void>()
const subscribe = (fn: () => void) => {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}

type Mode = 'web' | 'normal' | 'iphone' | 'android'

function getMode(): Mode {
  const ua = navigator.userAgent
  const phone = /iPhone|iPod/.test(ua) ? 'iphone' : /Android/.test(ua) ? 'android' : null
  if (!phone) return 'web'
  try {
    if (localStorage.getItem(KEY) === '1') return 'normal'
  } catch {}
  return phone
}

const useMode = () => useSyncExternalStore<Mode>(subscribe, getMode, () => 'web')

/** wa.me abre WhatsApp normal cuando el teléfono tiene las dos apps: estas direcciones van directo a Business. */
function businessHref(href: string, mode: 'iphone' | 'android') {
  const url = new URL(href)
  const phone = url.pathname.slice(1)
  const text = url.searchParams.get('text')
  const query = [phone && `phone=${phone}`, text && `text=${encodeURIComponent(text)}`].filter(Boolean).join('&')
  if (mode === 'iphone') return `whatsapp-smb://send?${query}`
  return `intent://send?${query}#Intent;scheme=whatsapp;package=com.whatsapp.w4b;S.browser_fallback_url=${encodeURIComponent(href)};end`
}

/** Botón a un chat (recibe un link wa.me). En el teléfono abre WhatsApp Business. */
export function WaLink({ href, className, children }: { href: string; className?: string; children: ReactNode }) {
  const mode = useMode()
  if (mode === 'iphone' || mode === 'android') return <a href={businessHref(href, mode)} className={className}>{children}</a>
  return <a href={href} target="_blank" rel="noreferrer" className={className}>{children}</a>
}

/** Elegir la app en este teléfono: el iPhone no avisa si WhatsApp Business no está instalado. */
export function WaAppChoice() {
  const mode = useMode()
  if (mode === 'web') return null
  const normal = mode === 'normal'
  return (
    <p className="text-xs text-muted">
      En este teléfono se abre {normal ? 'WhatsApp normal' : 'WhatsApp Business'}.{' '}
      <button
        type="button"
        onClick={() => {
          try {
            if (normal) localStorage.removeItem(KEY)
            else localStorage.setItem(KEY, '1')
          } catch {}
          listeners.forEach((fn) => fn())
        }}
        className="text-amber underline underline-offset-2"
      >
        Usar {normal ? 'WhatsApp Business' : 'WhatsApp normal'}
      </button>
    </p>
  )
}
