'use client'

import Link from 'next/link'
import { useActionState, useState } from 'react'
import { GuestPicker } from '@/components/guest-picker'
import { MercadoPagoLogo } from '@/components/mercadopago-logo'
import type { PayPalOffer } from '@/components/pay-method-picker'
import { MIN_AGE, type Party } from '@/lib/guests'
import type { GuestFormState } from './actions'
import { PayChoices } from './pay-choices'

type Choice = { kind: string; amount: number; title: string; hint: string }
type Defaults = { firstName: string; lastName: string; email: string; phone: string; document: string; arrivalWindow: string; notes: string }

const input = 'fx-field min-h-[50px] w-full rounded-[10px] border border-cream/20 bg-ink px-3.5 text-base text-cream placeholder:text-muted/70'
const label = 'flex flex-col gap-2 text-sm font-semibold'
const legend = 'mb-4 p-0 text-[12px] font-bold uppercase tracking-[3px] text-amber'
const card = 'flex flex-col rounded-[18px] border border-cream/12 bg-surface/90 p-5 backdrop-blur-md md:p-6'

/** Reserva creada con link: datos del huésped + condiciones + cuánto pagar, en un solo formulario. */
export function GuestDataForm({
  action,
  defaults,
  initialParty,
  maxPeople,
  maxPets,
  choices,
  deadline,
  paypal,
  only,
}: {
  action: (prev: GuestFormState, fd: FormData) => Promise<GuestFormState>
  defaults: Defaults
  initialParty: Party
  maxPeople: number
  maxPets: number
  choices: Choice[]
  deadline: string | null
  paypal?: PayPalOffer | null
  /** Medio fijado en el panel. */
  only?: 'paypal' | 'transferencia'
}) {
  const [state, formAction] = useActionState(action, {})
  const [party, setParty] = useState<Party>(initialParty)
  const arrivals = ['Antes de las 15:00', 'Entre 15:00 y 18:00', 'Entre 18:00 y 21:00', 'Después de las 21:00']

  return (
    <form action={formAction} className="flex flex-col gap-5" aria-label="Tus datos y pago">
      <input type="hidden" name="adults" value={party.adults} />
      <input type="hidden" name="children" value={party.children} />
      <input type="hidden" name="pets" value={party.pets} />

      <fieldset className={`${card} border-0`}>
        <legend className={`${legend} float-left w-full`}>¿Quiénes vienen?</legend>
        <GuestPicker variant="inline" value={party} onChange={setParty} maxPeople={maxPeople} maxPets={maxPets} className="clear-both rounded-[14px] border border-cream/15 bg-ink px-4 py-1.5" />
      </fieldset>

      <fieldset className={`${card} border-0`}>
        <legend className={`${legend} float-left w-full`}>Tus datos</legend>
        <div className="clear-both grid grid-cols-[repeat(auto-fit,minmax(min(100%,220px),1fr))] gap-4">
          <label className={label}>Nombre<input name="firstName" required autoComplete="given-name" defaultValue={defaults.firstName} className={input} /></label>
          <label className={label}>Apellido<input name="lastName" required autoComplete="family-name" defaultValue={defaults.lastName} className={input} /></label>
          <label className={label}>Correo electrónico<input name="email" type="email" required autoComplete="email" defaultValue={defaults.email} className={input} /></label>
          <label className={label}>Teléfono / WhatsApp<input name="phone" type="tel" required autoComplete="tel" defaultValue={defaults.phone || '+56 9 '} className={input} /></label>
          <label className={label}>RUT o pasaporte<input name="document" autoComplete="off" defaultValue={defaults.document} className={input} /></label>
          <label className={label}>
            Hora estimada de llegada
            <select name="arrivalWindow" defaultValue={arrivals.includes(defaults.arrivalWindow) ? defaults.arrivalWindow : 'Entre 15:00 y 18:00'} className={input}>
              {arrivals.map((a) => <option key={a}>{a}</option>)}
            </select>
          </label>
        </div>
        <label className={`${label} mt-4`}>
          Comentarios (opcional)
          <textarea name="notes" rows={3} defaultValue={defaults.notes} placeholder="¿Algo que debamos saber?" className={`${input} py-3`} />
        </label>
        <p className="mt-3 text-[13px] text-muted">Te mandamos la confirmación a tu correo y te escribimos por WhatsApp antes de llegar.</p>
      </fieldset>

      <div className={`${card} gap-4`}>
        <PayChoices total={0} choices={choices} paypal={paypal} only={only} beforeSubmit={
          <div className="flex flex-col gap-3 text-[15px] text-sub">
            <label className="flex items-start gap-3">
              <input type="checkbox" name="accept" required className="mt-0.5 h-5 w-5 shrink-0 accent-amber" />
              <span>Acepto las <Link href="/condiciones" target="_blank" className="text-amber underline underline-offset-2">condiciones de reserva y la política de cancelación</Link>.</span>
            </label>
            <label className="flex items-start gap-3">
              <input type="checkbox" name="age" required className="mt-0.5 h-5 w-5 shrink-0 accent-amber" />
              <span>Quien hace el check-in tiene <strong className="text-cream">{MIN_AGE} años o más</strong> y presentará su carnet o pasaporte.</span>
            </label>
          </div>
        } />
        {state.error && <p role="alert" className="rounded-xl border border-[#e07a6a]/50 bg-[#e07a6a]/10 px-4 py-3 text-sm text-[#f3b9ae]">{state.error}</p>}
        {deadline && <p className="text-[14px] text-amber-light">Guardamos tus fechas hasta el {deadline}.</p>}
        <div className="flex flex-wrap items-center justify-between gap-x-2 text-[13px] text-muted">
          <span>{only === 'transferencia' ? 'En el siguiente paso están los datos de la cuenta, y ahí mismo subes el comprobante.' : only === 'paypal' ? 'Pagas en el sitio seguro de PayPal, en dólares. El recargo no es reembolsable.' : paypal ? 'Pagas en el sitio seguro de Mercado Pago o PayPal.' : 'Pagas en el sitio seguro de Mercado Pago: crédito, débito o saldo.'}</span>
          {!paypal && !only && <MercadoPagoLogo />}
        </div>
      </div>
    </form>
  )
}
