import type { Metadata, Viewport } from 'next'

/** El panel se puede instalar como app en el celular ("Agregar a inicio") y recibir avisos. */
export const metadata: Metadata = {
  manifest: '/admin.webmanifest',
  appleWebApp: { capable: true, title: 'Panel Altos', statusBarStyle: 'black-translucent' },
}

export const viewport: Viewport = { themeColor: '#0B0A09' }

export default function AdminRootLayout({ children }: { children: React.ReactNode }) {
  return children
}
