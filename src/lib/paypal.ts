import 'server-only'

/**
 * PayPal (API REST v2 de Orders) para huéspedes que prefieren pagar en dólares.
 * Credenciales en Vercel: PAYPAL_CLIENT_ID y PAYPAL_CLIENT_SECRET (de la app "Live" de la cuenta
 * Empresa de Altos de Cahuil). PAYPAL_ENV=sandbox para probar con cuentas de prueba.
 * https://developer.paypal.com/docs/api/orders/v2/
 */

const base = () => (process.env.PAYPAL_ENV === 'sandbox' ? 'https://api-m.sandbox.paypal.com' : 'https://api-m.paypal.com')

export function paypalConfigured() {
  return !!process.env.PAYPAL_CLIENT_ID && !!process.env.PAYPAL_CLIENT_SECRET
}

let cachedToken: { value: string; exp: number } | null = null

async function accessToken(): Promise<string> {
  if (cachedToken && cachedToken.exp > Date.now() + 60_000) return cachedToken.value
  const auth = Buffer.from(`${process.env.PAYPAL_CLIENT_ID}:${process.env.PAYPAL_CLIENT_SECRET}`).toString('base64')
  const res = await fetch(`${base()}/v1/oauth2/token`, {
    method: 'POST',
    headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials',
    cache: 'no-store',
  })
  const body = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error_description?: string }
  if (!res.ok || !body.access_token) throw new Error(`PayPal auth ${res.status}: ${body.error_description ?? 'sin token'}`)
  cachedToken = { value: body.access_token, exp: Date.now() + (body.expires_in ?? 3000) * 1000 }
  return body.access_token
}

export class PayPalError extends Error {
  constructor(
    public status: number,
    public body: { name?: string; details?: { issue?: string }[] },
  ) {
    super(`PayPal ${status}: ${JSON.stringify(body).slice(0, 500)}`)
  }
  get issue() {
    return this.body?.details?.[0]?.issue ?? this.body?.name ?? ''
  }
}

async function pp<T>(path: string, init: RequestInit & { requestId?: string } = {}): Promise<T> {
  const { requestId, ...rest } = init
  const res = await fetch(base() + path, {
    ...rest,
    headers: {
      Authorization: `Bearer ${await accessToken()}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
      ...(requestId ? { 'PayPal-Request-Id': requestId } : {}),
      ...(rest.headers || {}),
    },
    cache: 'no-store',
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new PayPalError(res.status, body)
  return body as T
}

export type PayPalCapture = { id: string; status: string; amount?: { currency_code: string; value: string } }
export type PayPalOrder = {
  id: string
  status: string // CREATED | SAVED | APPROVED | VOIDED | COMPLETED | PAYER_ACTION_REQUIRED
  links?: { href: string; rel: string }[]
  purchase_units?: { custom_id?: string; amount?: { currency_code: string; value: string }; payments?: { captures?: PayPalCapture[] } }[]
}

export const usdValue = (n: number) => (Math.round(n * 100) / 100).toFixed(2)

/** Crea la order en dólares y devuelve el link donde el huésped aprueba el pago. */
export async function createPayPalOrder(o: {
  usd: number
  description: string
  customId: string
  invoiceId: string
  returnUrl: string
  cancelUrl: string
}): Promise<{ id: string; approveUrl: string }> {
  const order = await pp<PayPalOrder>('/v2/checkout/orders', {
    method: 'POST',
    requestId: `create-${o.invoiceId}`,
    body: JSON.stringify({
      intent: 'CAPTURE',
      purchase_units: [
        {
          reference_id: o.customId,
          custom_id: o.customId,
          invoice_id: o.invoiceId,
          description: o.description.slice(0, 127),
          soft_descriptor: 'ALTOSDECAHUIL',
          amount: { currency_code: 'USD', value: usdValue(o.usd) },
        },
      ],
      payment_source: {
        paypal: {
          experience_context: {
            brand_name: 'Altos de Cahuil',
            shipping_preference: 'NO_SHIPPING',
            user_action: 'PAY_NOW',
            return_url: o.returnUrl,
            cancel_url: o.cancelUrl,
          },
        },
      },
    }),
  })
  const approveUrl = order.links?.find((l) => l.rel === 'payer-action' || l.rel === 'approve')?.href
  if (!approveUrl) throw new Error('PayPal no devolvió el link de pago')
  return { id: order.id, approveUrl }
}

export const getPayPalOrder = (id: string) => pp<PayPalOrder>(`/v2/checkout/orders/${encodeURIComponent(id)}`)

/** Cobra una order aprobada. Si ya estaba cobrada, devuelve la order tal cual. */
export async function capturePayPalOrder(id: string): Promise<PayPalOrder> {
  try {
    return await pp<PayPalOrder>(`/v2/checkout/orders/${encodeURIComponent(id)}/capture`, { method: 'POST', requestId: `capture-${id}`, body: '{}' })
  } catch (e) {
    if (e instanceof PayPalError && e.issue === 'ORDER_ALREADY_CAPTURED') return getPayPalOrder(id)
    throw e
  }
}

export function orderCapture(order: PayPalOrder): PayPalCapture | null {
  return order.purchase_units?.[0]?.payments?.captures?.[0] ?? null
}

const REFUND_ISSUES: Record<string, string> = {
  INSUFFICIENT_FUNDS: 'no hay saldo suficiente en PayPal para devolver',
  REFUND_FAILED_INSUFFICIENT_FUNDS: 'no hay saldo suficiente en PayPal para devolver',
  TRANSACTION_REFUSED: 'PayPal rechazó la devolución',
  REFUND_TIME_LIMIT_EXCEEDED: 'pasó el plazo de PayPal para devolver este pago',
  CAPTURE_FULLY_REFUNDED: 'el pago ya estaba devuelto completo',
  REFUND_AMOUNT_EXCEEDED: 'el monto supera lo que queda por devolver',
  PERMISSION_DENIED: 'la app de PayPal no tiene permiso para devolver pagos',
  NOT_AUTHORIZED: 'la app de PayPal no tiene permiso para devolver pagos',
}

/** Devuelve parte de un pago (en dólares). Si PayPal lo rechaza, el error explica por qué. */
export async function refundPayPalCapture(captureId: string, usd: number, key: string) {
  try {
    return await pp<{ id: string; status: string }>(`/v2/payments/captures/${encodeURIComponent(captureId)}/refund`, {
      method: 'POST',
      requestId: key.slice(0, 100),
      body: JSON.stringify({ amount: { currency_code: 'USD', value: usdValue(usd) }, note_to_payer: 'Devolución de tu reserva en Altos de Cahuil' }),
    })
  } catch (e) {
    if (e instanceof PayPalError) {
      const why = REFUND_ISSUES[e.issue] ?? `PayPal respondió ${e.status} ${e.issue || ''}`.trim()
      throw new Error(`PayPal: ${why} (USD ${usdValue(usd)})`, { cause: e })
    }
    throw e
  }
}
