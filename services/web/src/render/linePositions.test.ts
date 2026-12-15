import { describe, expect, it } from 'vitest'
import { LinePositions } from './linePositions'

/** Lo de antes: un `number[]` de coordenadas del dibujo pasado a `Float32Array` restando el origen. */
function shifted(arr: number[], [x, y, z]: number[]): Float32Array {
  const out = new Float32Array(arr.length)
  for (let i = 0; i + 2 < arr.length; i += 3) {
    out[i] = arr[i] - x
    out[i + 1] = arr[i + 1] - y
    out[i + 2] = arr[i + 2] - z
  }
  return out
}

describe('LinePositions', () => {
  const origin = [123456.789, -98765.4321, 0.125]
  let seed = 7
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 4e5

  it.each([
    ['un trozo', 1 << 20],
    ['trozos chicos que cortan vértices', 7],
    ['trozos de un tramo', 6],
  ])('da lo mismo que juntar en number[] y restar el origen al final, mezclando push, flat, raw y path, al crecer (%s)', (_, chunk) => {
    const ref: number[] = []
    const lp = new LinePositions(origin[0], origin[1], origin[2], 6, chunk)
    for (let k = 0; k < 300; k++) {
      if (k % 3 === 0) {
        const v = [rnd(), rnd(), rnd(), rnd(), rnd(), rnd()]
        ref.push(...v)
        lp.push(...v)
      } else if (k % 3 === 1) {
        for (let i = 0; i < 3; i++) {
          const v = rnd()
          ref.push(v)
          lp.push(v) // de a un número, como los trazos de un texto
        }
      } else if (k % 5 === 0) {
        // Vértices enteros juntos (`flat`) o ya relativos al origen (`raw`), que un trozo chico puede cortar.
        const v = Array.from({ length: 3 * (1 + (k % 4)) }, rnd)
        const before = ref.length
        ref.push(...v)
        if (k % 2) lp.flat(v)
        else {
          const rel = new Float32Array(v.length)
          for (let i = 0; i < v.length; i++) rel[i] = v[i] - origin[(before + i) % 3]
          lp.raw(rel)
        }
      } else {
        const n = 1 + (k % 9)
        const q = new Float64Array(3 * n).map(rnd)
        for (let i = 0; i + 1 < n; i++) ref.push(q[3 * i], q[3 * i + 1], q[3 * i + 2], q[3 * i + 3], q[3 * i + 4], q[3 * i + 5])
        lp.path(q, n)
      }
    }
    expect(lp.length).toBe(ref.length)
    const got = lp.view()
    const want = shifted(ref, origin)
    expect(got.length).toBe(want.length)
    expect(got.every((v, i) => Object.is(v, want[i]))).toBe(true)
  })

  it('un recorrido de menos de dos puntos no agrega nada', () => {
    const lp = new LinePositions(0, 0, 0)
    lp.path([1, 2, 3], 1)
    expect(lp.length).toBe(0)
    expect(lp.view().length).toBe(0)
  })

  it('no deja memoria de más: la vista se recorta si sobra más de un cuarto', () => {
    const lp = new LinePositions(0, 0, 0, 1000)
    lp.push(1, 2, 3)
    expect(lp.view().buffer.byteLength).toBe(3 * 4)
  })
})
