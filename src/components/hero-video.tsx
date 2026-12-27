'use client'

import { useEffect, useRef, useState } from 'react'

const GESTURES = ['pointerdown', 'keydown', 'touchend'] as const

/** Video de fondo sobre la foto de portada. Con ahorro de datos o movimiento reducido queda la foto. */
export function HeroVideo({ src, mobileSrc, className = '' }: { src: string; mobileSrc: string; className?: string }) {
  const ref = useRef<HTMLVideoElement>(null)
  const [playing, setPlaying] = useState(false)
  const [blocked, setBlocked] = useState<string | null>(null)
  const [imgReady, setImgReady] = useState(false)

  useEffect(() => {
    const v = ref.current
    if (!v) return
    const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData
    if (saveData || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    // React no escribe `muted` en el HTML y sin él los navegadores bloquean la reproducción automática.
    v.muted = true
    // El recorte vertical calza con la foto hasta los 640 px (`sm`); más ancho, se vería ampliado.
    const file = window.matchMedia('(max-width: 639px)').matches ? mobileSrc : src
    v.src = file

    let visible = false
    const play = () => {
      if (!visible) return
      v.play().then(
        () => setBlocked(null),
        (e: DOMException) => {
          if (e.name === 'NotAllowedError') setBlocked(file)
        },
      )
    }
    const io = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting
      if (visible) play()
      else v.pause()
    })
    io.observe(v)
    // Con la reproducción automática bloqueada, el primer toque o tecla sí la permite.
    const onGesture = () => {
      if (v.paused) play()
    }
    GESTURES.forEach((g) => window.addEventListener(g, onGesture, { passive: true }))
    return () => {
      io.disconnect()
      GESTURES.forEach((g) => window.removeEventListener(g, onGesture))
    }
  }, [src, mobileSrc])

  const layer = `pointer-events-none absolute inset-0 h-full w-full transition-opacity duration-700 ${className}`
  return (
    <>
      {/* Safari (bajo consumo) bloquea <video>, pero muestra un mp4 como imagen animada. Los demás navegadores fallan y queda la foto. */}
      {blocked && !playing && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={blocked} alt="" onLoad={() => setImgReady(true)} className={`${layer} ${imgReady ? 'opacity-100' : 'opacity-0'}`} />
      )}
      <video
        ref={ref}
        muted
        loop
        playsInline
        preload="none"
        disablePictureInPicture
        aria-hidden="true"
        tabIndex={-1}
        onPlaying={() => setPlaying(true)}
        className={`${layer} ${playing ? 'opacity-100' : 'opacity-0'}`}
      />
    </>
  )
}
