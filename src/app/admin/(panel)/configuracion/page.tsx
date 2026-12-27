import type { Metadata } from 'next'
import Link from 'next/link'
import { getAllCabinsAdmin } from '@/lib/data'
import { getSettings } from '@/lib/settings'
import { saveCabinAction, saveSettingsAction } from '../../actions'
import { Flash } from '../../_components/flash'
import { Card, PageHeader, cls } from '../../_components/ui'
import { PushToggle } from '../../_components/push-toggle'
import { paypalConfigured } from '@/lib/paypal'
import { transferReady } from '@/lib/pay-via'
import { PhoneCalendar } from '../../_components/phone-calendar'
import { NoticeSettings } from '../../_components/notice-settings'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Configuración' }

export default async function SettingsPage(props: PageProps<'/admin/configuracion'>) {
  const sp = await props.searchParams
  const [s, cabins] = await Promise.all([getSettings(), getAllCabinsAdmin()])
  const paypalReady = paypalConfigured()
  const transferOk = transferReady(s)

  return (
    <>
      <PageHeader title="Configuración" subtitle="Lo que ven los huéspedes en la web y en los correos de confirmación." />
      <Flash sp={sp} />

      <Link href="/admin/configuracion/correos" className={`fx-tile ${cls.card} mb-6 flex items-center justify-between gap-4 p-5`}>
        <span>
          <span className="block text-[15px] font-semibold">Correos automáticos</span>
          <span className="mt-1 block text-sm text-muted">Confirmación, recordatorio, agradecimiento y avisos para ustedes. Ver cómo se ven y elegir cuáles enviar.</span>
        </span>
        <span aria-hidden="true" className="text-xl text-amber">→</span>
      </Link>

      <Card title="Notificaciones en este dispositivo" className="mb-6">
        <PushToggle />
      </Card>

      <div id="avisos" className="scroll-mt-24">
        <Card title="Avisos de llegadas y DIRECTV" className="mb-6">
          <NoticeSettings initial={{ noticeDays: s.notice_days ?? 2, noticeHour: s.notice_hour ?? 9, tvDays: s.tv_default_days ?? 5, tvAmount: s.tv_default_amount ?? 5000 }} />
        </Card>
      </div>

      <Card title="Reservas en el calendario del teléfono" className="mb-6">
        <PhoneCalendar />
      </Card>

      <form action={saveSettingsAction} className="mb-6 flex flex-col gap-4">
        <Card title="Estadía y políticas">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="grid grid-cols-2 gap-3">
              <label className={cls.label}>Check-in desde<input name="check_in_from" defaultValue={s.check_in_from} placeholder="14:00" className={cls.input} /></label>
              <label className={cls.label}>Check-in hasta<input name="check_in_until" defaultValue={s.check_in_until} placeholder="20:00" className={cls.input} /></label>
            </div>
            <label className={cls.label}>Check-out hasta<input name="check_out_until" defaultValue={s.check_out_until} placeholder="12:00" className={cls.input} /></label>
            <label className={`${cls.label} md:col-span-2`}>
              Política de cancelación
              <textarea name="cancellation_policy" rows={3} defaultValue={s.cancellation_policy} placeholder="Ej: Cancelación gratis hasta 7 días antes de la llegada. Después no hay reembolso." className={cls.textarea} />
            </label>
            <label className={cls.label}>
              Mascotas
              <input name="pets_policy" defaultValue={s.pets_policy} placeholder="Ej: Se aceptan mascotas pequeñas" className={cls.input} />
            </label>
            <label className={cls.label}>
              Minutos para pagar en la web
              <input name="payment_hold_minutes" type="number" min={10} max={120} defaultValue={s.payment_hold_minutes} className={cls.input} />
              <span className="text-xs font-normal text-muted">Tiempo que se apartan las fechas mientras el huésped paga.</span>
            </label>
            <label className={cls.label}>
              Abono sugerido en el link de pago (%)
              <input name="deposit_percent" type="number" min={10} max={90} defaultValue={s.deposit_percent} className={cls.input} />
              <span className="text-xs font-normal text-muted">El huésped elige entre este abono o pagar el total. El resto se paga al llegar.</span>
            </label>
            <label className={cls.label}>
              Horas para pagar el link
              <input name="payment_link_hours" type="number" min={1} max={168} defaultValue={s.payment_link_hours} className={cls.input} />
              <span className="text-xs font-normal text-muted">Tiempo que se guardan las fechas de una reserva creada con link de pago.</span>
            </label>
            <div className="flex flex-col gap-3 rounded-xl border border-cream/10 p-4 md:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold">PayPal (en dólares)</p>
                <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${paypalReady ? 'bg-[#1F3A2A] text-[#9FD8B0]' : 'bg-surface-2 text-muted'}`}>
                  {paypalReady ? 'Cuenta conectada' : 'Faltan las credenciales en Vercel'}
                </span>
              </div>
              <label className="flex items-start gap-3 text-sm">
                <input type="checkbox" name="paypal_enabled" defaultChecked={s.paypal_enabled} className="mt-0.5 h-5 w-5 shrink-0 accent-amber" />
                <span>Ofrecer PayPal al pagar (web y link de pago), además de Mercado Pago.</span>
              </label>
              <label className={cls.label}>
                Recargo para el huésped (%)
                <input name="paypal_surcharge_percent" type="number" min={0} max={30} defaultValue={s.paypal_surcharge_percent} className={`${cls.input} max-w-[160px]`} />
                <span className="text-xs font-normal text-muted">Cubre la comisión de PayPal (~5,4% + USD 0,30) y la conversión a pesos (~3,5%). Se cobra en dólares al valor del día y no se devuelve si cancela.</span>
              </label>
            </div>
            <div id="transferencias" className="flex scroll-mt-24 flex-col gap-3 rounded-xl border border-cream/10 p-4 md:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold">Transferencias</p>
                <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${transferOk ? 'bg-[#1F3A2A] text-[#9FD8B0]' : 'bg-surface-2 text-muted'}`}>
                  {transferOk ? 'Cuenta lista' : 'Faltan los datos de la cuenta'}
                </span>
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <label className={cls.label}>Banco<input name="transfer_bank" defaultValue={s.transfer_bank} className={cls.input} /></label>
                <label className={cls.label}>Tipo de cuenta<input name="transfer_account_type" defaultValue={s.transfer_account_type} placeholder="Cuenta corriente" className={cls.input} /></label>
                <label className={cls.label}>Número de cuenta<input name="transfer_account_number" defaultValue={s.transfer_account_number} inputMode="numeric" className={cls.input} /></label>
                <label className={cls.label}>Titular<input name="transfer_holder" defaultValue={s.transfer_holder} className={cls.input} /></label>
                <label className={cls.label}>RUT<input name="transfer_rut" defaultValue={s.transfer_rut} className={cls.input} /></label>
                <label className={cls.label}>Correo para el aviso del banco<input name="transfer_email" type="email" defaultValue={s.transfer_email} className={cls.input} /></label>
              </div>
              <span className="text-xs font-normal text-muted">El huésped los ve en su página de pago cuando eliges Transferencia, y ahí mismo adjunta el comprobante.</span>
            </div>
            <label className={`${cls.label} md:col-span-2`}>
              Normas de la casa (opcional)
              <textarea name="house_rules" rows={3} defaultValue={s.house_rules} placeholder="Ej: No se permiten fiestas. Silencio desde las 23:00." className={cls.textarea} />
            </label>
          </div>
        </Card>
        <Card title="Contacto">
          <div className="grid gap-4 md:grid-cols-2">
            <label className={cls.label}>Teléfono<input name="contact_phone" defaultValue={s.contact_phone} className={cls.input} /></label>
            <label className={cls.label}>WhatsApp (solo números con código país)<input name="whatsapp" defaultValue={s.whatsapp} placeholder="56981975916" className={cls.input} /></label>
            <label className={cls.label}>Correo<input name="contact_email" type="email" defaultValue={s.contact_email} className={cls.input} /></label>
            <label className={cls.label}>Instagram (opcional)<input name="instagram" defaultValue={s.instagram} placeholder="@altosdecahuil" className={cls.input} /></label>
          </div>
        </Card>
        <div><button type="submit" className={cls.btn}>Guardar configuración</button></div>
      </form>

      <h2 className="mb-3 text-[15px] font-semibold">Contenido de cada cabaña en la web</h2>
      <p className="mb-4 text-sm text-muted">Precios, limpieza y noches mínimas se cambian en <Link href="/admin/tarifas" className="text-amber underline underline-offset-2">Tarifas</Link>.</p>
      <div className="grid gap-4 lg:grid-cols-2">
        {cabins.map((c) => (
          <Card key={c.id} title={c.name}>
            <form action={saveCabinAction} className="flex flex-col gap-4">
              <input type="hidden" name="id" value={c.id} />
              <input type="hidden" name="redirectTo" value="/admin/configuracion" />
              <input type="hidden" name="active_present" value="1" />
              <label className="flex items-center gap-3 text-sm">
                <input type="checkbox" name="active" defaultChecked={c.active} className="h-5 w-5 accent-amber" /> Visible y reservable en la web
              </label>
              <label className={cls.label}>Nombre<input name="name" defaultValue={c.name} required className={cls.input} /></label>
              <label className={cls.label}>Distribución (texto corto)<input name="bedrooms_summary" defaultValue={c.bedrooms_summary} className={cls.input} /></label>
              <label className={cls.label}>Descripción corta<input name="short_description" defaultValue={c.short_description} className={cls.input} /></label>
              <label className={cls.label}>Descripción<textarea name="description" rows={5} defaultValue={c.description} className={cls.textarea} /></label>
              <label className={cls.label}>Qué ofrece (uno por línea)<textarea name="amenities" rows={6} defaultValue={c.amenities.join('\n')} className={cls.textarea} /></label>
              <button type="submit" className={`${cls.btnSm} self-start`}>Guardar {c.name}</button>
            </form>
          </Card>
        ))}
      </div>
    </>
  )
}
