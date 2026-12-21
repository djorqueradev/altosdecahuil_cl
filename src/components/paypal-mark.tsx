'use client'

import { useEffect, useRef, useState } from 'react'

/**
 * Marca oficial de PayPal, tal como pide PayPal para mostrarlo junto a otros medios de pago:
 * el componente `Marks` del JavaScript SDK (fundingSource PAYPAL), que dibuja siempre el logo vigente
 * sin modificarlo. https://developer.paypal.com/docs/checkout/standard/customize/display-payment-methods
 *
 * El SDK se carga una sola vez y solo cuando hace falta (con `lazy`, recién cuando la marca entra en pantalla).
 */

type PayPalSdk = {
  FUNDING: { PAYPAL: string }
  Marks: (o: { fundingSource: string }) => { isEligible: () => boolean; render: (el: HTMLElement) => Promise<unknown> }
}

let sdk: Promise<PayPalSdk> | null = null

function loadSdk(clientId: string): Promise<PayPalSdk> {
  const w = window as unknown as { paypal?: PayPalSdk }
  if (w.paypal?.Marks) return Promise.resolve(w.paypal)
  if (!sdk) {
    sdk = new Promise((resolve, reject) => {
      const s = document.createElement('script')
      s.src = `https://www.paypal.com/sdk/js?client-id=${encodeURIComponent(clientId)}&components=marks&currency=USD&intent=capture`
      s.async = true
      s.onload = () => (w.paypal?.Marks ? resolve(w.paypal) : reject(new Error('PayPal SDK sin Marks')))
      s.onerror = () => {
        sdk = null
        reject(new Error('No cargó el SDK de PayPal'))
      }
      document.head.appendChild(s)
    })
  }
  return sdk
}

export function PayPalMark({ clientId, lazy = false, className = '' }: { clientId: string; lazy?: boolean; className?: string }) {
  const wrap = useRef<HTMLSpanElement>(null) // lo visible: se usa para saber cuándo entra en pantalla
  const box = useRef<HTMLSpanElement>(null) // donde PayPal dibuja su marca (oculto hasta que está lista)
  const [state, setState] = useState<'loading' | 'ok' | 'fallback'>('loading')

  useEffect(() => {
    const el = wrap.current
    if (!el || !clientId) return
    let alive = true
    const draw = () =>
      loadSdk(clientId)
        .then(async (paypal) => {
          if (!alive || !box.current) return
          const mark = paypal.Marks({ fundingSource: paypal.FUNDING.PAYPAL })
          if (!mark.isEligible()) throw new Error('no elegible')
          box.current.innerHTML = ''
          await mark.render(box.current)
          if (alive) setState('ok')
        })
        .catch(() => alive && setState('fallback'))

    if (!lazy || typeof IntersectionObserver === 'undefined') {
      draw()
      return () => {
        alive = false
      }
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          io.disconnect()
          draw()
        }
      },
      { rootMargin: '200px' },
    )
    io.observe(el)
    return () => {
      alive = false
      io.disconnect()
    }
  }, [clientId, lazy])

  return (
    <span ref={wrap} className={`inline-flex min-h-8 min-w-[78px] items-center ${className}`}>
      <span className="sr-only">PayPal</span>
      <span ref={box} aria-hidden="true" className={state === 'ok' ? 'inline-flex' : 'hidden'} />
      {state !== 'ok' && (
        // Mientras carga (o si el SDK no está disponible): el nombre, sin imitar el logo.
        <span aria-hidden="true" className="text-[15px] font-bold tracking-tight text-cream/90">
          PayPal
        </span>
      )}
    </span>
  )
}
