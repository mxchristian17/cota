import { describe, expect, it } from 'vitest'
import '../../render/csg'
import { DocumentModel } from '../document/DocumentModel'
import type { SolidProps } from '../document/types'
import type { Vec3 } from '../math'
import { faceAt, faceMaterials, facePoints, paintFaces } from './faceLooks'
import { activeSolid } from './solidActive'
import { deleteOperation } from './solidHistory'
import { setParam } from './solidParams'
import { solidTopology } from './topology'
import { translateSolid } from './solid'
import { rotateEntityInput } from './array'
import { mirrorSolid } from './transform'

const BOX: SolidProps = { op: 'BOX', origin: [0, 0, 0], width: 100, depth: 60, height: 40 }
const CUT = (x: number, r = 10): SolidProps => ({ op: 'CYLINDER', base: [x, 30, -5], axis: [0, 0, 1], radius: r, height: 60 }) as SolidProps
const UP: Vec3 = [0, 0, 1]
const top = { at: [90, 5, 40] as Vec3, n: UP }
const side = { at: [100, 30, 20] as Vec3, n: [1, 0, 0] as Vec3 }

/** Qué material se ve en un punto. */
function seen(p: SolidProps, at: Vec3, n: Vec3): string | null {
  const topo = solidTopology(p)!
  return faceMaterials(p).get(faceAt(topo, at, n)) ?? null
}

describe('material por cara', () => {
  it('pinta sólo esa cara, y pintar no cambia la forma que se calcula', () => {
    const p = paintFaces(BOX, [top], 'M1')
    expect([seen(p, top.at, UP), seen(p, side.at, side.n), seen(p, [50, 30, 0], [0, 0, -1])]).toEqual(['M1', null, null])
    expect(JSON.stringify(activeSolid(p))).toBe(JSON.stringify(BOX))
    // Otra vez lo mismo no es un cambio; quitarlo deja la pieza como estaba.
    expect(paintFaces(p, [top], 'M1')).toBe(p)
    expect(paintFaces(p, [top], null)).toEqual(BOX)
    expect(BOX).not.toHaveProperty('looks')
  })

  it('sigue a la cara cuando cambian las medidas', () => {
    const p = paintFaces(paintFaces(BOX, [top], 'M1'), [side], 'M2')
    const r = setParam(p, 'height', 15)
    if (!r.ok) throw new Error(r.error)
    expect([seen(r.props, [50, 30, 15], UP), seen(r.props, [100, 30, 7], [1, 0, 0]), seen(r.props, [0, 30, 7], [-1, 0, 0])]).toEqual(['M1', 'M2', null])
    const w = setParam(r.props, 'width', 300)
    if (!w.ok) throw new Error(w.error)
    expect(seen(w.props, [300, 30, 7], [1, 0, 0])).toBe('M2')
  })

  it('un corte posterior la parte y las dos partes la conservan; lo que corta una herramienta pintada, lleva lo suyo', () => {
    const slot: SolidProps = { op: 'BOX', origin: [40, -10, 20], width: 20, depth: 100, height: 40 }
    const bottomOfSlot = { at: [50, 30, 20] as Vec3, n: [0, 0, -1] as Vec3 }
    const cut: SolidProps = { op: 'SUBTRACT', operands: [paintFaces(BOX, [top], 'M1'), paintFaces(slot, [bottomOfSlot], 'M3')] }
    expect([seen(cut, [20, 30, 40], UP), seen(cut, [80, 30, 40], UP)]).toEqual(['M1', 'M1'])
    expect([seen(cut, [50, 30, 20], UP), seen(cut, [40, 30, 30], [1, 0, 0])]).toEqual(['M3', null])
    // Pintar una parte no toca a la otra.
    const one = paintFaces(cut, [{ at: [20, 30, 40], n: UP }], 'M4')
    expect([seen(one, [20, 30, 40], UP), seen(one, [80, 30, 40], UP)]).toEqual(['M4', 'M1'])
    // Sacarle el material a una cara que venía pintada de antes la deja con el de la pieza, y volver atrás lo recupera.
    const none = paintFaces(cut, [{ at: [20, 30, 40], n: UP }], null)
    expect([seen(none, [20, 30, 40], UP), seen(none, [80, 30, 40], UP)]).toEqual([null, 'M1'])
  })

  it('sigue a un agujero que se corre, aunque haya otro igual al lado', () => {
    const holes: SolidProps = { op: 'SUBTRACT', operands: [BOX, CUT(25), CUT(75)] }
    const p = paintFaces(holes, [{ at: [35, 30, 20], n: [-1, 0, 0] }], 'M1')
    expect([seen(p, [35, 30, 20], [-1, 0, 0]), seen(p, [85, 30, 20], [-1, 0, 0])]).toEqual(['M1', null])
    const r = setParam(p, '1.base.x', 45)
    if (!r.ok) throw new Error(r.error)
    expect([seen(r.props, [55, 30, 20], [-1, 0, 0]), seen(r.props, [85, 30, 20], [-1, 0, 0])]).toEqual(['M1', null])
    const d = setParam(p, '1.radius', 4)
    if (!d.ok) throw new Error(d.error)
    expect(seen(d.props, [29, 30, 20], [-1, 0, 0])).toBe('M1')
  })

  it('viaja con la pieza al moverla, girarla y espejarla', () => {
    const p = paintFaces(BOX, [side], 'M1')
    const moved = structuredClone(p)
    translateSolid(moved, 1000, -500, 25)
    expect(seen(moved, [1100, -470, 45], [1, 0, 0])).toBe('M1')
    const mirrored = structuredClone(p)
    mirrorSolid(mirrored, { p: [0, 0, 0], d: [0, 1] })
    expect(seen(mirrored, [-100, 30, 20], [-1, 0, 0])).toBe('M1')
    const turned = rotateEntityInput({ id: 'a', type: 'SOLID3D', layer: '0', props: structuredClone(p) }, [0, 0, 0], Math.PI / 2).props as SolidProps
    expect([seen(turned, [-30, 100, 20], [0, 1, 0]), seen(turned, [-60, 50, 20], [-1, 0, 0])]).toEqual(['M1', null])
  })

  it('borrar la última operación le pasa lo pintado al sólido que queda', () => {
    const cut: SolidProps = { op: 'SUBTRACT', operands: [paintFaces(BOX, [side], 'M2'), CUT(50)] }
    const r = deleteOperation(paintFaces(cut, [top], 'M1'), '')
    if (!r.ok) throw new Error(r.error)
    expect(r.props.op).toBe('BOX')
    expect([seen(r.props, top.at, UP), seen(r.props, side.at, side.n)]).toEqual(['M1', 'M2'])
  })

  it('cada cara tiene su punto, sobre ella y mirando afuera', () => {
    const topo = solidTopology({ op: 'SUBTRACT', operands: [BOX, CUT(50)] })!
    facePoints(topo).forEach(({ at, n }, f) => expect(faceAt(topo, at, n)).toBe(f))
  })

  it('un archivo con el material borrado suelta esa cara', () => {
    const doc = DocumentModel.createDefault()
    doc.setMaterials([{ id: 'M1', name: 'Steel' }])
    doc.addEntity({ type: 'SOLID3D', layer: doc.layers[0].id, props: paintFaces(paintFaces(BOX, [top], 'M1'), [side], 'M9') })
    const back = new DocumentModel(JSON.parse(JSON.stringify(doc.toJSON())))
    const props = back.modelEntities[0].props as SolidProps
    expect(props.looks?.map((l) => l.material)).toEqual(['M1'])
  })
})
