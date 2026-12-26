import { describe, expect, it } from 'vitest'
import '../../render/csg'
import { DocumentModel } from '../document/DocumentModel'
import type { PartRecipe, SolidProps } from '../document/types'
import { solidThreads } from '../thread/geometry'
import { drill, holeFor, holeKinds, type HoleKind } from './hole'
import { SeatFinder } from './seat'
import { fastenerSet } from './stack'
import { COUNTERBORE, counterboreDepth, METRIC, SOCKET } from './tables'

const plate = (z: number): SolidProps => ({ op: 'BOX', origin: [-40, -40, 0], width: 80, depth: 80, height: z })
/** Agujerea una placa y mira qué encuentra después una pieza en ese lugar. */
function drilled(r: PartRecipe, wall: number, kind: HoleKind, match = true) {
  const doc = DocumentModel.createDefault()
  const e = doc.addEntity({ type: 'SOLID3D', layer: '0', props: plate(wall) })
  const face = new SeatFinder(doc).onRay([10, 5, 200], [0, 0, -1], false)!
  expect(face).toMatchObject({ kind: 'face', solid: e.id })
  expect(face.depth).toBeCloseTo(wall, 6)
  const plan = holeFor(r, face, 1, kind, match)!
  ;(e as { props: SolidProps }).props = drill(e.props as SolidProps, plan)
  doc.touch()
  return { plan, props: e.props as SolidProps, found: new SeatFinder(doc).onRay([10.2, 5, 200], [0, 0, -1], false)! }
}
const round = (v: number | undefined): number => Math.round(v! * 1000) / 1000

describe('El agujero de un tornillo donde la cara no lo tiene', () => {
  it('el alojamiento tapa la cabeza de cualquier Allen', () => {
    for (const d of METRIC) {
      expect(COUNTERBORE[d]).toBeGreaterThan(SOCKET[d].dk)
      expect(counterboreDepth(d)).toBeGreaterThan(d)
    }
  })
  it('hexagonal: de paso, con juego normal', () => {
    const { plan, found, props } = drilled({ family: 'ISO4017', size: 'M8', length: 40 }, 20, 'Through')
    expect(props).toMatchObject({ op: 'SUBTRACT', operands: [{ op: 'BOX' }, { op: 'CYLINDER', radius: 4.5 }] })
    expect([found.kind, round(found.d), round(found.depth), found.blind, round(found.at[2])]).toEqual(['hole', 9, 20, false, 20])
    // Lo que se previó es lo que quedó.
    expect([round(plan.seat.d), round(plan.seat.depth), round(plan.seat.at[2])]).toEqual([9, 20, 20])
    expect(fastenerSet(plan.recipe, plan.seat, 1, true).map((p) => p.recipe.length ?? p.recipe.family)).toEqual([35, 'ISO7089', 'ISO7089', 'ISO4032'])
  })
  it('Allen cilíndrico: con alojamiento, y el fresado con su cono', () => {
    const allen = drilled({ family: 'ISO4762', size: 'M8', length: 30 }, 20, 'Through')
    expect([round(allen.found.d), round(allen.found.at[2]), round(allen.found.recess)]).toEqual([9, 11.4, 15])
    expect([round(allen.plan.seat.at[2]), round(allen.plan.seat.depth)]).toEqual([11.4, 11.4])
    const flat = drilled({ family: 'ISO10642', size: 'M8', length: 30 }, 20, 'Through')
    expect([round(flat.found.d), round(flat.found.at[2])]).toEqual([9, 20])
    // En una chapa fina no queda pared para el alojamiento: la cabeza va arriba.
    expect(drilled({ family: 'ISO4762', size: 'M8', length: 30 }, 6, 'Through').plan.seat.recess).toBeUndefined()
  })
  it('roscado: ciego si sobra material, y el tornillo no toca el fondo', () => {
    const { plan, found, props } = drilled({ family: 'ISO4762', size: 'M8', length: 60 }, 40, 'Tapped')
    expect(plan.recipe.length).toBe(16)
    expect([found.thread, found.blind, round(found.depth)]).toEqual(['M8', true, 19.75])
    expect(solidThreads(props)[0].info).toMatchObject({ designation: 'M8', internal: true })
    expect(fastenerSet(plan.recipe, plan.seat, 1, false)).toHaveLength(2)
    const thin = drilled({ family: 'ISO4762', size: 'M8', length: 60 }, 12, 'Tapped')
    expect([thin.found.blind, round(thin.found.depth)]).toEqual([false, 12])
  })
  it('prisionero: siempre roscado, con el largo elegido', () => {
    expect(holeKinds({ family: 'ISO4026', size: 'M8' })).toEqual(['None', 'Tapped'])
    expect(holeKinds({ family: 'ISO4032', size: 'M8' })).toEqual(['None'])
    const { plan, found } = drilled({ family: 'ISO4026', size: 'M8', length: 12 }, 40, 'Tapped')
    expect([plan.recipe.length, round(found.at[2])]).toEqual([12, 20 + 20])
  })
  it('un punto tecleado encuentra su cara, también de costado', () => {
    const doc = DocumentModel.createDefault()
    doc.addEntity({ type: 'SOLID3D', layer: '0', props: plate(20) })
    const find = new SeatFinder(doc)
    expect(find.faceAt([10, 5, 20], [0, 0, 1])).toMatchObject({ kind: 'face', n: [0, 0, 1] })
    const wall = find.faceAt([40, 5, 10], [0, 0, 1])!
    expect(wall.n[0]).toBeCloseTo(1, 6)
    expect(wall.depth).toBeCloseTo(80, 6)
    expect(find.faceAt([10, 5, 30], [0, 0, 1])).toBeNull()
  })
})
