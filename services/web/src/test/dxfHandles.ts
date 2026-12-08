/**
 * Problemas de handles de un DXF: repetidos, referencias (330, 340, 350, 331, 360) a handles que no existen y
 * un `$HANDSEED` que no supera a todos. Vacío = estructura consistente.
 */
export function dxfHandleIssues(dxf: string): string[] {
  const lines = dxf.split('\n')
  const pairs: Array<[number, string]> = []
  for (let i = 0; i + 1 < lines.length; i += 2) pairs.push([Number(lines[i]), lines[i + 1].trim()])
  const issues: string[] = []
  const seen = new Set<string>()
  let type = ''
  let seed = 0
  for (let i = 0; i < pairs.length; i++) {
    const [k, v] = pairs[i]
    if (k === 0) type = v
    if (k === 9 && v === '$HANDSEED') seed = parseInt(pairs[i + 1][1], 16)
    // El handle de un record es su 5 (105 en DIMSTYLE); el 5 del $HANDSEED no es un handle.
    if ((k === 5 || (k === 105 && type === 'DIMSTYLE')) && pairs[i - 1]?.[0] !== 9) {
      if (seen.has(v)) issues.push(`handle ${v} repetido (${type})`)
      seen.add(v)
      if (seed && parseInt(v, 16) >= seed) issues.push(`handle ${v} ≥ $HANDSEED`)
    }
  }
  if (!seed) issues.push('sin $HANDSEED')
  for (const h of seen) if (parseInt(h, 16) >= seed) issues.push(`handle ${h} ≥ $HANDSEED`)
  for (const [k, v] of pairs) if ([330, 340, 350, 331, 360].includes(k) && v !== '0' && !seen.has(v)) issues.push(`${k} → ${v} no existe`)
  return [...new Set(issues)]
}
