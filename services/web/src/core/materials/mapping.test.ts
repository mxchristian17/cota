import { describe, expect, it } from 'vitest'
import type { Vec3 } from '../math'
import { alignMapping, centerMapping, fitMapping, frameOf, movedMapping, moveMapping, proportionMapping, readMapping, regionMapping, sizeMapping, startMapping, turnMapping, type Mapping, type MappingTarget } from './mapping'

const corners = ([w, d, h]: Vec3, [x, y, z]: Vec3 = [0, 0, 0]): Vec3[] => [0, 1].flatMap((i) => [0, 1].flatMap((j) => [0, 1].map((k): Vec3 => [x + i * w, y + j * d, z + k * h])))
const box: MappingTarget = { points: corners([100, 60, 40]) }
const frame = (m: Mapping) => frameOf(m.box!)
const near = (a: readonly number[], b: readonly number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 6))

describe('lugar del mapeo', () => {
  it('arranca alrededor de lo elegido: un plano mira como la cara; un cilindro, por su eje', () => {
    const top = startMapping('planar', { points: box.points.filter((p) => p[2] === 40), normal: [0, 0, 1] })
    near(frame(top).at, [50, 30, 40])
    near(frame(top).half.slice(0, 2), [50, 30])
    const side = startMapping('planar', { points: box.points.filter((p) => p[0] === 100), normal: [1, 0, 0] })
    // De frente a la cara: a la derecha +Y, arriba +Z.
    near(frame(side).axes.flat(), [0, 1, 0, 0, 0, 1, 1, 0, 0])
    const rod = startMapping('cylinder', { points: corners([160, 40, 40]), round: { at: [0, 20, 20], axis: [1, 0, 0], radius: 20, sphere: false } })
    near(frame(rod).half, [20, 20, 80])
    near(frame(rod).axes[2], [1, 0, 0])
    expect(rod.caps).toBe(true)
    expect(startMapping('auto', box)).toEqual({ kind: 'auto' })
  })

  it('se alinea, se ajusta, se centra, se mueve, gira y cambia de medida', () => {
    const m = startMapping('box', box)
    const moved = moveMapping(m, [10, 0, 0])
    near(frame(moved).at, [60, 30, 20])
    near(frame(centerMapping(sizeMapping(moved, 0, 5), box)).at, [50, 30, 20])
    near(frame(centerMapping(sizeMapping(moved, 0, 5), box)).half, [5, 30, 20])
    near(frame(fitMapping(sizeMapping(moved, 0, 5), box)).half, [50, 30, 20])
    near(frame(turnMapping(m, 2, Math.PI / 2)).axes[0], [0, 1, 0])
    near(frame(alignMapping(startMapping('planar', box), [0, -1, 0], box)).axes.flat(), [1, 0, 0, 0, 0, 1, 0, -1, 0])
    // Lo redondo es igual de ancho para todos lados.
    near(frame(sizeMapping(startMapping('cylinder', box), 0, 7)).half, [7, 7, 20])
  })

  it('proporción de la imagen y rectángulo marcado', () => {
    near(frame(proportionMapping(startMapping('planar', box), 2)).half.slice(0, 2), [50, 25])
    const c = proportionMapping(startMapping('cylinder', { points: corners([40, 40, 100]) }), 4)
    expect(2 * frame(c).half[2]).toBeCloseTo((2 * Math.PI * 20) / 4, 6)
    const r = regionMapping(startMapping('planar', box), [[0, 0, 40], [20, 0, 40], [20, 10, 40]])
    near([...frame(r).at, ...frame(r).half.slice(0, 2)], [10, 5, 40, 10, 5])
  })

  it('viaja con cualquier transformación, también espejado', () => {
    const m = startMapping('planar', { points: box.points.filter((p) => p[2] === 40), normal: [0, 0, 1] })
    const f = frame(movedMapping(m, ([x, y, z]) => [-x, 2 * y, z]))
    near(f.axes.flat(), [-1, 0, 0, 0, 1, 0, 0, 0, 1])
    near(f.half.slice(0, 2), [50, 60])
  })

  it('de afuera sólo entra lo que sirve', () => {
    const m = startMapping('cylinder', box)
    expect(readMapping({ ...m, copies: [2, 1], rotation: 90, junk: 1 })).toEqual({ ...m, copies: [2, 1], rotation: 90 })
    expect(readMapping({ kind: 'planar' })).toBeNull()
    expect(readMapping({ kind: 'wavy' })).toBeNull()
    expect(readMapping({ kind: 'auto', copies: [0, 1], offset: ['a', 1] })).toEqual({ kind: 'auto' })
  })
})
