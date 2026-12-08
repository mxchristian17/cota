import { describe, expect, it } from 'vitest'
import { DocumentModel } from '../document/DocumentModel'
import type { AnimationDef, Entity, InsertProps, JointDef, JointRef, SolidProps } from '../document/types'
import type { Vec3 } from '../math'
import { affinePoint } from '../geom/affine'
import { insertMatrix, measureNewJoint, solveAssembly } from '../assembly/joints'
import { applyFrame, captureBase, keepFrame, restoreBase } from './apply'
import { evaluateAnimation, frameTimes } from './timeline'

const solid = (id: string, props: SolidProps): Entity => ({ id, type: 'SOLID3D', layer: '0', props }) as Entity
const box = (id: string, origin: Vec3, width: number, depth: number, height: number) => solid(id, { op: 'BOX', origin, width, depth, height })
const plane = (o: Vec3, z: Vec3): JointRef => ({ kind: 'plane', o, z, at: o })
const axis = (o: Vec3): JointRef => ({ kind: 'axis', o, z: [0, 0, 1], at: o })
const props = (doc: DocumentModel, id: string) => doc.getEntity(id)!.props as InsertProps
const world = (doc: DocumentModel, id: string, p: Vec3): Vec3 => affinePoint(insertMatrix(props(doc, id)), p)

const R = 20 // manivela
const L = 60 // biela

/**
 * Biela–manivela con las uniones (JOINT): base fija; manivela con una unión de rotación sobre la base (la que se
 * anima); biela concéntrica con el perno de la manivela y apoyada en su cara; pistón apoyado en la base y contra una guía
 * (sólo puede correr en X) y concéntrico con el otro extremo de la biela. Armada en 0°.
 */
function sliderCrank() {
  const doc = DocumentModel.createDefault()
  doc.setBlock({ name: 'Base', entities: [box('b1', [-50, -20, -10], 200, 40, 10)] })
  doc.setBlock({ name: 'Crank', entities: [box('c1', [-5, -5, 0], R + 10, 10, 5)] })
  doc.setBlock({ name: 'Rod', entities: [box('r1', [-5, -5, 0], L + 10, 10, 5)] })
  doc.setBlock({ name: 'Piston', entities: [box('p1', [-10, -10, 0], 20, 20, 10)] })
  const ins = (name: string, position: Vec3) => doc.addEntity({ type: 'INSERT', layer: '0', props: { name, position, scale: [1, 1, 1], rotation: 0 } }).id
  const base = ins('Base', [0, 0, 0])
  const crank = ins('Crank', [0, 0, 0])
  const rod = ins('Rod', [R, 0, 5])
  const piston = ins('Piston', [R + L, 0, 0])
  const raw: Array<Omit<JointDef, 'id'>> = [
    { name: 'Revolute1', type: 'revolute', a: { id: crank, ref: plane([0, 0, 0], [0, 0, -1]) }, b: { id: base, ref: plane([0, 0, 0], [0, 0, 1]) } },
    { name: 'Concentric1', type: 'concentric', a: { id: rod, ref: axis([0, 0, 0]) }, b: { id: crank, ref: axis([R, 0, 5]) } },
    { name: 'Coincident1', type: 'coincident', a: { id: rod, ref: plane([0, 0, 0], [0, 0, -1]) }, b: { id: crank, ref: plane([R, 0, 5], [0, 0, 1]) } },
    { name: 'Coincident2', type: 'coincident', a: { id: piston, ref: plane([0, 0, 0], [0, 0, -1]) }, b: { id: base, ref: plane([0, 0, 0], [0, 0, 1]) } },
    { name: 'Coincident3', type: 'coincident', a: { id: piston, ref: plane([0, -10, 5], [0, -1, 0]) }, b: { id: base, ref: plane([0, -10, 0], [0, 1, 0]) } },
    { name: 'Concentric2', type: 'concentric', a: { id: rod, ref: axis([L, 0, 0]) }, b: { id: piston, ref: axis([0, 0, 0]) } },
  ]
  doc.setJoints(raw.map((j, i) => measureNewJoint(doc, { ...j, id: `J${i + 1}` })))
  doc.setGrounded([base])
  return { doc, base, crank, rod, piston }
}

/** Animación de una vuelta de la manivela en 2 s (lineal, 12 fps). */
const turn = (j: JointDef): AnimationDef => ({
  id: 'A1',
  name: 'Turn',
  duration: 2,
  fps: 12,
  tracks: [{ kind: 'joint', joint: j.id, dof: 'angle', keys: [{ t: 0, v: j.angle ?? 0 }, { t: 2, v: (j.angle ?? 0) + 2 * Math.PI }], easing: 'linear' }],
})

