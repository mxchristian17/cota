import { describe, expect, it } from 'vitest'
import '../csg'
import { DocumentModel } from '../../core/document/DocumentModel'
import type { SolidEntity, SolidProps } from '../../core/document/types'
import { mapFaces, paintFaces, type FacePick } from '../../core/editing/faceLooks'
import { rotateEntityInput } from '../../core/editing/array'
import { solidTopology } from '../../core/editing/topology'
import { startMapping, type Mapping, type MappingKind } from '../../core/materials/mapping'
import type { Vec3 } from '../../core/math'
import { buildScene, isLaid, laidParts } from './convert'
import type { Shape } from './types'

const BOX: SolidProps = { op: 'BOX', origin: [0, 0, 0], width: 100, depth: 60, height: 40 }
const ROD: SolidProps = { op: 'CYLINDER', base: [0, 0, 0], axis: [0, 0, 1], radius: 20, height: 100, segments: 64 }
const TOP: FacePick = { at: [50, 30, 40], n: [0, 0, 1] }
/** Textura de 200 × 100 mm. */
const MAT = { id: 'A', name: 'A', mapWidth: 200, mapHeight: 100, maps: { color: { proc: 'checker', seed: 1 } } } as never

function shapesOf(props: SolidProps, turn = 0): Shape[] {
  const doc = DocumentModel.createDefault()
  doc.setMaterials([MAT, { ...(MAT as object), id: 'B', name: 'B' } as never])
  const e = doc.addEntity({ type: 'SOLID3D', layer: doc.layers[0].id, props: structuredClone(props) })
  e.material = 'A'
  if (turn) e.props = rotateEntityInput(e, [7, 3, 0], turn).props as SolidProps
  return buildScene(doc).parts.map((p) => p.shape)
}
const start = (kind: MappingKind, props: SolidProps, more: Partial<Mapping> = {}): Mapping => ({ ...startMapping(kind, { points: solidTopology(props)!.verts }), ...more })

interface Tri {
  uv: [number, number][]
  /** Área en la textura, positiva si se lee derecha mirada desde afuera. */
  area: number
  size: number
  n: Vec3
}
function tris(s: Shape): Tri[] {
  const out: Tri[] = []
  for (let t = 0; t < s.index.length; t += 3) {
    const v = [0, 1, 2].map((k) => s.index[t + k])
    const p = v.map((i) => [s.position[3 * i], s.position[3 * i + 1], s.position[3 * i + 2]])
    const uv = v.map((i): [number, number] => [s.uv[2 * i], s.uv[2 * i + 1]])
    const [a, b] = [p[1].map((x, k) => x - p[0][k]), p[2].map((x, k) => x - p[0][k])]
    const c = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
    const n = [0, 1, 2].map((k) => (s.normal[3 * v[0] + k] + s.normal[3 * v[1] + k] + s.normal[3 * v[2] + k]) / 3) as Vec3
    const out3 = Math.sign(c[0] * n[0] + c[1] * n[1] + c[2] * n[2])
    out.push({ uv, n, size: Math.hypot(...c) / 2, area: (out3 * ((uv[1][0] - uv[0][0]) * (uv[2][1] - uv[0][1]) - (uv[1][1] - uv[0][1]) * (uv[2][0] - uv[0][0]))) / 2 })
  }
  return out.filter((t) => t.size > 1e-9)
}
const span = (list: Tri[], k: 0 | 1): [number, number] => {
  const v = list.flatMap((t) => t.uv.map((p) => p[k]))
  return [Math.min(...v), Math.max(...v)]
}
const close = (a: number[], b: number[], digits = 5) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], digits))

