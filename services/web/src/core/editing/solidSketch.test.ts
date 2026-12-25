import { describe, expect, it } from 'vitest'
import { solidVolume } from '../../test/solidVolume'
import type { Entity, SolidProps } from '../document/types'
import type { Vec3 } from '../math'
import { extractLoops } from '../region/loops'
import { build, regionItem, solidFor } from './extrudeBuild'
import { revolveParts } from './revolve'
import { transformSolid } from './rigid'
import { getParam, paramNames, setParam } from './solidParams'
import { loftShape } from './solidShape'
import { applySketch, sketchOf } from './solidSketch'

const RECT: Vec3[] = [[0, 0, 0], [40, 0, 0], [40, 20, 0], [0, 20, 0]]
const L: Vec3[] = [[0, 0, 0], [40, 0, 0], [40, 10, 0], [10, 10, 0], [10, 30, 0], [0, 30, 0]]
const circle = (r: number, n = 48): [number, number][] => Array.from({ length: n }, (_, i) => [r * Math.cos((i / n) * 2 * Math.PI), r * Math.sin((i / n) * 2 * Math.PI)])

const extrude = (profile: Vec3[], height: number): SolidProps => ({ op: 'EXTRUDE', profile, height, axis: [0, 0, 1] })
const tapered = (deg: number): SolidProps => solidFor({ id: '', profile: RECT }, 10, deg, [0, 0, 1])!
/** Placa rectangular con un agujero redondo, extruida de una región. */
const holed = (deg = 0): SolidProps => {
  const it = regionItem('', { loops: [{ vertices: RECT }, extractLoops([{ id: 'c', layer: '0', type: 'CIRCLE', props: { center: [20, 10, 0], radius: 5, normal: [0, 0, 1] } }])[0].loop] })!
  return build(it, (x, hole) => solidFor(x, 10, hole ? -deg : deg, [0, 0, 1]))!
}
const PIPE: SolidProps = { op: 'SWEEP', profile: circle(5), path: [[0, 0, 0], [0, 0, 100], [80, 0, 100]], ref: [1, 0, 0] }
const RING = (() => {
  const r = revolveParts([{ outer: [[10, 0, 0], [15, 0, 0], [15, 8, 0], [10, 8, 0]], holes: [] }], [0, 0, 0], [0, 1, 0], Math.PI, 0, 48)
  return ('props' in r ? r.props : null)!
})()
/** El sólido girado y corrido: nada puede depender de que esté en planta. */
const tilt = (p: SolidProps): SolidProps => {
  const c = Math.cos(0.7)
  const s = Math.sin(0.7)
  return transformSolid(p, { m: [[1, 0, 0], [0, c, s], [0, -s, c]], t: [7, -3, 11] })!
}
const drawn = (p: SolidProps): Entity[] => sketchOf(p)!.shapes.map((x, i) => ({ ...x, id: `S${i}`, layer: '0' }) as Entity)
const remade = (p: SolidProps, edit: (e: Entity[]) => Entity[] = (e) => e): SolidProps => {
  const r = applySketch(p, edit(drawn(p)))
  if ('error' in r) throw new Error(r.error)
  return r.node
}
const near = (a: number, b: number, rel = 2e-3) => expect(Math.abs(a - b) / Math.abs(b)).toBeLessThan(rel)

const vol = solidVolume

describe('parámetros que salen de la forma', () => {
  const set = (p: SolidProps, k: string, v: number): SolidProps => {
    const r = setParam(p, k, v)
    if (!r.ok) throw new Error(r.error)
    return r.props
  }
  it('una extrusión rectangular tiene ancho, largo, altura, inclinación y posición', () => {
    const p = tilt(extrude(RECT, 10))
    expect(paramNames(p)).toEqual(['height', 'width', 'depth', 'taper', 'position.x', 'position.y', 'position.z'])
    near(vol(set(set(p, 'width', 50), 'depth', 30)), 50 * 30 * 10)
    const m = set(p, 'position.x', 100)
    expect(getParam(m, 'position.x')).toBeCloseTo(100)
    near(vol(m), 8000)
  })
  it('la inclinación se pone, se cambia y se saca; la altura conserva el ángulo', () => {
    const p = tilt(extrude(RECT, 10))
    const t = set(p, 'taper', 10)
    expect(t.op).toBe('LOFT')
    expect(getParam(t, 'taper')).toBeCloseTo(10)
    expect(getParam(t, 'width')).toBeCloseTo(40)
    near(vol(t), vol(tapered(10)))
    const h = set(t, 'height', 15)
    expect([getParam(h, 'height'), getParam(h, 'taper')].map((x) => Number(x!.toFixed(6)))).toEqual([15, 10])
    const back = set(t, 'taper', 0)
    expect(back.op).toBe('EXTRUDE')
    near(vol(back), 8000)
    const bad = setParam(t, 'taper', 80)
    expect(!bad.ok && bad.error).toContain('would vanish')
  })
  it('una región con agujeros es una sola operación: la altura y la inclinación cambian todo junto', () => {
    const p = tilt(holed())
    expect(paramNames(p).slice(0, 2)).toEqual(['height', 'taper'])
    near(vol(set(p, 'height', 20)), 2 * vol(p))
    near(vol(set(p, 'taper', 5)), vol(holed(5)))
  })
  it('un caño (perfil redondo) tiene radio; un loft oblicuo, dirección', () => {
    near(vol(set(PIPE, 'radius', 10)), 4 * vol(PIPE), 0.03)
    const slanted: SolidProps = { op: 'LOFT', sections: [RECT, RECT.map(([x, y]) => [x + 5, y, 10])] }
    expect(loftShape(slanted as never)?.kind).toBe('direction')
    const d = set(slanted, 'direction.z', 30)
    near(vol(d), 40 * 20 * 30)
    expect(!setParam(slanted, 'direction.z', 0).ok).toBe(true)
  })
})

