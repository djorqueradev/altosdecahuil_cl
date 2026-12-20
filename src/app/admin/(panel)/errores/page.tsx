import type { Metadata } from 'next'
import Link from 'next/link'
import { ERROR_TITLE, type ErrorCategory } from '@/lib/errors'
import { ErrorList } from '../../_components/error-list'
import { PageHeader } from '../../_components/ui'
import { loadErrors } from '../../_lib/queries'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Errores' }

export default async function ErrorsPage(props: PageProps<'/admin/errores'>) {
  const sp = await props.searchParams
  const all = sp.ver === 'todos'
  const cat = typeof sp.tipo === 'string' && sp.tipo in ERROR_TITLE ? (sp.tipo as ErrorCategory) : null
  const { rows, missing } = await loadErrors(all)
  const shown = cat ? rows.filter((r) => r.category === cat) : rows
  const counts = rows.reduce<Record<string, number>>((m, r) => ((m[r.category] = (m[r.category] ?? 0) + 1), m), {})
  const qs = (o: { ver?: boolean; tipo?: string | null }) => {
    const p = new URLSearchParams()
    if (o.ver ?? all) p.set('ver', 'todos')
    const t = o.tipo === undefined ? cat : o.tipo
    if (t) p.set('tipo', t)
    const s = p.toString()
    return `/admin/errores${s ? `?${s}` : ''}`
  }
  const chip = (on: boolean) => `flex min-h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-[12px] font-semibold ${on ? 'border-amber bg-amber/10 text-amber-light' : 'border-cream/15 text-sub hover:text-cream'}`

  return (
    <>
      <PageHeader title="Errores" subtitle="Lo que falló en el sitio, clasificado. Toca uno para ver el detalle técnico completo." />

      {missing ? (
        <div className="rounded-2xl border border-amber/30 bg-amber/10 p-5 text-sm text-amber-light">
          Falta crear la tabla de errores en Supabase. Corre el SQL de «Errores» que te mandé y vuelve a cargar esta página.
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex gap-1 rounded-xl bg-surface p-1 text-[13px] font-semibold">
              <Link href={qs({ ver: false })} className={`rounded-[9px] px-3.5 py-2 ${!all ? 'bg-amber text-amber-ink' : 'text-sub hover:text-cream'}`}>Sin revisar</Link>
              <Link href={qs({ ver: true })} className={`rounded-[9px] px-3.5 py-2 ${all ? 'bg-amber text-amber-ink' : 'text-sub hover:text-cream'}`}>Todos</Link>
            </div>
          </div>
          {Object.keys(counts).length > 1 && (
            <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] md:mx-0 md:flex-wrap md:px-0">
              <Link href={qs({ tipo: null })} className={chip(!cat)}>Todos los tipos · {rows.length}</Link>
              {(Object.keys(ERROR_TITLE) as ErrorCategory[])
                .filter((c) => counts[c])
                .map((c) => (
                  <Link key={c} href={qs({ tipo: c })} className={chip(cat === c)}>
                    {ERROR_TITLE[c]} · {counts[c]}
                  </Link>
                ))}
            </div>
          )}
          <ErrorList rows={shown} showResolveAll={!all && shown.length > 1} />
        </div>
      )}
    </>
  )
}
