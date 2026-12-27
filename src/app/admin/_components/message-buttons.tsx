import { IconChat } from '@/components/icons'
import { waLink, type GuestMessage } from './guest-messages'
import { cls } from './ui'
import { WaAppChoice, WaLink } from './wa-link'

/** Un botón por mensaje: abre WhatsApp con el texto escrito, solo falta enviar. */
export function MessageButtons({ phone, messages }: { phone: string; messages: GuestMessage[] }) {
  if (!messages.length) return null
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-cream/10 bg-ink p-3.5">
      <p className="text-xs font-semibold uppercase tracking-[1.5px] text-muted">Mensajes listos por WhatsApp</p>
      <div className="flex flex-wrap items-center gap-2">
        {messages.map((m) => (
          <WaLink key={m.id} href={waLink(phone, m.text)} className={m.suggested ? cls.btnSm : cls.ghostSm}>
            <IconChat size={m.suggested ? 16 : 14} /> {m.label}
          </WaLink>
        ))}
      </div>
      <p className="text-xs text-muted">Se abre WhatsApp con el mensaje escrito; solo revisa y envía.{messages.length > 1 && messages.some((m) => m.suggested) ? ' El destacado es el que toca ahora.' : ''}</p>
      <WaAppChoice />
    </div>
  )
}
