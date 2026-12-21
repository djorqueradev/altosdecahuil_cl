'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { GuestPicker } from '@/components/guest-picker'
import { MercadoPagoLogo } from '@/components/mercadopago-logo'
import { PAY_METHOD_EVENT, PayMethodPicker, formatUSD, paypalUsd, type PayMethod, type PayPalOffer } from '@/components/pay-method-picker'
import { MIN_AGE, partyGuests, type Party } from '@/lib/guests'
import { formatCLP } from '@/lib/money'

type Props = { cabinSlug: string; checkIn: string; checkOut: string; initialParty: Party; maxPeople: number; maxPets: number; total: number; paypal?: PayPalOffer | null }

const input =
  'fx-field min-h-[50px] rounded-[10px] border border-cream/20 bg-surface px-3.5 text-base text-cream placeholder:text-muted/70'
const label = 'flex flex-col gap-2 text-sm font-semibold'
const legend = 'mb-5 p-0 text-[13px] font-bold uppercase tracking-[3px] text-amber'
const PENDING_KEY = 'ac_pending_booking'

export function CheckoutForm({ cabinSlug, checkIn, checkOut, initialParty, maxPeople, maxPets, total, paypal }: Props) {
  const [party, setParty] = useState<Party>(initialParty)
  const [method, setMethod] = useState<PayMethod>('mercadopago')
  const viaPayPal = method === 'paypal' && !!paypal
  // El resumen de la derecha muestra el total en dólares si elige PayPal
  useEffect(() => {
    window.dispatchEvent(new CustomEvent(PAY_METHOD_EVENT, { detail: viaPayPal ? 'paypal' : 'mercadopago' }))
  }, [viaPayPal])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const router = useRouter()
  // Aviso al salir: a dónde quería ir ('__back' = botón atrás del navegador).
  const [leaveTo, setLeaveTo] = useState<string | null>(null)
  const [leaving, setLeaving] = useState(false)
  const guard = useRef(true) // se apaga mientras lo mandamos a pagar
  const dirty = useRef(false) // escribió algo en el formulario

  // Si vuelve desde Mercado Pago con "atrás", el navegador muestra esta página tal como quedó
  // ("Conectando…"). La dejamos lista para reintentar y soltamos las fechas del intento sin pagar.
  useEffect(() => {
    const check = async () => {
      setLoading(false)
      guard.current = true
      let pending: string | null = null
      try { pending = sessionStorage.getItem(PENDING_KEY) } catch {}
      if (!pending) return
      try { sessionStorage.removeItem(PENDING_KEY) } catch {}
      const r = await fetch(`/api/bookings/${pending}/release`, { method: 'POST' }).then((x) => x.json()).catch(() => null)
      if (r?.confirmed || r?.pending) {
        router.replace(`/reserva/${pending}`)
        return
      }
      setNotice('No se completó el pago. Puedes intentarlo de nuevo cuando quieras: tus datos siguen aquí.')
    }
    const onShow = (e: PageTransitionEvent) => { if (e.persisted) check() }
    check()
    window.addEventListener('pageshow', onShow)
    return () => window.removeEventListener('pageshow', onShow)
  }, [router])

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError(null)
    const fd = new FormData(e.currentTarget)
    if (!fd.get('accept')) {
      setError('Debes aceptar las condiciones de reserva.')
      return
    }
    if (!fd.get('age')) {
      setError(`Quien hace el check-in debe tener ${MIN_AGE} años o más.`)
      return
    }
    setLoading(true)
    try {
      const res = await fetch('/api/bookings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cabin: cabinSlug,
          checkIn,
          checkOut,
          guests: partyGuests(party),
          adults: party.adults,
          children: party.children,
          pets: party.pets,
          firstName: fd.get('firstName'),
          lastName: fd.get('lastName'),
          email: fd.get('email'),
          phone: fd.get('phone'),
          document: fd.get('document'),
          arrivalWindow: fd.get('arrivalWindow'),
          notes: fd.get('notes'),
          method: viaPayPal ? 'paypal' : 'mercadopago',
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'No pudimos crear la reserva.')
      try { sessionStorage.setItem(PENDING_KEY, data.bookingId) } catch {}
      guard.current = false // va a Mercado Pago / PayPal: sin aviso
      window.location.href = data.checkoutUrl
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ocurrió un error. Inténtalo de nuevo.')
      setLoading(false)
      guard.current = true
    }
  }

  // ---- Aviso antes de salir de la reserva ----
  useEffect(() => {
    // Botón "atrás" (o deslizar atrás en el celular): dejamos una entrada extra en el historial para
    // poder preguntar antes de irse.
    if (!history.state?.__acGuard) history.pushState({ ...history.state, __acGuard: true }, '', location.href)
    const onPop = (e: PopStateEvent) => {
      if (!guard.current || e.state?.__acGuard || location.pathname !== '/reservar') return
      history.pushState({ ...history.state, __acGuard: true }, '', location.href)
      setLeaveTo('__back')
    }
    // Links de la página (logo, "Volver a las fechas"…)
    const onClick = (e: MouseEvent) => {
      if (!guard.current || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
      if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download')) return
      const url = new URL(a.href, location.href)
      if (url.origin !== location.origin || url.pathname === '/reservar') return
      e.preventDefault()
      e.stopPropagation()
      setLeaveTo(url.pathname + url.search + url.hash)
    }
    // Recargar o cerrar la pestaña con datos escritos: el aviso propio del navegador.
    const onUnload = (e: BeforeUnloadEvent) => {
      if (!guard.current || !dirty.current) return
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('popstate', onPop)
    document.addEventListener('click', onClick, true)
    window.addEventListener('beforeunload', onUnload)
    return () => {
      window.removeEventListener('popstate', onPop)
      document.removeEventListener('click', onClick, true)
      window.removeEventListener('beforeunload', onUnload)
    }
  }, [])

  async function confirmLeave() {
    if (!leaveTo) return
    setLeaving(true)
    // Si quedaron fechas apartadas de un intento de pago, las soltamos.
    let pending: string | null = null
    try { pending = sessionStorage.getItem(PENDING_KEY) } catch {}
    if (pending) {
      try { sessionStorage.removeItem(PENDING_KEY) } catch {}
      const r = await fetch(`/api/bookings/${pending}/release`, { method: 'POST', keepalive: true }).then((x) => x.json()).catch(() => null)
      if (r?.confirmed || r?.pending) {
        guard.current = false
        router.replace(`/reserva/${pending}`)
        return
      }
    }
    guard.current = false
    if (leaveTo === '__back') history.go(-2)
    else router.push(leaveTo)
  }

  return (
    <form onSubmit={onSubmit} onChange={() => (dirty.current = true)} aria-label="Datos del huésped y pago" className="flex flex-col gap-10">
      {notice && (
        <p role="status" className="rounded-xl border border-amber/40 bg-amber/10 px-4 py-3 text-[15px] text-amber-light">{notice}</p>
      )}
      <fieldset className="flex flex-col gap-2 border-0 p-0">
        <legend className={legend}>¿Quiénes vienen?</legend>
        <GuestPicker variant="inline" value={party} onChange={setParty} maxPeople={maxPeople} maxPets={maxPets} className="max-w-[480px] rounded-[14px] border border-cream/15 bg-surface px-4 py-1.5" />
      </fieldset>

      <fieldset className="flex flex-col gap-4 border-0 p-0">
        <legend className={legend}>Datos del huésped principal</legend>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,240px),1fr))] gap-4">
          <label className={label}>Nombre<input name="firstName" required autoComplete="given-name" className={input} /></label>
          <label className={label}>Apellido<input name="lastName" required autoComplete="family-name" className={input} /></label>
          <label className={label}>Correo electrónico<input name="email" type="email" required autoComplete="email" className={input} /></label>
          <label className={label}>Teléfono / WhatsApp<input name="phone" type="tel" required autoComplete="tel" defaultValue="+56 9 " className={input} /></label>
          <label className={label}>RUT o pasaporte<input name="document" autoComplete="off" className={input} /></label>
          <label className={label}>
            Hora estimada de llegada
            <select name="arrivalWindow" className={input} defaultValue="Entre 15:00 y 18:00">
              <option>Antes de las 15:00</option>
              <option>Entre 15:00 y 18:00</option>
              <option>Entre 18:00 y 21:00</option>
              <option>Después de las 21:00</option>
            </select>
          </label>
        </div>
        <label className={label}>
          Comentarios (opcional)
          <textarea name="notes" rows={3} maxLength={1000} placeholder="Celebración, viajan con niños, necesitas leña…" className={`${input} resize-y py-3.5`} />
        </label>
      </fieldset>

      <fieldset className="flex flex-col gap-4 border-0 p-0">
        <legend className={legend}>Pago</legend>
        {paypal ? (
          <PayMethodPicker value={method} onChange={setMethod} amount={total} paypal={paypal} />
        ) : (
          <div className="flex flex-col gap-1 rounded-[14px] border border-amber bg-surface p-5 sm:flex-row sm:items-center sm:gap-4">
            <MercadoPagoLogo width={168} className="-my-3 -ml-5" />
            <div>
              <p className="sr-only">Mercado Pago</p>
              <p className="text-[15px] leading-relaxed text-sub">
                Paga con tarjeta de crédito, débito o saldo en Mercado Pago. Al pagar, tu reserva queda confirmada al instante.
              </p>
            </div>
          </div>
        )}
        <label className="flex items-start gap-3 text-sm leading-normal text-sub">
          <input type="checkbox" name="accept" className="mt-0.5 h-5 w-5 shrink-0 accent-amber" />
          <span>
            Acepto las{' '}
            <Link href="/condiciones" target="_blank" className="text-amber underline underline-offset-4">
              condiciones de reserva y la política de cancelación
            </Link>
            .
          </span>
        </label>
        <label className="flex items-start gap-3 text-sm leading-normal text-sub">
          <input type="checkbox" name="age" className="mt-0.5 h-5 w-5 shrink-0 accent-amber" />
          <span>Quien hace el check-in tiene <strong className="text-cream">{MIN_AGE} años o más</strong> y presentará su carnet o pasaporte.</span>
        </label>

        {error && (
          <p role="alert" className="fx-up rounded-xl border border-amber/40 bg-amber/10 px-4 py-3 text-sm text-amber-light">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={loading}
          className="fx-btn flex min-h-[60px] items-center justify-center gap-3 rounded-xl bg-amber text-[17px] font-bold text-amber-ink"
        >
          {loading && <span aria-hidden="true" className="fx-spin h-5 w-5 rounded-full border-2 border-amber-ink/30 border-t-amber-ink" />}
          {viaPayPal
            ? loading
              ? 'Conectando con PayPal…'
              : `Pagar ${formatUSD(paypalUsd(total, paypal!))} con PayPal`
            : loading
              ? 'Conectando con Mercado Pago…'
              : `Pagar ${formatCLP(total)} con Mercado Pago`}
        </button>
        <p className="text-center text-[13px] text-muted">Serás redirigido a {viaPayPal ? 'PayPal' : 'Mercado Pago'} para completar el pago de forma segura.</p>
      </fieldset>

      {leaveTo && (
        <div
          role="presentation"
          onClick={() => !leaving && setLeaveTo(null)}
          onKeyDown={(e) => e.key === 'Escape' && !leaving && setLeaveTo(null)}
          className="fixed inset-0 z-[100] flex items-end justify-center bg-black/65 p-4 backdrop-blur-sm sm:items-center"
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="leave-title"
            aria-describedby="leave-desc"
            onClick={(e) => e.stopPropagation()}
            className="fx-up w-full max-w-[440px] rounded-[20px] border border-cream/12 bg-surface p-6 shadow-2xl"
          >
            <h2 id="leave-title" className="font-display text-[28px] font-medium leading-tight">¿Quieres salir de tu reserva?</h2>
            <p id="leave-desc" className="mt-3 text-[15px] leading-relaxed text-sub">
              Todavía no está pagada. Si sales, se pierden los datos que escribiste y las fechas quedan libres para otros huéspedes.
            </p>
            <div className="mt-6 flex flex-col gap-2.5">
              <button
                type="button"
                autoFocus
                disabled={leaving}
                onClick={() => setLeaveTo(null)}
                className="fx-btn flex min-h-[52px] items-center justify-center rounded-full bg-amber text-[16px] font-bold text-amber-ink"
              >
                Seguir con mi reserva
              </button>
              <button
                type="button"
                disabled={leaving}
                onClick={confirmLeave}
                className="flex min-h-[48px] items-center justify-center rounded-full border border-cream/20 text-[15px] font-semibold text-cream transition-colors hover:border-cream/40 disabled:opacity-60"
              >
                {leaving ? 'Saliendo…' : 'Sí, salir'}
              </button>
            </div>
          </div>
        </div>
      )}
    </form>
  )
}
