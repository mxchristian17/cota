import { beforeEach, describe, expect, it } from 'vitest'
import '../../render/csg'
import { DocumentModel } from '../document/DocumentModel'
import type { SolidEntity, SolidProps } from '../document/types'
import { faceMaterials, similarFaces, faceAt, type FacePick } from '../editing/faceLooks'
import { solidTopology } from '../editing/topology'
import { assignMaterial, clearFaces, describeSelection, editParam, makeUnique } from './assign'

const BOX: SolidProps = { op: 'BOX', origin: [0, 0, 0], width: 100, depth: 60, height: 40 }
const TOP: FacePick = { at: [50, 30, 40], n: [0, 0, 1] }
const SIDE: FacePick = { at: [100, 30, 20], n: [1, 0, 0] }

let doc: DocumentModel
let a: SolidEntity
let b: SolidEntity
beforeEach(() => {
  doc = DocumentModel.createDefault()
  doc.setMaterials([{ id: 'S', name: 'Steel', color: '#888888' }, { id: 'B', name: 'Brass', color: '#ffcc66' }])
  for (const x of [0, 200]) doc.addEntity({ type: 'SOLID3D', layer: doc.layers[0].id, props: { ...BOX, origin: [x, 0, 0] } })
  ;[a, b] = doc.entities as SolidEntity[]
  a.material = b.material = 'S'
})
const looks = (e: SolidEntity) => [...faceMaterials(e.props).values()].sort()
const top = () => ({ entity: a, faces: [TOP] })
const color = (id: string) => doc.materials.find((m) => m.id === id)?.color

describe('materiales en las caras elegidas', () => {
  it('se asigna a la cara, no a la pieza, y se vuelve al de la pieza', () => {
    expect(assignMaterial(doc, [top()], 'B')).toBe(1)
    expect([a.material, looks(a), looks(b)]).toEqual(['S', ['B'], []])
    expect(describeSelection(doc, [top()])).toMatchObject({ count: 1, faces: true, bare: false, others: 0, rest: false })
    expect(describeSelection(doc, [a]).painted).toBe(1)
    expect(assignMaterial(doc, [top()], 'B')).toBe(0)
    assignMaterial(doc, [top()], null)
    expect(looks(a)).toEqual([])
  })

  it('editar una cara que muestra el material de la pieza le hace uno propio: ni la pieza ni las otras cambian', () => {
    const d = describeSelection(doc, [{ entity: a, faces: [TOP, SIDE] }])
    expect([d.count, d.bare, d.others, d.rest, d.value('color')]).toEqual([2, true, 0, false, '#888888'])
    editParam(doc, [{ entity: a, faces: [TOP, SIDE] }], 'color', '#ff0000')
    const own = looks(a)
    expect(own[0]).toBe(own[1])
    expect([color(own[0]), color('S')]).toEqual(['#ff0000', '#888888'])
    // Seguir arrastrando el valor no hace otro material por cada paso.
    const n = doc.materials.length
    editParam(doc, [top()], 'color', '#00ff00')
    expect(doc.materials).toHaveLength(n)
    expect(color(own[0])).toBe('#00ff00')
  })

  it('avisa cuando otras caras u otras piezas usan el mismo, y lo separa', () => {
    assignMaterial(doc, [{ entity: a, faces: [TOP, SIDE] }], 'B')
    expect(describeSelection(doc, [top()])).toMatchObject({ rest: true, others: 0 })
    assignMaterial(doc, [{ entity: b, faces: [{ at: [250, 30, 40], n: [0, 0, 1] }] }], 'B')
    expect(describeSelection(doc, [top()])).toMatchObject({ rest: true, others: 1 })
    expect(makeUnique(doc, [top()])).toBe(1)
    expect(describeSelection(doc, [top()])).toMatchObject({ rest: false, others: 0 })
    expect(looks(b)).toEqual(['B'])
    expect(new Set(looks(a)).size).toBe(2)
  })

  it('darle un material a la pieza entera no pisa sus caras; se pueden borrar todas juntas', () => {
    assignMaterial(doc, [top()], 'B')
    assignMaterial(doc, [a], null)
    expect(looks(a)).toEqual(['B'])
    expect(clearFaces(doc, [a, b])).toBe(1)
    expect(looks(a)).toEqual([])
  })
})

describe('caras parecidas', () => {
  const cut = (x: number, radius: number, height: number): SolidProps => ({ op: 'CYLINDER', base: [x, 30, 41 - height], axis: [0, 0, 1], radius, height }) as SolidProps
  it('los agujeros del mismo radio, pasantes o no, y no el eje de ese radio', () => {
    const boss = { op: 'CYLINDER', base: [90, 30, 39], axis: [0, 0, 1], radius: 5, height: 20 } as SolidProps
    const p: SolidProps = { op: 'UNION', operands: [{ op: 'SUBTRACT', operands: [BOX, cut(15, 5, 60), cut(35, 5, 21), cut(60, 8, 60)] }, boss] }
    const topo = solidTopology(p)!
    const at = (x: number, z: number, side: 1 | -1, r = 5): number => faceAt(topo, [x + r * -side, 30, z], [side, 0, 0])
    const holes = similarFaces(topo, [at(15, 30, 1)])
    expect(holes.sort()).toEqual([at(15, 30, 1), at(35, 30, 1)].sort())
    expect(holes).not.toContain(at(60, 30, 1, 8))
    expect(holes).not.toContain(at(90, 50, -1))
  })
  it('en una caja, la opuesta', () => {
    const topo = solidTopology(BOX)!
    expect(similarFaces(topo, [faceAt(topo, TOP.at, TOP.n)])).toHaveLength(2)
  })
})
