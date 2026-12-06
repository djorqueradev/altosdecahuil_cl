// Símbolo de Altos de Cahuil: dos cabañas en lo alto, el sol bajando detrás y su reflejo en el mar.
// `bg` debe ser el color del fondo donde va (rellena las cabañas para que tapen el sol).

type Props = {
  size?: number
  /** Color del fondo sobre el que va el símbolo. */
  bg?: string
  /** Color de las líneas (cabañas y horizonte). */
  ink?: string
  sun?: string
  /** Versión para tamaños chicos: trazo más grueso y un solo reflejo. */
  compact?: boolean
  className?: string
  title?: string
}

export function LogoMark({ size = 40, bg = '#12100E', ink = '#F3ECE2', sun = '#E9A96B', compact = false, className, title }: Props) {
  const w = compact ? 5 : 3.4
  return (
    <svg
      viewBox={compact ? '6 34 108 70' : '0 22 120 88'}
      width={size}
      height={size * (compact ? 70 / 108 : 88 / 120)}
      className={className}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      <path d="M28 76 A36 36 0 0 1 100 76 Z" fill={sun} />
      <path d="M14 76 L35 49 L56 76" fill={bg} stroke={ink} strokeWidth={w} strokeLinejoin="round" strokeLinecap="round" />
      <path d="M46 76 L65 53 L84 76" fill={bg} stroke={ink} strokeWidth={w} strokeLinejoin="round" strokeLinecap="round" />
      <line x1="6" y1="76" x2="114" y2="76" stroke={ink} strokeWidth={w} strokeLinecap="round" />
      {compact ? (
        <line x1="44" y1="92" x2="84" y2="92" stroke={sun} strokeWidth={w} strokeLinecap="round" />
      ) : (
        <>
          <line x1="40" y1="89" x2="88" y2="89" stroke={sun} strokeWidth="2.6" strokeLinecap="round" opacity=".75" />
          <line x1="52" y1="100" x2="76" y2="100" stroke={sun} strokeWidth="2.6" strokeLinecap="round" opacity=".45" />
        </>
      )}
    </svg>
  )
}
