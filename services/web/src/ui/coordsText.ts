/**
 * Un número de las coordenadas de la barra de estado en `max` caracteres: dos decimales y, si no entra, menos
 * decimales o la forma exponencial. La caja no crece nunca: si crecía, los botones se corrían con el puntero.
 */
export function fitNumber(v: number, max: number): string {
  if (!Number.isFinite(v)) return '—'
  for (const d of [2, 1, 0]) {
    const s = v.toFixed(d)
    // Más allá de 1e21 `toFixed` ya escribe el exponente con todas sus cifras.
    if (s.length <= max && !s.includes('e')) return s
  }
  for (const d of [3, 2, 1, 0]) {
    const s = v.toExponential(d)
    if (s.length <= max) return s
  }
  return v.toExponential(0)
}