describe('animaciones en el dibujo', () => {
  it('la biela–manivela se mueve coherente a lo largo de una vuelta, sin uniones en conflicto', () => {
    const { doc, crank, rod, piston } = sliderCrank()
    expect([...solveAssembly(doc).status.values()].filter((s) => s.state === 'conflict')).toEqual([])
    const anim = turn(doc.joints[0])
    const base = captureBase(doc)
    const pistonY: number[] = []
    let sweep = 0
    let last = 0
    for (const t of frameTimes(anim)) {
      const report = applyFrame(doc, base, evaluateAnimation(anim, t))
      expect(report.conflicts).toEqual([])
      const pin = world(doc, crank, [R, 0, 5])
      const rodA = world(doc, rod, [0, 0, 0])
      const rodB = world(doc, rod, [L, 0, 0])
      const p = world(doc, piston, [0, 0, 0])
      expect(Math.hypot(pin[0], pin[1])).toBeCloseTo(R, 6) // la manivela gira sobre su eje
      expect(Math.hypot(rodA[0] - pin[0], rodA[1] - pin[1])).toBeCloseTo(0, 6) // la biela en el perno
      expect(Math.hypot(rodB[0] - rodA[0], rodB[1] - rodA[1])).toBeCloseTo(L, 6) // la biela no se estira
      expect(Math.hypot(rodB[0] - p[0], rodB[1] - p[1])).toBeCloseTo(0, 6) // y empuja al pistón
      expect(p[1]).toBeCloseTo(0, 6) // que corre sobre la guía
      expect(p[2]).toBeCloseTo(0, 6)
      expect(p[0]).toBeCloseTo(pin[0] + Math.sqrt(L * L - pin[1] * pin[1]), 6) // x = r cos θ + √(l² − r² sin² θ)
      pistonY.push(p[0])
      const a = Math.atan2(pin[1], pin[0])
      if (t > 0) sweep += Math.atan2(Math.sin(a - last), Math.cos(a - last))
      last = a
    }
    expect(Math.abs(sweep)).toBeCloseTo(2 * Math.PI, 6) // una vuelta completa
    expect(Math.max(...pistonY)).toBeCloseTo(R + L, 6) // punto muerto exterior
    expect(Math.min(...pistonY)).toBeCloseTo(L - R, 6) // e interior
  })

  it('cada cuadro sale de la base: ir a un instante da lo mismo venga de donde venga', () => {
    const { doc, piston } = sliderCrank()
    const anim = turn(doc.joints[0])
    const base = captureBase(doc)
    applyFrame(doc, base, evaluateAnimation(anim, 0.7))
    const direct = structuredClone(props(doc, piston))
    applyFrame(doc, base, evaluateAnimation(anim, 1.6))
    applyFrame(doc, base, evaluateAnimation(anim, 0.7))
    expect(props(doc, piston)).toEqual(direct)
    restoreBase(doc, base)
    expect(props(doc, piston).position).toEqual([R + L, 0, 0])
  })

  it('avisa las uniones en conflicto sin cortar', () => {
    const { doc } = sliderCrank()
    // Una distancia de 200 entre la base y la cara de abajo del pistón choca con su apoyo (Coincident2).
    const j = doc.joints
    doc.setJoints([...j, { ...j[3], id: 'J9', name: 'Distance1', type: 'distance', offset: 200 }])
    const r = applyFrame(doc, captureBase(doc), evaluateAnimation(turn(j[0]), 0.5))
    expect(r.conflicts.length).toBeGreaterThan(0)
    expect(r.moved).toBeGreaterThan(0) // el cuadro se aplica igual
  })

  it('vista explosionada: separa los componentes desde el centro del ensamble y vuelve armada', () => {
    const { doc, base, crank, piston } = sliderCrank()
    const anim: AnimationDef = { id: 'A1', name: 'Explode', duration: 2, fps: 4, tracks: [{ kind: 'explode', keys: [{ t: 0, v: 0 }, { t: 2, v: 1 }] }] }
    const b = captureBase(doc)
    const before = [base, crank, piston].map((id) => [...props(doc, id).position])
    const r = applyFrame(doc, b, evaluateAnimation(anim, 2))
    expect(r.moved).toBe(4)
    const after = [base, crank, piston].map((id) => [...props(doc, id).position])
    // Centros en X: base 50, manivela 10, biela 50, pistón 80; el del ensamble, 47,5. El pistón se aleja a la derecha
    // (80 + 32,5) y la manivela a la izquierda (−37,5).
    expect(after[2][0]).toBeCloseTo(before[2][0] + 32.5, 9)
    expect(after[1][0]).toBeCloseTo(before[1][0] - 37.5, 9)
    expect(after[0][0]).toBeCloseTo(before[0][0] + 2.5, 9)
    applyFrame(doc, b, evaluateAnimation(anim, 0))
    expect([base, crank, piston].map((id) => [...props(doc, id).position])).toEqual(before)
  })

  it('dejar un cuadro: guarda el valor en la unión y la posición resuelta', () => {
    const { doc, piston } = sliderCrank()
    const j = doc.joints[0]
    const anim = turn(j)
    keepFrame(doc, anim, 0.5) // un cuarto de vuelta
    expect(doc.joints[0].angle).toBeCloseTo((j.angle ?? 0) + Math.PI / 2, 12)
    expect(world(doc, piston, [0, 0, 0])[0]).toBeCloseTo(Math.sqrt(L * L - R * R), 6)
    // Resolver otra vez con lo guardado no mueve nada.
    expect(solveAssembly(doc).moved.size).toBe(0)
  })

  it('las animaciones van y vuelven en el .cota', () => {
    const { doc } = sliderCrank()
    const anim = turn(doc.joints[0])
    doc.setAnimations([anim])
    const back = DocumentModel.fromJSON(JSON.parse(JSON.stringify(doc.toFileJSON())))
    expect(back.animations).toEqual([anim])
    const copy = back.animations
    copy[0].name = 'Changed'
    expect(back.animations[0].name).toBe('Turn') // copias
    back.setAnimations([])
    expect(back.toJSON().animations).toBeUndefined()
  })
})
