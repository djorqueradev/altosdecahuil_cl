'use client'

import { useEffect, useRef } from 'react'

// Challas (confeti) para celebrar un pago confirmado. Sin dependencias: un canvas a pantalla completa
// que se borra solo. Se lanza una vez por reserva en cada navegador y respeta "reducir movimiento".

const COLORS = ['#E9A96B', '#F5C894', '#F3ECE2', '#E2D6C6', '#7FB7BE', '#C9705A']

type Piece = {
  x: number
  y: number
  vx: number
  vy: number
  w: number
  h: number
  rot: number
  vr: number
  color: string
  shape: 0 | 1 // 0 tira, 1 círculo
  tilt: number
  vt: number
}

export function Confetti({ storageKey }: { storageKey: string }) {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    try {
      if (localStorage.getItem(storageKey)) return
    } catch {
      // sin storage: igual celebramos
    }
    // Se marca como vista recién cuando ya partió (si el efecto se desmonta antes, no cuenta).
    const seen = window.setTimeout(() => {
      try { localStorage.setItem(storageKey, '1') } catch {}
    }, 600)

    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    let W = 0
    let H = 0
    const resize = () => {
      W = window.innerWidth
      H = window.innerHeight
      canvas.width = W * dpr
      canvas.height = H * dpr
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    resize()
    window.addEventListener('resize', resize)

    const pieces: Piece[] = []
    const rand = (a: number, b: number) => a + Math.random() * (b - a)
    const scale = Math.min(1, W / 900) * 0.4 + 0.6 // un poco menos en celular

    // Dos cañones desde las esquinas inferiores, hacia el centro.
    const burst = (fromLeft: boolean, n: number) => {
      for (let i = 0; i < n; i++) {
        const angle = fromLeft ? rand(-75, -40) : rand(-140, -105)
        const speed = rand(17, 28) * (H / 800) ** 0.5
        const rad = (angle * Math.PI) / 180
        pieces.push({
          x: fromLeft ? rand(-10, 30) : W - rand(-10, 30),
          y: H + 10,
          vx: Math.cos(rad) * speed,
          vy: Math.sin(rad) * speed,
          w: rand(7, 12) * scale,
          h: rand(10, 18) * scale,
          rot: rand(0, Math.PI * 2),
          vr: rand(-0.25, 0.25),
          color: COLORS[(Math.random() * COLORS.length) | 0],
          shape: Math.random() < 0.18 ? 1 : 0,
          tilt: rand(0, Math.PI * 2),
          vt: rand(0.08, 0.2),
        })
      }
    }
    // Lluvia suave desde arriba.
    const rain = (n: number) => {
      for (let i = 0; i < n; i++) {
        pieces.push({
          x: rand(0, W),
          y: rand(-H * 0.6, -10),
          vx: rand(-1, 1),
          vy: rand(1, 3),
          w: rand(6, 10) * scale,
          h: rand(9, 15) * scale,
          rot: rand(0, Math.PI * 2),
          vr: rand(-0.2, 0.2),
          color: COLORS[(Math.random() * COLORS.length) | 0],
          shape: Math.random() < 0.15 ? 1 : 0,
          tilt: rand(0, Math.PI * 2),
          vt: rand(0.06, 0.16),
        })
      }
    }

    const n = Math.round(90 * scale)
    burst(true, n)
    burst(false, n)
    const t1 = window.setTimeout(() => { burst(true, n / 2); burst(false, n / 2) }, 450)
    const t2 = window.setTimeout(() => rain(Math.round(70 * scale)), 700)

    const start = performance.now()
    let raf = 0
    const frame = (now: number) => {
      const elapsed = now - start
      ctx.clearRect(0, 0, W, H)
      for (let i = pieces.length - 1; i >= 0; i--) {
        const p = pieces[i]
        p.vx *= 0.985
        p.vy = p.vy * 0.985 + 0.32
        if (p.vy > 4.5) p.vy = 4.5 // caída lenta, como papel
        p.x += p.vx + Math.sin(p.tilt) * 0.8
        p.y += p.vy
        p.rot += p.vr
        p.tilt += p.vt
        if (p.y > H + 40) { pieces.splice(i, 1); continue }

        const fade = elapsed > 5200 ? Math.max(0, 1 - (elapsed - 5200) / 1200) : 1
        ctx.save()
        ctx.globalAlpha = fade
        ctx.translate(p.x, p.y)
        ctx.rotate(p.rot)
        ctx.fillStyle = p.color
        if (p.shape === 1) {
          ctx.beginPath()
          ctx.arc(0, 0, p.w / 2, 0, Math.PI * 2)
          ctx.fill()
        } else {
          // Se "da vuelta" al girar: el ancho oscila.
          ctx.scale(Math.cos(p.tilt), 1)
          ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h)
        }
        ctx.restore()
      }
      if (elapsed < 6400 && (pieces.length > 0 || elapsed < 800)) raf = requestAnimationFrame(frame)
      else ctx.clearRect(0, 0, W, H)
    }
    raf = requestAnimationFrame(frame)

    return () => {
      cancelAnimationFrame(raf)
      clearTimeout(seen)
      clearTimeout(t1)
      clearTimeout(t2)
      window.removeEventListener('resize', resize)
    }
  }, [storageKey])

  return <canvas ref={ref} aria-hidden="true" className="pointer-events-none fixed inset-0 z-50 h-full w-full" />
}