describe('boceto de una operación', () => {
  const cases: Array<[string, SolidProps]> = [
    ['extrusión', extrude(L, 10)],
    ['caja', { op: 'BOX', origin: [1, 2, 3], width: 40, depth: 20, height: 10 }],
    ['cilindro', { op: 'CYLINDER', base: [5, 5, 0], radius: 8, height: 12, segments: 48 }],
    ['cono', { op: 'CONE', base: [5, 5, 0], radius: 8, radiusTop: 3, height: 12, segments: 48 }],
    ['prisma', { op: 'PRISM', center: [5, 5, 0], radius: 8, sides: 6, height: 12 }],
    ['inclinada', tapered(10)],
    ['región con agujero', holed()],
    ['caño', PIPE],
    ['revolución', RING],
    ['loft', { op: 'LOFT', sections: [RECT, RECT.map(([x, y]) => [x / 2, y / 3, 10]), RECT.map(([x, y]) => [x, y, 25])] }],
  ]
  it.each(cases)('%s: sacar el boceto y ponerlo sin tocar da la misma pieza', (_, p) => {
    for (const q of [p, tilt(p)]) near(vol(remade(q)), vol(q))
  })
  it('una caja sigue siendo una caja y un cilindro un cilindro', () => {
    expect(remade(cases[1][1])).toEqual(cases[1][1])
    expect(remade(cases[2][1])).toEqual(cases[2][1])
  })
  it('la malla de una extrusión inclinada de un perfil cóncavo es cerrada y tiene su volumen', () => {
    // Con 0,001° es casi una extrusión recta: las tapas de la L no pueden salirse del contorno.
    near(vol(tilt(solidFor({ id: '', profile: L }, 10, 0.001, [0, 0, 1])!)), 6000, 1e-3)
  })
  it('los arcos del perfil vuelven como arcos', () => {
    const [poly] = drawn(holed()).slice(1)
    expect(poly.type).toBe('CIRCLE')
    const slot: SolidProps = remade(extrude(RECT, 5), () => [{ id: 'S0', layer: '0', type: 'POLYLINE', props: { vertices: [[0, 0, 0], [30, 0, 0], [30, 10, 0], [0, 10, 0]], bulges: [0, 1, 0, 1], closed: true } }])
    near(vol(slot), (300 + Math.PI * 25) * 5, 1e-2)
    const back = drawn(slot)[0] as Extract<Entity, { type: 'POLYLINE' }>
    expect(back.props.vertices).toHaveLength(4)
    expect(back.props.bulges!.map((b) => Number(b.toFixed(4)))).toEqual([0, 1, 0, 1])
  })
  it('un perfil cambiado por otro, y uno que gana un agujero', () => {
    const box = cases[1][1]
    const disc = remade(box, () => [{ id: 'N', layer: '0', type: 'CIRCLE', props: { center: [0, 0, 3], radius: 10, normal: [0, 0, 1] } }])
    expect(disc.op).toBe('CYLINDER')
    near(vol(disc), Math.PI * 100 * 10, 1e-2)
    const drilled = remade(box, (e) => [...e, { id: 'N', layer: '0', type: 'CIRCLE', props: { center: [20, 12, 3], radius: 5, normal: [0, 0, 1] } }])
    near(vol(drilled), 8000 - Math.PI * 25 * 10, 1e-2)
  })
  it('el recorrido de un caño y el eje de una revolución también se editan', () => {
    const longer = remade(PIPE, (e) => e.map((x) => (x.type === 'POLYLINE' ? ({ ...x, props: { ...x.props, vertices: [[0, 0, 0], [0, 0, 200]] } } as Entity) : x)))
    near(vol(longer), Math.PI * 25 * 200, 1e-2)
    const wide = remade(RING, (e) => e.map((x) => (x.type === 'LINE' ? ({ ...x, props: { start: [-10, 0, 0], end: [-10, 5, 0] } } as Entity) : x)))
    near(vol(wide), Math.PI * 22.5 * 40, 1e-2)
  })
  it('lo que no sirve se explica', () => {
    const line: Entity = { id: 'N', layer: '0', type: 'LINE', props: { start: [0, 0, 0], end: [5, 0, 0] } }
    expect(applySketch(cases[0][1], [line])).toEqual({ error: expect.stringContaining('No closed profile found') })
    const [a, b] = drawn(cases[9][1])
    expect(applySketch(cases[9][1], [a])).toEqual({ error: expect.stringContaining('at least two') })
    const five = { ...b, props: { ...b.props, vertices: [...(b.props as { vertices: Vec3[] }).vertices, [0, 3, 10]] } } as Entity
    expect(applySketch(cases[9][1], [a, five])).toEqual({ error: expect.stringContaining('same number of vertices (now 4, 5)') })
    expect(sketchOf({ op: 'SPHERE', center: [0, 0, 0], radius: 5, segments: 32 })).toBeNull()
  })
})
