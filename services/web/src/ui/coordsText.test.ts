import { describe, expect, it } from 'vitest'
import { fitNumber } from './coordsText'

describe('fitNumber', () => {
  it('dos decimales mientras entren; si no, menos decimales y después exponente', () => {
    expect(fitNumber(0, 11)).toBe('0.00')
    expect(fitNumber(-9999999.99, 11)).toBe('-9999999.99')
    expect(fitNumber(-123456789.5, 11)).toBe('-123456790')
    expect(fitNumber(12345678901.4, 11)).toBe('12345678901')
    expect(fitNumber(-1234567890123, 11)).toBe('-1.235e+12')
  })
  it('nunca pasa del ancho', () => {
    for (const v of [1e300, -1e300, 1e21, -9.99e99, 1e-9, -0.001, Infinity, NaN, 123456789]) for (const max of [9, 11]) expect(fitNumber(v, max).length).toBeLessThanOrEqual(max)
  })
})
