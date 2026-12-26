import { describe, expect, it } from 'vitest'
import '../../render/csg'
import { DocumentModel } from '../document/DocumentModel'
import type { SolidProps } from '../document/types'
import type { Vec3 } from '../math'
import { solidThreadFor } from '../thread/geometry'
import { THREADS } from '../thread/tables'
import { fitTo, metricForHole, metricForShaft } from './fit'
import { ensurePart } from './library'
import { SeatFinder } from './seat'

const DOWN: Vec3 = [0, 0, -1]
const M8 = { family: 'ISO4017', size: 'M8', length: 40 }
const plate = (r: number, over: Partial<{ z: number; h: number; tool: SolidProps }> = {}): SolidProps => {
  const { z = 0, h = 20 } = over
  return {
    op: 'SUBTRACT',
    operands: [
      { op: 'BOX', origin: [-50, -50, z], width: 100, depth: 100, height: h },
      over.tool ?? { op: 'CYLINDER', base: [0, 0, z - 1], axis: [0, 0, 1], radius: r, height: h + 2 },
    ],
  } as SolidProps
}
function scene(...solids: SolidProps[]): { doc: DocumentModel; find: SeatFinder; put(r: typeof M8 | { family: string; size: string }, at: Vec3, n?: Vec3): void } {
  const doc = DocumentModel.createDefault()
  for (const props of solids) doc.addEntity({ type: 'SOLID3D', layer: '0', props })
  return {
    doc,
    find: new SeatFinder(doc),
    put: (r, position, normal) => void doc.addEntity({ type: 'INSERT', layer: '0', props: { name: ensurePart(doc, r), position, scale: [1, 1, 1], rotation: 0, ...(normal ? { normal } : {}) } }),
  }
}
const close = (a: Vec3, b: Vec3): void => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 3))

describe('dónde se apoya una pieza', () => {
  it('en un agujero pasante: centrada, contra la cara y con el espesor', () => {
    const { find } = scene(plate(4.5))
    const s = find.onRay([2, 1, 500], DOWN, false)!
    expect(s.kind).toBe('hole')
    close(s.at, [0, 0, 20])
    close(s.n, [0, 0, 1])
    expect([s.d, s.blind]).toEqual([9, false])
    expect(s.depth).toBeCloseTo(20, 4)
    // Cerca del agujero alcanza; lejos es la cara.
    expect(find.onRay([6, 0, 500], DOWN, false)!.kind).toBe('hole')
    const far = find.onRay([30, 0, 500], DOWN, false)!
    expect(far.kind).toBe('face')
    close(far.at, [30, 0, 20])
  })

  it('del lado de abajo mira para el otro lado, y desde un costado también se encuentra', () => {
    const { find } = scene(plate(4.5))
    const under = find.onRay([0.5, 0, -500], [0, 0, 1], false)!
    close(under.at, [0, 0, 0])
    close(under.n, [0, 0, -1])
    const tilted = find.onRay([500, 0, 520], [-1, 0, -1], false)!
    expect(tilted.kind).toBe('hole')
    close(tilted.at, [0, 0, 20])
  })

  it('con chaflán apoya en la cara, no en el borde del agujero', () => {
    const tool: SolidProps = { op: 'REVOLVE', base: [0, 0, 0], axis: [0, 0, 1], ref: [1, 0, 0], segments: 48, profile: [[0, -1], [4.5, -1], [4.5, 19], [6.5, 21], [0, 21]] } as SolidProps
    const s = scene(plate(4.5, { tool })).find.onRay([1, 0, 500], DOWN, false)!
    expect(s.kind).toBe('hole')
    close(s.at, [0, 0, 20])
  })

  it('avellanado para un tornillo fresado: a ras de la cara; con alojamiento, en su fondo', () => {
    const box: SolidProps = { op: 'BOX', origin: [-30, -30, 0], width: 60, depth: 60, height: 20 }
    const hole: SolidProps = { op: 'CYLINDER', base: [0, 0, -1], axis: [0, 0, 1], radius: 4.5, height: 22, segments: 48 }
    const sunk: SolidProps = { op: 'CONE', base: [0, 0, 20 - 4.46], radius: 4.5, radiusTop: 8.96, height: 4.46, segments: 48 }
    const bore: SolidProps = { op: 'CYLINDER', base: [0, 0, 11], axis: [0, 0, 1], radius: 7.5, height: 10, segments: 48 }
    const at = (tool: SolidProps): [number, number] => {
      const doc = DocumentModel.createDefault()
      doc.addEntity({ type: 'SOLID3D', layer: '0', props: { op: 'SUBTRACT', operands: [box, hole, tool] } })
      const s = new SeatFinder(doc).onRay([0.5, 0, 100], [0, 0, -1], false)!
      return [Math.round(s.at[2] * 1000) / 1000, Math.round(s.d! * 1000) / 1000]
    }
    expect(at(sunk)).toEqual([20, 9])
    expect(at(bore)).toEqual([11, 9])
    // Un agujero de paso sobre uno roscado no es un alojamiento: la cabeza no entra.
    expect(at({ ...bore, radius: 5.5 } as SolidProps)).toEqual([20, 11])
  })

  it('en un agujero ciego mide hasta el fondo', () => {
    const tool = { op: 'CYLINDER', base: [0, 0, 8], axis: [0, 0, 1], radius: 4.5, height: 30 } as SolidProps
    const s = scene(plate(4.5, { tool })).find.onRay([1, 0, 500], DOWN, false)!
    expect(s.blind).toBe(true)
    expect(s.depth).toBeCloseTo(12, 3)
  })

  it('dos chapas suman el espesor y la rosca de la segunda se nota', () => {
    const below = plate(3.324, { z: -30, h: 30 })
    below.threads = [solidThreadFor({ a: [0, 0, -30], b: [0, 0, 0], radius: 3.324, shaft: false }, THREADS.M.find((t) => t.d === 8)!)]
    const s = scene(plate(4.5), below).find.onRay([1, 0, 500], DOWN, false)!
    expect(s.depth).toBeCloseTo(50, 4)
    expect(s.tapped).toBeCloseTo(20, 4)
  })

  it('una arandela puesta es el nuevo apoyo, y la tuerca va contra lo primero que encuentra en la espiga', () => {
    const { find, put } = scene(plate(4.5))
    put({ family: 'ISO7089', size: 'M8' }, [0, 0, 20])
    const top = find.onRay([1, 0, 500], DOWN, false)!
    close(top.at, [0, 0, 21.6])
    expect(top.depth).toBeCloseTo(21.6, 3)
    put(M8, [0, 0, 21.6])
    // Desde abajo se ve la punta del tornillo.
    const nut = find.onRay([1, 0, -500], [0, 0, 1], true)!
    expect([nut.kind, nut.thread]).toEqual(['shaft', 'M8'])
    close(nut.at, [0, 0, 0])
    close(nut.n, [0, 0, -1])
    put({ family: 'ISO7089', size: 'M8' }, [0, 0, 0], [0, 0, -1])
    close(find.onRay([1, 0, -500], [0, 0, 1], true)!.at, [0, 0, -1.6])
  })

  it('en una brida redonda: la tuerca va a la rosca, la arandela al agujero vacío y, lejos de los agujeros, a la cara', () => {
    const flange = (r: number): SolidProps => ({
      op: 'SUBTRACT',
      operands: [
        { op: 'CYLINDER', base: [0, 0, 0], axis: [0, 0, 1], radius: r, height: 30, segments: 64 },
        ...[60, -60].map((x): SolidProps => ({ op: 'CYLINDER', base: [x, 0, -1], axis: [0, 0, 1], radius: 4.5, height: 32, segments: 48 })),
      ],
    })
    const { find, put } = scene(flange(80))
    put(M8, [60, 0, 30])
    const nut = find.onRay([61, 0, -500], [0, 0, 1], true)!
    expect([nut.kind, nut.thread]).toEqual(['shaft', 'M8'])
    close(nut.at, [60, 0, 0])
    const empty = find.onRay([-59, 0, 500], DOWN, true)!
    expect(empty.kind).toBe('hole')
    close(empty.at, [-60, 0, 30])
    expect(find.onRay([0, 40, 500], DOWN, true)!.kind).toBe('face')
    // Gruesa como un eje, el agujero igual manda.
    const thick = scene({ op: 'SUBTRACT', operands: [{ op: 'CYLINDER', base: [0, 0, 0], axis: [0, 0, 1], radius: 25, height: 40, segments: 64 }, { op: 'CYLINDER', base: [14, 0, -1], axis: [0, 0, 1], radius: 4.5, height: 42, segments: 48 }] })
    expect(thick.find.onRay([15, 0, 500], DOWN, true)!.kind).toBe('hole')
    expect(thick.find.onRay([-10, 0, 500], DOWN, true)!.kind).toBe('shaft')
  })

  it('una coordenada tecleada en el centro de un agujero también lo usa', () => {
    const { find } = scene(plate(4.5))
    expect(find.atPoint([0, 0, 0])!.n[2]).toBeCloseTo(-1, 6)
    expect(find.atPoint([0, 0, 20])!.n[2]).toBeCloseTo(1, 6)
    expect(find.atPoint([10, 0, 20])).toBeNull()
  })
})

