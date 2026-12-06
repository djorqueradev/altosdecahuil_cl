import type { MetadataRoute } from 'next'

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Altos de Cahuil',
    short_name: 'Altos de Cahuil',
    description: 'Cabañas en Cáhuil, Pichilemu',
    start_url: '/',
    display: 'standalone',
    background_color: '#12100E',
    theme_color: '#12100E',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
  }
}
