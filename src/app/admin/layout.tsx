import type { Metadata, Viewport } from 'next'

/** El panel se puede instalar como app en el celular ("Agregar a inicio") y recibir avisos. */
export const metadata: Metadata = {
  manifest: '/admin.webmanifest',
  appleWebApp: { capable: true, title: 'Panel Altos', statusBarStyle: 'black-translucent' },
}

// viewportFit 'cover': en la app instalada (iPhone) el contenido llega hasta arriba; el encabezado se corre
// lo justo para no quedar bajo la hora y la batería (env(safe-area-inset-top)).
export const viewport: Viewport = { themeColor: '#0B0A09', viewportFit: 'cover' }

export default function AdminRootLayout({ children }: { children: React.ReactNode }) {
  return children
}
