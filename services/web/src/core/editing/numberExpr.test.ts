import { describe, expect, it } from 'vitest'
import { parseNumber } from './numberExpr'

describe('parseNumber', () => {
  it.each([
    ['40', 40],
    ['80/2', 40],
    ['25,4*3', 76.2],
    ['(120 - 8) / 2', 56],
    ['-3+-2', -5],
    ['.5e1', 5],
  ])('%s = %d', (t, v) => expect(parseNumber(t)).toBeCloseTo(v))
  it.each(['', 'a', '3+', '(2', '1/0', '2 3x', '..'])('%s no es un número', (t) => expect(parseNumber(t)).toBeNull())
})
