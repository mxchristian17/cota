import { describe, expect, it } from 'vitest'
import '../render/csg'
import { DocumentModel } from '../core/document/DocumentModel'
import type { EntityInput, MeshProps, SolidProps } from '../core/document/types'
import type { Vec3 } from '../core/math'
import { areaOf, checkEntities, currentSpaceIds, lengthOf, measureText, meshOpenness, volumeOf, warningLines, type GeometryWarning } from './checks'

const Z: Vec3 = [0, 0, 1]
const box = (origin: Vec3, w: number, d = w, h = w): SolidProps => ({ op: 'BOX', origin, width: w, depth: d, height: h })

function drawing() {
  const doc = DocumentModel.createDefault()
  const add = (type: string, props: object, layer = '0'): string => doc.addEntity({ type, layer, props } as unknown as EntityInput).id
  const layer = (name: string, extra: object): string => {
    doc.layers.push({ id: name, name, color: '#ffffff', lineWeight: 0.25, lineType: 'CONTINUOUS', locked: false, visible: true, printable: true, ...extra })
    return name
  }
  return { doc, add, layer }
}

const rules = (ws: GeometryWarning[]) => ws.map((w) => `${w.id}:${w.rule}`)
const noKernel = { kernel: () => null }

describe('checks: reglas por objeto', () => {
  it('objetos bien hechos no dan advertencias', () => {
    const { doc, add } = drawing()
    const ids = [
      add('LINE', { start: [0, 0, 0], end: [100, 0, 0] }),
      add('CIRCLE', { center: [50, 50, 0], radius: 10, normal: Z }),
      add('RECTANGLE', { corner: [0, 0, 0], width: 120, height: 80 }),
      add('POLYLINE', { vertices: [[0, 0, 0], [10, 0, 0], [10, 0, 10]], closed: true }),
      add('TEXT', { position: [0, 90, 0], text: 'PLATE', height: 3.5, rotation: 0, justify: 'left', normal: Z }),
      add('SOLID3D', box([0, 0, 0], 20)),
      add('SOLID3D', { op: 'SUBTRACT', operands: [box([30, 0, 0], 20), box([35, 5, 5], 10)] }),
    ]
    expect(checkEntities(doc, ids, noKernel)).toEqual([])
  })

  it('coordenadas que no son números finitos: una sola advertencia, sin seguir con las otras reglas', () => {
    const { doc, add } = drawing()
    const id = add('LINE', { start: [0, 0, 0], end: [Number.NaN, 0, 0] })
    const ws = checkEntities(doc, [id])
    expect(ws).toHaveLength(1)
    expect(ws[0]).toMatchObject({ id, type: 'LINE', rule: 'not_finite' })
  })

  it('degenerados: largo, radio o área nulos (en cualquier plano)', () => {
    const { doc, add } = drawing()
    const ids = [
      add('LINE', { start: [5, 5, 0], end: [5, 5, 0] }),
      add('CIRCLE', { center: [0, 0, 0], radius: 0, normal: Z }),
      add('ARC', { center: [0, 0, 0], radius: 0, startAngle: 0, endAngle: 1, normal: Z }),
      add('RECTANGLE', { corner: [0, 0, 0], width: 0, height: 40 }),
      add('POLYLINE', { vertices: [[0, 0, 0], [10, 0, 0], [20, 0, 0]], closed: true }),
      add('POLYLINE', { vertices: [[0, 0, 0], [0, 0, 0]], closed: false }),
      add('ELLIPSE', { center: [0, 0, 0], major: [10, 0, 0], ratio: 0, normal: Z }),
      add('HATCH', { loops: [{ vertices: [[0, 0, 0], [10, 0, 0], [20, 0, 0]] }], pattern: 'SOLID', scale: 1, angle: 0, origin: [0, 0, 0] }),
    ]
    const ws = checkEntities(doc, ids, noKernel)
    expect(rules(ws)).toEqual(ids.map((id) => `${id}:degenerate`))
    expect(ws[4].message).toContain('encloses no area')
  })

  it('sólidos: vacío tras una booleana, sin volumen, y el veredicto del núcleo exacto cuando lo hay', () => {
    const { doc, add } = drawing()
    const swallowed = add('SOLID3D', { op: 'SUBTRACT', operands: [box([0, 0, 0], 10), box([-5, -5, -5], 20)] })
    const apart = add('SOLID3D', { op: 'INTERSECT', operands: [box([0, 0, 0], 10), box([50, 0, 0], 10)] })
    const flat = add('SOLID3D', box([100, 0, 0], 10, 10, 0))
    expect(rules(checkEntities(doc, [swallowed, apart, flat], noKernel))).toEqual([`${swallowed}:empty_solid`, `${apart}:empty_solid`, `${flat}:empty_solid`])
    const ok = add('SOLID3D', box([200, 0, 0], 10))
    const failed = checkEntities(doc, [ok], { kernel: () => ({ ok: false, message: 'BRepAlgoAPI failed' }) })
    expect(failed[0]).toMatchObject({ rule: 'invalid_solid' })
    expect(failed[0].message).toContain('BRepAlgoAPI failed')
    expect(rules(checkEntities(doc, [ok], { kernel: () => ({ ok: true, volume: 0 }) }))).toEqual([`${ok}:empty_solid`])
    expect(checkEntities(doc, [ok], { kernel: () => ({ ok: true, volume: 1000 }) })).toEqual([])
  })

  it('malla abierta: le falta una cara al cubo', () => {
    const v: Vec3[] = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]]
    const faces = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]
    const closed: MeshProps = { vertices: v, faces }
    expect(meshOpenness(closed)).toBeLessThan(1e-9)
    expect(meshOpenness({ vertices: v, faces: faces.slice(1) })).toBeGreaterThan(0.1)
    expect(meshOpenness({ vertices: [], faces: [] })).toBe(1)
  })

  it('texto de altura 0 y objetos en capas apagadas o congeladas', () => {
    const { doc, add, layer } = drawing()
    const text = add('TEXT', { position: [0, 0, 0], text: 'NOTE', height: 0, rotation: 0, justify: 'left', normal: Z })
    const off = add('LINE', { start: [0, 0, 0], end: [10, 0, 0] }, layer('Construction', { visible: false }))
    const frozen = add('LINE', { start: [0, 5, 0], end: [10, 5, 0] }, layer('Old', { frozen: true }))
    const ws = checkEntities(doc, [text, off, frozen], noKernel)
    expect(rules(ws)).toEqual([`${text}:zero_text`, `${off}:hidden_layer`, `${frozen}:hidden_layer`])
    expect(ws[1].message).toBe('is on layer Construction, which is off: it is not shown')
    expect(ws[2].message).toContain('frozen')
  })
})

