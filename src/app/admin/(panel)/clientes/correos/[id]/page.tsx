import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { todayInChile } from '@/lib/dates'
import { Badge, Card } from '../../../../_components/ui'
import { loadClients } from '../../../../_lib/clients'
import { EVENT, getSentEmail } from '../../../../_lib/sent-emails'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Correo enviado' }

export default async function SentEmailPage(props: PageProps<'/admin/clientes/correos/[id]'>) {
  const { id } = await props.params
  const m = await getSentEmail(id).catch(() => null)
  if (!m) notFound()
  const clients = await loadClients(todayInChile())
  const c = clients.find((x) => x.email && m.to.some((t) => t.toLowerCase() === x.email.toLowerCase()))
  const st = EVENT[m.last_event ?? ''] ?? { label: m.last_event ?? 'Enviado', tone: 'gray' as const }
  const when = new Date(m.created_at).toLocaleString('es-CL', { timeZone: 'America/Santiago', dateStyle: 'full', timeStyle: 'short' })

  return (
    <>
      <Link href="/admin/clientes/correos" className="fx-link mb-4 inline-block text-sm text-amber">← Correos enviados</Link>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-[24px] font-semibold leading-tight md:text-[28px]">{m.subject}</h1>
          <p className="mt-1.5 text-sm text-muted">
            Para {m.to.join(', ')} · {when}
          </p>
          {c && (
            <Link href={`/admin/clientes/${c.id}`} className="fx-link mt-1 inline-block text-sm font-semibold text-amber">Ver ficha de {c.name} →</Link>
          )}
        </div>
        <Badge tone={st.tone}>{st.label}</Badge>
      </div>
      <Card pad={false} className="overflow-hidden">
        {m.html ? (
          <iframe title={`Correo: ${m.subject}`} srcDoc={m.html} sandbox="" className="h-[80vh] w-full bg-white" />
        ) : (
          <pre className="whitespace-pre-wrap p-5 text-sm text-sub">{m.text ?? 'Sin contenido.'}</pre>
        )}
      </Card>
    </>
  )
}
