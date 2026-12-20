import 'server-only'

/**
 * Pesos chilenos por dólar, para cobrar por PayPal (que cobra en USD).
 * Fuente: dólar observado del Banco Central (mindicador.cl); si no responde, open.er-api.com.
 * Se guarda una hora.
 */
export async function clpPerUsd(): Promise<number | null> {
  const tries: [string, (j: unknown) => number | undefined][] = [
    ['https://mindicador.cl/api/dolar', (j) => (j as { serie?: { valor?: number }[] }).serie?.[0]?.valor],
    ['https://open.er-api.com/v6/latest/USD', (j) => (j as { rates?: { CLP?: number } }).rates?.CLP],
  ]
  for (const [url, pick] of tries) {
    try {
      const res = await fetch(url, { next: { revalidate: 3600 }, signal: AbortSignal.timeout(4000) })
      if (!res.ok) continue
      const v = Number(pick(await res.json()))
      if (Number.isFinite(v) && v > 300 && v < 3000) return v
    } catch {}
  }
  return null
}

/** Dólares a cobrar por `clp` pesos, con el recargo de PayPal incluido (redondeado hacia arriba al centavo). */
export function usdWithSurcharge(clp: number, surchargePercent: number, rate: number) {
  return Math.ceil(((clp * (1 + surchargePercent / 100)) / rate) * 100) / 100
}
