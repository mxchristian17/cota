/**
 * Un número escrito a mano, con las cuentas que se hacen al dimensionar: `40`, `80/2`, `25,4*3`, `(120-8)/2`. Sin `eval`: sólo suma, resta, multiplicación, división y
 * paréntesis. null si no se entiende.
 */
export function parseNumber(text: string): number | null {
  const s = text.replace(/\s+/g, '').replace(/,/g, '.')
  if (!s) return null
  let i = 0
  const eat = (c: string): boolean => (s[i] === c ? (i++, true) : false)
  const factor = (): number => {
    if (eat('-')) return -factor()
    if (eat('+')) return factor()
    if (eat('(')) {
      const v = sum()
      return eat(')') ? v : NaN
    }
    const m = /^(\d+\.?\d*|\.\d+)(e[-+]?\d+)?/i.exec(s.slice(i))
    if (!m) return NaN
    i += m[0].length
    return Number(m[0])
  }
  const product = (): number => {
    let v = factor()
    for (;;) {
      if (eat('*')) v *= factor()
      else if (eat('/')) v /= factor()
      else return v
    }
  }
  const sum = (): number => {
    let v = product()
    for (;;) {
      if (eat('+')) v += product()
      else if (eat('-')) v -= product()
      else return v
    }
  }
  const v = sum()
  return i === s.length && Number.isFinite(v) ? v : null
}
