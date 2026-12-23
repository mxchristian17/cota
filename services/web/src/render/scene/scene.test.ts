import { describe, expect, it } from 'vitest'
import { axisCode, writeGrain } from './paint'
import { eyeOfView, viewOfCamera } from '../../core/render/lens'

describe('veta en el visor', () => {
  it('ordena los ejes del más largo al más corto', () => {
    expect(axisCode([600, 18, 2400])).toBe(2 + 3 * 0)
    expect(axisCode([18, 2400, 600])).toBe(1 + 3 * 2)
    expect(axisCode([5, 5, 5])).toBe(0 + 3 * 1)
  })
  it('escribe en cada vértice el código y la esquina menor de su pieza', () => {
    const out = new Float32Array(12)
    writeGrain(out, 1, [10, 20, 30, 12, 120, 35])
    expect([...out]).toEqual([0, 0, 0, 0, 1 + 3 * 2, 10, 20, 30, 1 + 3 * 2, 10, 20, 30])
  })
})

describe('mirar por una cámara', () => {
  it.each([
    [[-1750, -4350, 1330], [905, 230, 600]],
    [[0, 0, 5000], [0, 0, 0]],
    [[1e6 + 10, 2e6, 0], [1e6, 2e6, 0]],
  ] as Array<[[number, number, number], [number, number, number]]>)('la vista vuelve a dar la cámara %j', (position, target) => {
    const v = viewOfCamera({ position, target })
    expect(v.mode).toBe('persp')
    eyeOfView(v).forEach((x, i) => expect(x).toBeCloseTo(position[i], 4))
  })
})
