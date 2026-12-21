import Link from 'next/link'
import { LogoMark } from '@/components/logo'
import { MercadoPagoLogo } from '@/components/mercadopago-logo'
import { PayPalMark } from '@/components/paypal-mark'
import { paypalClientId } from '@/lib/payments'
import { site } from '@/lib/site'
import { getSettings, phoneHref, whatsappHref } from '@/lib/settings'

export async function SiteFooter() {
  const [s, ppClient] = await Promise.all([getSettings(), paypalClientId().catch(() => null)])
  return (
    <footer className="border-t border-line">
      <div className="mx-auto flex max-w-[1440px] flex-wrap justify-between gap-10 px-5 pb-28 pt-16 md:px-[5%] md:pb-12">
        <div>
          <p className="flex items-center gap-3.5 font-display text-[34px] font-semibold"><LogoMark size={56} />{site.name}</p>
          <p className="mt-2 text-sm text-muted">
            {site.address} · {site.locality}
          </p>
        </div>
        <div className="flex flex-col gap-2.5 text-[15px]">
          <a href={phoneHref(s)} className="fx-link self-start text-amber">{s.contact_phone}</a>
          <a href={`mailto:${s.contact_email}`} className="fx-link self-start text-amber">{s.contact_email}</a>
          <a href={whatsappHref(s)} target="_blank" rel="noreferrer" className="fx-link self-start text-amber">
            Escríbenos por WhatsApp
          </a>
          {s.instagram && (
            <a href={s.instagram.startsWith('http') ? s.instagram : `https://instagram.com/${s.instagram.replace(/^@/, '')}`} target="_blank" rel="noreferrer" className="fx-link self-start text-amber">
              Instagram
            </a>
          )}
        </div>
        <div className="flex flex-col gap-2.5 text-sm text-muted">
          <Link href="/cabanas" className="fx-link self-start">Ver disponibilidad</Link>
          <Link href="/guia" className="fx-link self-start">Guía del lugar</Link>
          <Link href="/condiciones" className="fx-link self-start">Condiciones de reserva</Link>
          <p className="mt-3 text-xs uppercase tracking-[2px] text-muted/80">También estamos en</p>
          {site.listings.map((l) => (
            <a key={l.id} href={l.url} target="_blank" rel="noreferrer" className="fx-link self-start">
              {l.name} · ★ {l.rating} / {l.scale}
            </a>
          ))}
        </div>
        <div className="flex basis-full flex-col items-center gap-1 border-t border-line pt-4 sm:flex-row sm:justify-end sm:gap-4">
          <span className="text-xs uppercase tracking-[2px] text-muted/80">Pagos seguros con</span>
          {/* Los logos van juntos (nunca se separan en dos líneas); el de Mercado Pago ya trae su área de protección. */}
          <span className="flex items-center gap-3">
            <MercadoPagoLogo />
            {ppClient && (
              <>
                <span aria-hidden="true" className="h-8 w-px bg-line" />
                <PayPalMark clientId={ppClient} lazy className="ml-2" />
              </>
            )}
          </span>
        </div>
      </div>
    </footer>
  )
}
