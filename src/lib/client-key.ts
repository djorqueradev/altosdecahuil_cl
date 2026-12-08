// Identificador de un cliente a partir de una reserva (correo, o teléfono si no hay correo).
// Sirve en el servidor y en el navegador.
type Guest = { guest_email?: string | null; guest_phone?: string | null; guest_first_name: string; guest_last_name: string }

const digits = (s: string) => s.replace(/\D/g, '')
export const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)

export function clientKey(b: Guest): string {
  const email = (b.guest_email ?? '').trim().toLowerCase()
  if (isEmail(email)) return `e:${email}`
  const tel = digits(b.guest_phone ?? '')
  if (tel.length >= 8) return `t:${tel.slice(-9)}`
  return `n:${`${b.guest_first_name} ${b.guest_last_name}`.trim().toLowerCase()}`
}

export function clientId(key: string): string {
  let bin = ''
  for (const byte of new TextEncoder().encode(key)) bin += String.fromCharCode(byte)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export const clientIdOf = (b: Guest) => clientId(clientKey(b))
