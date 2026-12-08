/**
 * Logo oficial de Mercado Pago (pack "Logos Mercado Pago 2025", uso digital RGB).
 * Reglas de la marca: no deformar ni recolorear; sobre fondo oscuro va la versión blanca ("pluma");
 * ancho mínimo recomendado 120 px. El archivo ya trae el área de protección alrededor (alto de la "d"),
 * así que no hay que pegarle otros elementos encima.
 */
export function MercadoPagoLogo({ width = 160, className = '' }: { width?: number; className?: string }) {
  const w = Math.max(width, 160) // el dibujo ocupa ~75% del archivo: 160 px de archivo ≈ 120 px de logo
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src="/brand/mercadopago-blanco.svg"
      alt="Mercado Pago"
      width={w}
      height={Math.round((w * 425.2) / 1048.82)}
      className={`block shrink-0 ${className}`}
      style={{ width: w, height: 'auto' }}
    />
  )
}

/** "Pago seguro con [logo]" — para pie de página, checkout y resumen de precio. */
export function PaidWithMercadoPago({ label = 'Pagos seguros con', className = '' }: { label?: string; className?: string }) {
  return (
    <div className={`flex items-center gap-1 ${className}`}>
      <span className="text-xs uppercase tracking-[2px] text-muted/80">{label}</span>
      <MercadoPagoLogo />
    </div>
  )
}
