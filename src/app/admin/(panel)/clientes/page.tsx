import type { Metadata } from 'next'
import { todayInChile } from '@/lib/dates'
import { formatCLP } from '@/lib/money'
import { ClientsTable } from '../../_components/clients-table'
import { ClientsTabs } from '../../_components/clients-tabs'
import { PageHeader, Stat } from '../../_components/ui'
import { loadClients } from '../../_lib/clients'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Clientes' }

export default async function ClientsPage() {
  const today = todayInChile()
  const clients = await loadClients(today)
  const real = clients.filter((c) => c.stays > 0)
  const returning = real.filter((c) => c.stays >= 2).length
  const spent = real.reduce((n, c) => n + c.spent, 0)

  return (
    <>
      <PageHeader title="Clientes" subtitle="Quiénes se han quedado con ustedes. Toca un cliente para ver su historial, contacto y detalles." />
      <ClientsTabs active="clientes" />
      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Clientes" value={real.length} hint="con al menos una estadía" />
        <Stat label="Volvieron" value={returning} hint={real.length ? `${Math.round((returning / real.length) * 100)}% de los clientes` : undefined} tone="amber" />
        <Stat label="Próximas llegadas" value={clients.filter((c) => c.nextStay || c.current).length} />
        <Stat label="Total cobrado" value={formatCLP(spent)} hint="reservas de la web y manuales" />
      </div>
      <ClientsTable
        clients={[...clients]
          .sort((a, b) => (b.nextStay?.check_in ?? b.lastStay ?? b.since).localeCompare(a.nextStay?.check_in ?? a.lastStay ?? a.since))
          .map((c) => ({
            id: c.id,
            name: c.name,
            email: c.email,
            phone: c.phone,
            stays: c.stays,
            nights: c.nights,
            spent: c.spent,
            cancelled: c.cancelled,
            attempts: c.attempts,
            lastStay: c.lastStay,
            nextStay: c.nextStay?.check_in ?? null,
            current: !!c.current,
            pets: c.pets,
          }))}
      />
      <p className="mt-4 text-xs text-muted">Los huéspedes de Airbnb y Booking no aparecen aquí: sus datos quedan en cada plataforma.</p>
    </>
  )
}
