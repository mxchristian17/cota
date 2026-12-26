import { describe, expect, it } from 'vitest'
import { DocumentModel } from '../../core/document/DocumentModel'
import type { SolidProps } from '../../core/document/types'
import { paintFaces } from '../../core/editing/faceLooks'
import { buildScene } from './convert'
import type { RenderPart } from './types'

const SHAFT: SolidProps = { op: 'CYLINDER', base: [0, 0, 0], axis: [0, 0, 1], radius: 20, height: 100 } as SolidProps
const TOP = { at: [3, 4, 100] as [number, number, number], n: [0, 0, 1] as [number, number, number] }

function docOf(props: SolidProps): DocumentModel {
  const d = DocumentModel.createDefault()
  d.setMaterials([{ id: 'S', name: 'Steel', finish: 'turned' }, { id: 'B', name: 'Brass', color: '#ffcc66' }])
  d.addEntity({ type: 'SOLID3D', layer: d.layers[0].id, props })
  d.entities[0].material = 'S'
  return d
}
const area = ({ shape: s }: RenderPart): number => {
  let sum = 0
  for (let i = 0; i < s.index.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => [0, 1, 2].map((x) => s.position[3 * s.index[i + k] + x]))
    const [u, v] = [b.map((x, k) => x - a[k]), c.map((x, k) => x - a[k])]
    sum += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2
  }
  return sum
}

describe('una pieza con materiales por cara', () => {
  it('se arma una vez por material, en el mismo lugar y sin perder superficie', () => {
    const [whole] = buildScene(docOf(SHAFT)).parts
    const s = buildScene(docOf(paintFaces(SHAFT, [TOP], 'B')))
    expect(s.parts.map((p) => p.material)).toEqual(['S', 'B'])
    expect(s.parts[0].offset).toEqual(s.parts[1].offset)
    expect(new Set(s.parts.map((p) => p.id)).size).toBe(1)
    expect(area(s.parts[1])).toBeCloseTo(Math.PI * 0.02 ** 2, 4)
    expect(area(s.parts[0]) + area(s.parts[1])).toBeCloseTo(area(whole), 6)
  })

  it('los filos redondeados se hacen con la pieza entera: la junta no se abre', () => {
    const [body, cap] = buildScene(docOf(paintFaces(SHAFT, [TOP], 'B')), 1).parts
    // El borde de la tapa se encuentra con el del cuerpo, punto por punto.
    const rim = (p: RenderPart) => new Set([...p.shape.index].map((v) => [0, 1, 2].map((a) => Math.round(p.shape.position[3 * v + a] * 1e6)).join()))
    const [a, b] = [rim(body), rim(cap)]
    expect([...b].filter((k) => a.has(k)).length).toBe(32)
  })

  it('un material que ya no está no deja un agujero', () => {
    const s = buildScene(docOf(paintFaces(SHAFT, [TOP], 'gone')))
    expect(s.parts.map((p) => p.material)).toEqual(['S'])
  })
})