describe('checks: duplicados y escala', () => {
  it('duplicado exacto (con ruido de redondeo): el par se informa una vez', () => {
    const { doc, add } = drawing()
    const a = add('CIRCLE', { center: [50, 50, 0], radius: 10, normal: Z })
    const b = add('CIRCLE', { center: [50, 50 + 1e-9, 0], radius: 10, normal: Z })
    add('CIRCLE', { center: [80, 50, 0], radius: 10, normal: Z })
    expect(rules(checkEntities(doc, [b]))).toEqual([`${b}:duplicate`])
    expect(checkEntities(doc, [b])[0].message).toContain(`duplicate of ${a}`)
    expect(rules(checkEntities(doc, [a, b]))).toEqual([`${a}:duplicate`])
  })

  it('los duplicados se buscan en el mismo espacio: modelo y papel no se mezclan', () => {
    const { doc, add } = drawing()
    const props = { start: [0, 0, 0], end: [10, 0, 0] }
    add('LINE', props)
    const line = { type: 'LINE', layer: '0', props } as never
    const [p1, p2] = doc.addLayout('Sheet', undefined, [line, line]).entities.map((e) => e.id)
    expect(rules(checkEntities(doc, [p2]))).toEqual([`${p2}:duplicate`])
    expect(checkEntities(doc, [p2])[0].message).toContain(`duplicate of ${p1}`)
  })

  it('fuera de escala: mucho más grande o muy lejos de lo que ya había', () => {
    const { doc, add } = drawing()
    add('RECTANGLE', { corner: [0, 0, 0], width: 100, height: 60 })
    const huge = add('CIRCLE', { center: [0, 0, 0], radius: 50000, normal: Z })
    const far = add('CIRCLE', { center: [100000, 0, 0], radius: 5, normal: Z })
    const fine = add('CIRCLE', { center: [500, 0, 0], radius: 40, normal: Z })
    const ws = checkEntities(doc, [huge, far, fine])
    expect(rules(ws)).toEqual([`${huge}:scale`, `${far}:scale`])
    expect(ws[0].message).toContain('times the size of the rest')
    expect(ws[1].message).toContain('far from the rest')
  })

  it('escala chequeando todo: cada objeto contra el resto; sin referencia, contra el origen; las rectas infinitas no cuentan', () => {
    const { doc, add } = drawing()
    const a = add('CIRCLE', { center: [0, 0, 0], radius: 5, normal: Z })
    const b = add('CIRCLE', { center: [20, 0, 0], radius: 5, normal: Z })
    const stray = add('CIRCLE', { center: [0, 90000, 0], radius: 5, normal: Z })
    const xline = add('LINE', { start: [0, 0, 0], end: [1, 1, 0], extend: 'both' })
    expect(rules(checkEntities(doc, currentSpaceIds(doc)))).toEqual([`${stray}:scale`])
    expect(currentSpaceIds(doc)).toEqual([a, b, stray, xline])
    const alone = drawing()
    const lost = alone.add('POINT', { position: [2e7, 0, 0] })
    expect(rules(checkEntities(alone.doc, [lost]))).toEqual([`${lost}:scale`])
    const near = drawing()
    expect(checkEntities(near.doc, [near.add('POINT', { position: [1e5, 0, 0] })])).toEqual([])
  })

  it('ids inexistentes se ignoran; las líneas de advertencia tienen tope', () => {
    const { doc } = drawing()
    expect(checkEntities(doc, ['nope'])).toEqual([])
    const ws = Array.from({ length: 25 }, (_, i): GeometryWarning => ({ id: `e${i}`, type: 'LINE', rule: 'degenerate', message: 'has zero length' }))
    const lines = warningLines(ws)
    expect(lines).toHaveLength(21)
    expect(lines[0]).toBe('e0 LINE has zero length')
    expect(lines[20]).toContain('5 more')
    expect(warningLines(ws.slice(0, 2))).toHaveLength(2)
  })
})

