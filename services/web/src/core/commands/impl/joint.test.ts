import { describe, expect, it } from 'vitest'
import '../../../render/csg'
import { makeEngine } from '../../../test/engineHarness'
import type { Entity, InsertProps, SolidProps } from '../../document/types'
import { affinePoint } from '../../geom/affine'
import { insertMatrix } from '../../assembly/joints'

const solid = (id: string, props: SolidProps): Entity => ({ id, type: 'SOLID3D', layer: '0', props }) as Entity

/** Base (caja 40×40×10 con un perno r5 de z=10 a 30 en (20,20)), palanca (caja 60×10×5) y aro (cilindro r8 h4). */
function setup() {
  const h = makeEngine()
  h.doc.setBlock({
    name: 'Base',
    entities: [
      solid('b1', {
        op: 'BOX',
        origin: [0, 0, 0],
        width: 40,
        depth: 40,
        height: 10,
      }),
      solid('b2', {
        op: 'CYLINDER',
        base: [20, 20, 10],
        radius: 5,
        height: 20,
        segments: 48,
      }),
    ],
  })
  h.doc.setBlock({
    name: 'Lever',
    entities: [
      solid('l1', {
        op: 'BOX',
        origin: [0, -5, 0],
        width: 60,
        depth: 10,
        height: 5,
      }),
    ],
  })
  h.doc.setBlock({
    name: 'Ring',
    entities: [
      solid('r1', {
        op: 'CYLINDER',
        base: [0, 0, 0],
        radius: 8,
        height: 4,
        segments: 48,
      }),
    ],
  })
  const base = h.add('INSERT', {
    name: 'Base',
    position: [0, 0, 0],
    scale: [1, 1, 1],
    rotation: 0,
  })
  const lever = h.add('INSERT', {
    name: 'Lever',
    position: [100, 0, 0],
    scale: [1, 1, 1],
    rotation: 0,
  })
  const ring = h.add('INSERT', {
    name: 'Ring',
    position: [-50, 7, 3],
    scale: [1, 1, 1],
    rotation: 0.4,
  })
  const at = (id: string, p: [number, number, number]) => affinePoint(insertMatrix(h.doc.getEntity(id)!.props as InsertProps), p)
  return { h, base: base.id, lever: lever.id, ring: ring.id, at }
}

const close = (a: number[], b: number[], d = 6) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], d))

describe('JOINT', () => {
  it('una unión de rotación con puntos tecleados apoya la palanca y Value la gira', async () => {
    const { h, lever, at } = setup()
    await h.run('JOINT', 'Revolute', '110,0,0', '30,30,10')
    expect(h.prints.join('\n')).toMatch(/Revolute1: revolute between Lever \(plane\) and Base \(plane\), angle -?[\d.]+°, offset 0\. 1 component\(s\) moved\./)
    close(at(lever, [10, 0, 0]), [30, 30, 10])
    close(at(lever, [60, 0, 0]), [80, 30, 10])
    const deg = (h.doc.joints[0].angle! * 180) / Math.PI
    await h.run('JOINT', 'Value', 'Revolute1', String(deg + 90), '0')
    close(at(lever, [10, 0, 0]), [30, 30, 10])
    close(at(lever, [60, 0, 0]), [30, 80, 10])
    await h.run('JOINT', 'List')
    expect(h.prints.at(-1)).toMatch(/^Revolute1: revolute, Lever → Base, angle .*°, offset 0; ok$/)
  })

  it('concéntrica: el aro se centra en el perno; Delete quita la unión', async () => {
    const { h, ring, at } = setup()
    const before = at(ring, [0, 0, 0])
    await h.run('MATE', 'coNcentric', '-42,7,5', '25,20,15')
    expect(h.doc.joints).toHaveLength(1)
    const o = at(ring, [0, 0, 0])
    expect(o[0]).toBeCloseTo(20, 6)
    expect(o[1]).toBeCloseTo(20, 6)
    expect(o[2]).toBeCloseTo(before[2], 6)
    await h.run('JOINT', 'DElete', 'Concentric1')
    expect(h.doc.joints).toHaveLength(0)
    expect(h.prints.at(-1)).toBe('Concentric1 deleted.')
  })

  it('distancia con el valor tecleado; una restricción que no sirve para esas caras no se crea', async () => {
    const { h, lever, at } = setup()
    await h.run('JOINT', 'DIstance', '110,0,0', '30,30,10', '7')
    close(at(lever, [10, 0, 0]).slice(2), [17])
    expect(h.doc.joints[0]).toMatchObject({ type: 'distance', offset: 7 })
    await h.run('JOINT', 'coNcentric', '110,0,17', '35,35,10')
    expect(h.prints.at(-1)).toBe('Cannot create the joint: a concentric constraint cannot join a plane and a plane.')
    expect(h.doc.joints).toHaveLength(1)
  })

  it('Update vuelve a buscar las caras: si una ya no está, avisa y usa la posición guardada', async () => {
    const { h, lever, at } = setup()
    await h.run('JOINT', 'Revolute', '110,0,0', '30,30,10')
    await h.run('JOINT', 'Update')
    expect(h.prints.at(-1)).toBe('1 joint(s) updated. 0 component(s) moved.')
    h.doc.setBlock({
      name: 'Base',
      entities: [
        solid('b1', {
          op: 'BOX',
          origin: [0, 0, 0],
          width: 40,
          depth: 40,
          height: 15,
        }),
      ],
    })
    await h.run('JOINT', 'Update')
    expect(h.prints.at(-1)).toBe('1 joint(s) updated (1 reference(s) no longer found on the part: their saved position is used). 0 component(s) moved.')
    close(at(lever, [10, 0, 0]), [30, 30, 10])
  })

  it('sin componentes avisa; un punto fuera de las piezas se vuelve a pedir', async () => {
    const h = makeEngine()
    await h.run('JOINT', 'Revolute')
    expect(h.prints.at(-1)).toBe('No assembly components: joints join block references that contain solids.')
    const s = setup()
    await s.h.run('JOINT', 'Revolute', '500,500,500')
    expect(s.h.prints.at(-1)).toMatch(/^No face, edge or point of an assembly component there/)
    await s.h.run('110,0,0', '120,0,0')
    expect(s.h.prints.at(-1)).toBe('No face, edge or point of another assembly component there.')
  })
})
