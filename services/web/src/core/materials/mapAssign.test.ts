import { describe, expect, it } from 'vitest'
import '../../render/csg'
import type { Entity, MeshEntity, SolidEntity, SolidProps } from '../document/types'
import { paintFaces, type FacePick } from '../editing/faceLooks'
import { assignMapping, describeMapping, mappable, mappingAt, mappingTarget, reachOf } from './mapAssign'
import { frameOf, startMapping, withKind, type Mapping } from './mapping'

const host = () => {
  let touched = 0
  return { touch: () => void touched++, get touched() { return touched } }
}
const solid = (props: SolidProps, id = 'a'): SolidEntity => ({ id, type: 'SOLID3D', layer: '0', props }) as SolidEntity
const box = (id?: string) => solid({ op: 'BOX', origin: [0, 0, 0], width: 100, depth: 60, height: 40 }, id)
const rod = () => solid({ op: 'CYLINDER', base: [10, 20, 0], axis: [1, 0, 0], radius: 15, height: 80, segments: 48 })
const TOP: FacePick = { at: [50, 30, 40], n: [0, 0, 1] }
const SIDE: FacePick = { at: [100, 30, 20], n: [1, 0, 0] }
const turned: Mapping = { kind: 'auto', rotation: 30 }

describe('mapeo de lo elegido', () => {
  it('piezas: se asigna, se comparte, se describe y se saca', () => {
    const [a, b, h] = [box('a'), box('b'), host()]
    expect(describeMapping([a, b])).toEqual({ count: 2, mapping: { kind: 'auto' }, own: false, skipped: 0, kept: 0 })
    const m = startMapping('box', mappingTarget([a, b]))
    expect(assignMapping(h, [a, b], m)).toBe(2)
    expect(assignMapping(h, [a, b], m)).toBe(0)
    expect(h.touched).toBe(1)
    expect(describeMapping([a, b])).toMatchObject({ mapping: m, own: true })
    assignMapping(h, [b], { ...m, rotation: 5 })
    expect(describeMapping([a, b]).mapping).toBeNull()
    // El automático sin nada más es no tener ninguno.
    assignMapping(h, [a], { kind: 'auto' })
    assignMapping(h, [b], null)
    expect('mapping' in a.props || 'mapping' in b.props).toBe(false)
  })

  it('caras: muestran el de su pieza hasta tener uno, y al sacarlo vuelven a él', () => {
    const [a, h] = [box(), host()]
    const whole = startMapping('planar', mappingTarget([a]))
    assignMapping(h, [a], whole)
    const top = () => [{ entity: a, faces: [TOP] }]
    expect(describeMapping(top())).toMatchObject({ count: 1, mapping: whole, own: false })
    assignMapping(h, top(), turned)
    expect(describeMapping(top())).toMatchObject({ mapping: turned, own: true })
    expect(describeMapping([{ entity: a, faces: [SIDE] }]).mapping).toEqual(whole)
    expect(describeMapping([a])).toMatchObject({ mapping: whole, kept: 1 })
    // Pintarla no le saca el mapeo, y al revés.
    a.props = paintFaces(a.props, [TOP], 'M')
    expect(describeMapping(top()).mapping).toEqual(turned)
    assignMapping(h, top(), null)
    expect(describeMapping(top())).toMatchObject({ mapping: whole, own: false })
    expect(a.props.looks).toMatchObject([{ material: 'M' }])
    // En automático, aunque la pieza tenga otro.
    assignMapping(h, top(), { kind: 'auto' })
    expect(describeMapping(top())).toMatchObject({ mapping: { kind: 'auto' }, own: true })
  })

  it('se ubica solo: la cara plana mira hacia afuera; lo redondo, por su eje y su radio', () => {
    const t = mappingTarget([{ entity: box(), faces: [SIDE] }])
    expect(t.normal!.map((v) => Math.round(v * 1e6) / 1e6)).toEqual([1, 0, 0])
    const r = rod()
    const f = frameOf(startMapping('cylinder', mappingTarget([r])).box!)
    expect(Math.abs(f.axes[2][0])).toBeCloseTo(1, 6)
    ;[50, 20, 0, 15, 15, 40].forEach((v, i) => expect([...f.at, ...f.half][i]).toBeCloseTo(v, 3))
    // Un agujero en una placa no hace que la placa sea redonda.
    const drilled = solid({ op: 'SUBTRACT', operands: [box().props, { op: 'CYLINDER', base: [20, 30, -5], axis: [0, 0, 1], radius: 5, height: 60, segments: 32 }] })
    expect(mappingTarget([drilled]).round).toBeUndefined()
    const hole = mappingTarget([{ entity: drilled, faces: [{ at: [25, 30, 20], n: [-1, 0, 0] }] }])
    expect(hole.round!.radius).toBeCloseTo(5, 2)
    expect(frameOf(startMapping('cylinder', hole).box!).at[0]).toBeCloseTo(20, 2)
  })

  it('cambiar de forma conserva el giro y el espejado', () => {
    const t = mappingTarget([box()])
    const m: Mapping = { ...startMapping('planar', t), rotation: 45, flip: [true, false], copies: [2, 1], offset: [0.5, 0] }
    expect(withKind(m, 'cylinder', t)).toMatchObject({ kind: 'cylinder', caps: true, rotation: 45, flip: [true, false], copies: [2, 1], offset: [0.5, 0] })
    expect(withKind(m, 'auto', t)).toEqual({ kind: 'auto', rotation: 45, flip: [true, false] })
  })

  it('mallas sí, bloques y regiones no; se copia de otra pieza', () => {
    const mesh = { id: 'm', type: 'MESH3D', layer: '0', props: { vertices: [[0, 0, 0], [3, 0, 0], [0, 4, 0]], faces: [[0, 1, 2]] } } as unknown as MeshEntity
    const insert = { id: 'i', type: 'INSERT', layer: '0', props: {} } as unknown as Entity
    expect(mappable([mesh, insert])).toEqual([mesh])
    expect(describeMapping([mesh, insert])).toMatchObject({ count: 1, skipped: 1 })
    expect(reachOf([mesh])).toBeCloseTo(5, 9)
    assignMapping(host(), [mesh], turned)
    expect(mappingAt(mesh, [0, 0, 0], [0, 0, 1])).toEqual(turned)
    const a = box()
    expect(mappingAt(a, TOP.at, TOP.n)).toBeNull()
    assignMapping(host(), [{ entity: a, faces: [TOP] }], turned)
    expect([mappingAt(a, TOP.at, TOP.n), mappingAt(a, SIDE.at, SIDE.n), mappingAt(insert, TOP.at, TOP.n)]).toEqual([turned, null, null])
  })
})
