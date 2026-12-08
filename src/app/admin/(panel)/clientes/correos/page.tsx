import type { Metadata } from 'next'
import { todayInChile } from '@/lib/dates'
import { ownerRecipients } from '@/lib/email'
import { getSettings } from '@/lib/settings'
import { ClientsTabs } from '../../../_components/clients-tabs'
import { SentEmailsTable, type SentRow } from '../../../_components/sent-emails-table'
import { PageHeader } from '../../../_components/ui'
import { loadClients } from '../../../_lib/clients'
import { EVENT, listSentEmails } from '../../../_lib/sent-emails'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Correos enviados' }

export default async function SentEmailsPage() {
  const [settings, clients] = await Promise.all([getSettings(), loadClients(todayInChile())])
  const owners = new Set(ownerRecipients(settings).map((e) => e.toLowerCase()))
  const byEmail = new Map(clients.filter((c) => c.email).map((c) => [c.email.toLowerCase(), c]))

  let rows: SentRow[] = []
  let error: string | null = null
  try {
    rows = (await listSentEmails()).map((m) => {
      const to = (m.to ?? []).join(', ')
      const owner = (m.to ?? []).some((t) => owners.has(t.toLowerCase()))
      const c = (m.to ?? []).map((t) => byEmail.get(t.toLowerCase())).find(Boolean)
      return {
        id: m.id,
        to,
        subject: m.subject,
        at: m.created_at,
        status: EVENT[m.last_event ?? ''] ?? { label: m.last_event ?? 'Enviado', tone: 'gray' as const },
        owner,
        clientId: !owner && c ? c.id : null,
        clientName: !owner && c ? c.name : null,
      }
    })
  } catch (e) {
    error = e instanceof Error ? e.message : String(e)
  }

  return (
    <>
      <PageHeader title="Clientes" subtitle="Cada correo que se envió, a quién y si le llegó. Toca uno para ver exactamente lo que recibió." />
      <ClientsTabs active="correos" />
      {error ? (
        <p role="alert" className="rounded-2xl border border-[#E6837A]/40 bg-[#4A221E]/40 px-5 py-4 text-sm text-[#F4B4AC]">{error}</p>
      ) : (
        <SentEmailsTable rows={rows} />
      )}
      <p className="mt-4 text-xs text-muted">
        &quot;Entregado&quot; significa que llegó a su bandeja; &quot;Abierto&quot;, que lo vio (algunos correos no avisan cuando se abren). Los datos vienen de Resend.
      </p>
    </>
  )
}
