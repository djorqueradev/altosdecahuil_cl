'use client'

import { useEffect, useRef, useState } from 'react'

/** Video de fondo sobre la foto de portada. Si no se puede reproducir (ahorro de datos o de batería, movimiento reducido), queda la foto. */
export function HeroVideo({ src, mobileSrc, className = '' }: { src: string; mobileSrc: string; className?: string }) {
  const ref = useRef<HTMLVideoElement>(null)
  const [playing, setPlaying] = useState(false)

  useEffect(() => {
    const v = ref.current
    if (!v) return
    const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData
    if (saveData || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    // React no escribe `muted` en el HTML y sin él los navegadores bloquean la reproducción automática.
    v.muted = true
    // El recorte vertical calza con la foto hasta los 640 px (`sm`); más ancho, se vería ampliado.
    v.src = window.matchMedia('(max-width: 639px)').matches ? mobileSrc : src
    const io = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) v.play().catch(() => {})
      else v.pause()
    })
    io.observe(v)
    return () => io.disconnect()
  }, [src, mobileSrc])

  return (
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
      className={`pointer-events-none absolute inset-0 h-full w-full transition-opacity duration-700 ${playing ? 'opacity-100' : 'opacity-0'} ${className}`}
    />
  )
}
