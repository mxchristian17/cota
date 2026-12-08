import { describe, expect, it } from 'vitest'
import { DocumentModel } from '../document/DocumentModel'
import type { Entity, InsertProps, JointDef, SolidProps } from '../document/types'
import { affinePoint } from '../geom/affine'
import { applyJointSolve, insertMatrix, jointDrives, jointValueText, measureNewJoint, nextJointId, nextJointName, solveAssembly } from './joints'

const solid = (id: string, props: SolidProps): Entity => ({ id, type: 'SOLID3D', layer: '0', props }) as Entity

/** Una base (caja 40×40×10) y una palanca (caja 60×10×5) como bloques, con una inserción de cada uno. */
export function hingeFixture() {
  const doc = DocumentModel.createDefault()
  doc.setBlock({
    name: 'Base',
    entities: [
      solid('b1', {
        op: 'BOX',
        origin: [0, 0, 0],
        width: 40,
        depth: 40,
        height: 10,
      }),
    ],
  })
  doc.setBlock({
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
  const base = doc.addEntity({
    type: 'INSERT',
    layer: '0',
    props: { name: 'Base', position: [0, 0, 0], scale: [1, 1, 1], rotation: 0 },
  })
  const lever = doc.addEntity({
    type: 'INSERT',
    layer: '0',
    props: {
      name: 'Lever',
      position: [100, 0, 0],
      scale: [1, 1, 1],
      rotation: 0.3,
    },
  })
  return { doc, base: base.id, lever: lever.id }
}

/** Unión de rotación: la cara de abajo de la palanca (en su origen) sobre la cara de arriba de la base, en (20,20,10). */
function hinge(doc: DocumentModel, base: string, lever: string): JointDef {
  const j: JointDef = {
    id: nextJointId(doc.joints),
    name: nextJointName('revolute', doc.joints),
    type: 'revolute',
    a: {
      id: lever,
      ref: { kind: 'plane', o: [0, 0, 0], z: [0, 0, -1], at: [0, 0, 0] },
    },
    b: {
      id: base,
      ref: { kind: 'plane', o: [20, 20, 10], z: [0, 0, 1], at: [20, 20, 10] },
    },
  }
  return measureNewJoint(doc, j)
}

const props = (doc: DocumentModel, id: string) => doc.getEntity(id)!.props as InsertProps
const tip = (doc: DocumentModel, id: string) => affinePoint(insertMatrix(props(doc, id)), [60, 0, 0])

describe('uniones en el dibujo', () => {
  it('crea una bisagra: la palanca se apoya sin girar y el ángulo la mueve', () => {
    const { doc, base, lever } = hingeFixture()
    const j = hinge(doc, base, lever)
    expect(j).toMatchObject({ id: 'J1', name: 'Revolute1', offset: 0 })
    expect(j.angle).toBeDefined()
    doc.setJoints([j])
    const r = applyJointSolve(doc)
    expect(r.moved).toBe(1)
    expect(props(doc, lever).position.map((v) => +v.toFixed(9))).toEqual([20, 20, 10])
    expect(props(doc, lever).rotation).toBeCloseTo(0.3, 9)
    expect(props(doc, lever).normal).toBeUndefined()
    expect(props(doc, base).position).toEqual([0, 0, 0])

    doc.setJoints([{ ...j, angle: j.angle! + Math.PI / 2 }])
    applyJointSolve(doc)
    const t = tip(doc, lever)
    expect(t[0]).toBeCloseTo(20 + 60 * Math.cos(0.3 + Math.PI / 2), 9)
    expect(t[1]).toBeCloseTo(20 + 60 * Math.sin(0.3 + Math.PI / 2), 9)
    expect(t[2]).toBeCloseTo(10, 9)
    expect(solveAssembly(doc).status.get('J1')?.state).toBe('ok')
    expect(jointValueText(doc.joints[0])).toBe(`angle ${Math.round((((j.angle! + Math.PI / 2) * 180) / Math.PI) * 1e6) / 1e6}°, offset 0`)
  })

  it('uniones y piezas fijas van y vuelven en el .cota, y resolver da lo mismo', () => {
    const { doc, base, lever } = hingeFixture()
    doc.setJoints([hinge(doc, base, lever)])
    doc.setGrounded([base])
    const file = JSON.parse(JSON.stringify(doc.toFileJSON()))
    const back = DocumentModel.fromJSON(file)
    expect(back.joints).toEqual(doc.joints)
    expect(back.grounded).toEqual([base])
    applyJointSolve(doc)
    applyJointSolve(back)
    expect(props(back, lever)).toEqual(props(doc, lever))
  })

  it('una unión cuyo componente se borra queda guardada y vuelve al deshacer el borrado', () => {
    const { doc, base, lever } = hingeFixture()
    doc.setJoints([hinge(doc, base, lever)])
    const e = structuredClone(doc.getEntity(lever)!)
    doc.removeEntity(lever)
    expect(doc.joints).toEqual([])
    expect(doc.toJSON().joints).toHaveLength(1)
    doc.setJoints([])
    expect(doc.toJSON().joints).toHaveLength(1)
    doc.restoreEntity(e)
    expect(doc.joints).toHaveLength(1)
  })

  it('jointDrives lista los grados de libertad libres', () => {
    const { doc, base, lever } = hingeFixture()
    const j = hinge(doc, base, lever)
    const slider: JointDef = {
      ...j,
      id: 'J2',
      name: 'Slider1',
      type: 'slider',
      offset: 4,
    }
    const cyl: JointDef = {
      ...j,
      id: 'J3',
      name: 'Cylindrical1',
      type: 'cylindrical',
    }
    expect(jointDrives([j, slider, cyl, { ...j, id: 'J4', suppressed: true }]).map((d) => `${d.name}:${d.dof}`)).toEqual([
      'Revolute1:angle',
      'Slider1:offset',
      'Cylindrical1:angle',
      'Cylindrical1:offset',
    ])
  })
})
