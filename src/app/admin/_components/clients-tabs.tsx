import Link from 'next/link'

/** Sub-pestañas de Clientes: la lista y los correos enviados. */
export function ClientsTabs({ active }: { active: 'clientes' | 'correos' }) {
  const tab = (id: 'clientes' | 'correos', href: string, label: string) => (
    <Link
      href={href}
      aria-current={active === id ? 'page' : undefined}
      className={`flex min-h-10 items-center border-b-2 px-1 text-[15px] font-semibold ${active === id ? 'border-amber text-cream' : 'border-transparent text-muted hover:text-cream'}`}
    >
      {label}
    </Link>
  )
  return (
    <nav aria-label="Secciones de clientes" className="mb-6 flex gap-6 border-b border-cream/[0.08]">
      {tab('clientes', '/admin/clientes', 'Clientes')}
      {tab('correos', '/admin/clientes/correos', 'Correos enviados')}
    </nav>
  )
}
