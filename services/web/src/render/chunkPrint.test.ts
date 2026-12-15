import { describe, expect, it } from 'vitest'
import type { Entity } from '../core/document/types'
import { printMore, printOf, printResult, printStart, spanPrint } from './chunkPrint'

const line = (id: string, x: number): Entity => ({ id, type: 'LINE', layer: '0', props: { start: [x, 0, 0], end: [x, 10, 0] } }) as Entity

describe('huellas de contenido', () => {
  it('el mismo contenido en objetos nuevos da la misma huella (deshacer devuelve copias)', () => {
    const a = [line('a', 1), line('b', 2)]
    const copy = JSON.parse(JSON.stringify(a)) as Entity[]
    expect(spanPrint(copy, 0, 2)).toBe(spanPrint(a, 0, 2))
  })

  it('un cambio en el lugar cambia la huella, aunque sea mínimo', () => {
    const a = [line('a', 1), line('b', 2)]
    const before = spanPrint(a, 0, 2)
    ;(a[1].props as { end: number[] }).end[1] = 10 + 1e-12
    expect(spanPrint(a, 0, 2)).not.toBe(before)
    a[1].color = '1'
    const withColor = spanPrint(a, 0, 2)
    delete a[1].color
    expect(spanPrint(a, 0, 2)).not.toBe(withColor)
  })

  it('cuentan los ids, el orden, la cantidad y dónde empieza el tramo', () => {
    const a = [line('a', 1), line('b', 1)]
    expect(spanPrint([line('a', 1), line('c', 1)], 0, 2)).not.toBe(spanPrint(a, 0, 2))
    expect(spanPrint([a[1], a[0]], 0, 2)).not.toBe(spanPrint(a, 0, 2))
    expect(spanPrint(a, 0, 1)).not.toBe(spanPrint(a, 0, 2))
    const shifted = [line('x', 0), ...a]
    expect(spanPrint(shifted, 1, 3)).not.toBe(spanPrint(a, 0, 2))
  })

  it('distingue tipos que se escriben igual y recorre arreglos tipados', () => {
    expect(printOf({ v: '1' })).not.toBe(printOf({ v: 1 }))
    expect(printOf({ v: [1, 2] })).not.toBe(printOf({ v: [[1, 2]] }))
    expect(printOf({ v: null })).not.toBe(printOf({ v: undefined }))
    expect(printOf({ v: true })).not.toBe(printOf({ v: 1 }))
    expect(printOf(new Float32Array([1, 2, 3]))).toBe(printOf(new Float32Array([1, 2, 3])))
    expect(printOf(new Float32Array([1, 2, 3]))).not.toBe(printOf(new Float32Array([1, 2, 4])))
  })

  it('armada de a partes da la misma huella que de una vez', () => {
    const list = Array.from({ length: 50 }, (_, i) => line('l' + i, i * 0.5))
    const st = printStart(5, 45)
    let steps = 0
    while (!printMore(list, st, 7)) steps++
    expect(steps).toBe(5)
    expect(printResult(st)).toBe(spanPrint(list, 5, 45))
  })

  it('recorre las entradas de Map y Set (los patrones de los tipos de línea)', () => {
    const ctx = (dash: number) => ({ patterns: new Map([['DASHED', [dash, -2]]]), factor: 1, plinegen: false })
    expect(printOf(ctx(5))).toBe(printOf(ctx(5)))
    expect(printOf(ctx(5))).not.toBe(printOf(ctx(6)))
    expect(printOf(new Set(['a']))).not.toBe(printOf(new Set(['b'])))
    expect(printOf(new Map())).not.toBe(printOf(new Set()))
  })
})