describe('mapeo elegido', () => {
  it('caja: cada lado en tamaño real y sin espejar', () => {
    const list = tris(shapesOf({ ...BOX, mapping: start('box', BOX) })[0])
    for (const t of list) expect(t.area).toBeCloseTo(t.size, 8)
    close(span(list.filter((t) => t.n[1] > 0.9), 0), [0, 0.1])
    close(span(list.filter((t) => t.n[1] > 0.9), 1), [0, 0.06])
  })

  it('con copias, la imagen entra justo esas veces', () => {
    const list = tris(shapesOf({ ...BOX, mapping: start('box', BOX, { copies: [2, 1] }) })[0]).filter((t) => t.n[1] > 0.9)
    // 2 copias de 200 mm y una de 100: así se guardan, y el material las lleva a [0, 2] × [0, 1].
    close(span(list, 0), [0, 0.4])
    close(span(list, 1), [0, 0.1])
  })

  it('cilindro: da la vuelta, empalma y las puntas van planas; se lee derecho', () => {
    const list = tris(shapesOf({ ...ROD, mapping: start('cylinder', ROD, { copies: [3, 1] }) })[0])
    expect(Math.min(...list.map((t) => t.area))).toBeGreaterThan(0)
    const side = list.filter((t) => Math.abs(t.n[1]) < 0.5)
    const [a, b] = span(side, 0)
    expect(b - a).toBeGreaterThanOrEqual(0.6 - 1e-5)
    expect(b - a).toBeLessThan(0.63)
    close(span(side, 1), [0, 0.1])
    // En tamaño real mide lo que mide.
    const real = tris(shapesOf({ ...ROD, mapping: start('cylinder', ROD) })[0]).filter((t) => Math.abs(t.n[1]) < 0.5)
    expect(real.reduce((s, t) => s + t.area, 0)).toBeCloseTo(2 * Math.PI * 0.02 * 0.1, 5)
  })

  it('esfera, bolsa y anillos sobre una caja: se parten las caras grandes y ninguna se lee al revés', () => {
    for (const kind of ['sphere', 'shrink'] as const) {
      const list = tris(shapesOf({ ...BOX, mapping: start(kind, BOX, { copies: [1, 1] }) })[0])
      expect(list.length).toBeGreaterThan(200)
      // El único polo de la bolsa queda abajo: ahí se junta todo.
      expect(list.filter((t) => t.area < -1e-9 && !(kind === 'shrink' && t.n[1] < -0.9))).toHaveLength(0)
    }
    const rings = tris(shapesOf({ ...BOX, mapping: start('polar', BOX) })[0]).filter((t) => t.n[1] > 0.9)
    expect(rings.filter((t) => t.area < -1e-9)).toHaveLength(0)
    // V es la distancia al centro: hasta la esquina.
    expect(span(rings, 1)[1]).toBeCloseTo(Math.hypot(0.05, 0.03), 4)
  })

  it('una copia por cara: cada una lleva la imagen entera', () => {
    const list = tris(shapesOf({ ...BOX, mapping: { kind: 'face' } })[0])
    for (const n of [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, 0, -1]]) {
      const face = list.filter((t) => t.n[0] * n[0] + t.n[1] * n[1] + t.n[2] * n[2] > 0.9)
      close([...span(face, 0), ...span(face, 1)], [0, 0.2, 0, 0.1])
    }
  })

  it('sólo en una cara, girado; las otras siguen como estaban', () => {
    const plain = tris(shapesOf(BOX)[0])
    const list = tris(shapesOf(mapFaces(BOX, [TOP], { kind: 'auto', rotation: 90 }))[0])
    const size = (l: Tri[], up: boolean): number[] => {
      const f = l.filter((t) => t.n[1] > 0.9 === up)
      return [span(f, 0)[1] - span(f, 0)[0], span(f, 1)[1] - span(f, 1)[0]]
    }
    close(size(plain, true), [0.1, 0.06])
    close(size(list, true), [0.06, 0.1])
    close(size(list, false), size(plain, false))
  })

  it('una pieza girada con su mapeo da la misma forma; cortada, sus caras lo conservan', () => {
    const p: SolidProps = { ...BOX, mapping: start('planar', BOX, { copies: [1, 1] }) }
    const [a, b] = [shapesOf(p)[0], shapesOf(p, Math.PI / 2)[0]]
    const top = (s: Shape) => tris(s).filter((t) => t.n[1] > 0.9)
    close([...span(top(b), 0), ...span(top(b), 1)], [...span(top(a), 0), ...span(top(a), 1)], 4)
    const cut: SolidProps = { op: 'SUBTRACT', operands: [p, { op: 'CYLINDER', base: [50, 30, -5], axis: [0, 0, 1], radius: 10, height: 60, segments: 48 }] }
    close([...span(top(shapesOf(cut)[0]), 0), ...span(top(shapesOf(cut)[0]), 1)], [0, 0.2, 0, 0.1])
  })

  it('con dos materiales, cada uno con su medida; en la escena, en unidades del dibujo', () => {
    const p = paintFaces({ ...BOX, mapping: start('box', BOX) }, [TOP], 'B')
    expect(shapesOf(p)).toHaveLength(2)
    const e = { id: 'x', type: 'SOLID3D', layer: '0', material: 'A', props: p } as SolidEntity
    const parts = laidParts(e, 0.001, [10, 0, 0], [], new Map([['A', MAT], ['B', { ...(MAT as object), id: 'B' } as never]]))
    expect(parts.map((x) => x.material)).toEqual(['A', 'B'])
    const [xs, us] = [[...parts[1].pos].filter((_, i) => i % 3 === 0), [...parts[1].uv].filter((_, i) => i % 2 === 0)]
    close([Math.min(...xs), Math.max(...xs), Math.min(...us), Math.max(...us)], [-10, 90, 0, 100], 3)
    expect([isLaid(e), isLaid({ ...e, props: BOX })]).toEqual([true, false])
    expect(laidParts({ ...e, props: BOX }, 0.001, [0, 0, 0], [], new Map())).toHaveLength(1)
  })
})