describe('qué medida va', () => {
  it('en un agujero: la de su rosca, la que entra con juego normal o la del mismo diámetro', () => {
    expect([8.4, 9, 10, 8, 22, 6.6, 3.4, 2].map((h) => metricForHole(h))).toEqual([8, 8, 8, 8, 20, 6, 3, null])
    expect([metricForHole(6.65, 'M8'), metricForHole(7.2, 'M8x1')]).toEqual([8, null])
  })
  it('en una espiga: la de su rosca o la del mismo diámetro', () => {
    expect([metricForShaft(8, 'M8'), metricForShaft(12), metricForShaft(12.9), metricForShaft(8, 'M8x1')]).toEqual([8, 12, null, null])
  })
  it('el largo alcanza para la tuerca, y en una rosca no toca el fondo', () => {
    const seat = { kind: 'hole' as const, at: [0, 0, 0] as Vec3, n: [0, 0, 1] as Vec3, d: 9 }
    expect(fitTo({ ...M8, size: 'M20' }, { ...seat, depth: 20, blind: false }, 1)).toEqual({ family: 'ISO4017', size: 'M8', length: 30 })
    expect(fitTo(M8, { ...seat, depth: 50, blind: false, tapped: 20 }, 1).length).toBe(30)
    expect(fitTo(M8, { ...seat, d: 6.65, thread: 'M8', depth: 40, blind: true, tapped: 5 }, 1).length).toBe(16)
    // En pulgadas, el agujero se mide igual.
    expect(fitTo(M8, { ...seat, d: 9 / 25.4, depth: 20 / 25.4, blind: false }, 25.4).size).toBe('M8')
    // Una medida que no entra en la serie de la pieza no la cambia.
    expect(fitTo(M8, { ...seat, d: 80, depth: 10, blind: false }, 1).size).toBe('M36')
    expect(fitTo(M8, { kind: 'face', at: [0, 0, 0], n: [0, 0, 1] }, 1)).toBe(M8)
  })
})