describe('measure', () => {
  it('largo, área, superficie y volumen por objeto, y los totales', () => {
    const { doc, add } = drawing()
    const line = add('LINE', { start: [0, 0, 0], end: [30, 40, 0] })
    const circle = add('CIRCLE', { center: [0, 0, 0], radius: 10, normal: Z })
    const solid = add('SOLID3D', box([0, 0, 0], 10, 20, 30))
    const t = measureText(doc, [line, circle, solid, 'nope']).split('\n')
    expect(t[0]).toBe(`${line} LINE | box 0,0,0 .. 30,40,0 (size 30 × 40 × 0) | length 50`)
    expect(t[1]).toContain(`length ${Number((20 * Math.PI).toFixed(4))} | area ${Number((100 * Math.PI).toFixed(4))}`)
    expect(t[2]).toBe(`${solid} SOLID3D | box 0,0,0 .. 10,20,30 (size 10 × 20 × 30) | surface 2200 | volume 6000`)
    expect(t[3]).toBe('nope: not found')
    expect(t[4]).toMatch(/^Total of 3 objects: box -10,-10,0 \.\. 30,40,30 \| length [\d.]+ \| area [\d.]+ \| volume 6000$/)
  })

  it('el volumen de una booleana sin núcleo sale de la malla y se marca; rectas infinitas y sin ids', () => {
    const { doc, add } = drawing()
    const cut = add('SOLID3D', { op: 'SUBTRACT', operands: [box([0, 0, 0], 10), box([5, 5, 5], 10)] })
    expect(measureText(doc, [cut])).toContain('volume ≈875 (from its mesh)')
    const xline = add('LINE', { start: [0, 0, 0], end: [1, 0, 0], extend: 'both' })
    expect(measureText(doc, [xline])).toBe(`${xline} LINE | infinite (construction line or ray)`)
    expect(measureText(doc, [])).toBe('No ids given.')
  })

  it('medidas sueltas: largo, área y volumen (null cuando no aplica)', () => {
    const { doc, add } = drawing()
    const rect = doc.getEntity(add('RECTANGLE', { corner: [0, 0, 0], width: 20, height: 10 }))!
    const solid = doc.getEntity(add('SOLID3D', box([0, 0, 0], 2)))!
    const point = doc.getEntity(add('POINT', { position: [0, 0, 0] }))!
    expect([lengthOf(rect), areaOf(rect), volumeOf(rect)]).toEqual([60, 200, null])
    expect([lengthOf(point), areaOf(point), volumeOf(solid)]).toEqual([null, null, 8])
  })
})
