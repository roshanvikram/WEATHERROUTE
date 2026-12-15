/** Diagonal (45°) hatch fills for bars: texture as secondary encoding, colour stays the identity. */
export const hatchId = (prefix: string, color: string) => `${prefix}-${color.replace('#', '')}`

export function HatchDefs({ prefix, colors }: { prefix: string; colors: string[] }) {
  return (
    <defs>
      {[...new Set(colors)].map((c) => (
        <pattern key={c} id={hatchId(prefix, c)} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="7" height="7" fill={c} fillOpacity="0.16" />
          <line x1="0" y1="0" x2="0" y2="7" stroke={c} strokeWidth="2.6" />
        </pattern>
      ))}
    </defs>
  )
}
