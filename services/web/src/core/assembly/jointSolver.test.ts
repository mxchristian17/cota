import { describe, expect, it } from 'vitest'
import type { Vec3 } from '../math'
import type { JointDef, JointRef, JointType } from '../document/types'
import { affinePoint, IDENTITY_AFFINE, type Affine } from '../geom/affine'
import { frameOfAffine, measureJoint, poseOfAffine, residuals, solveJoints } from './jointSolver'

const axis = (o: Vec3, z: Vec3): JointRef => ({ kind: 'axis', o, z, at: o })
const plane = (o: Vec3, z: Vec3): JointRef => ({ kind: 'plane', o, z, at: o })
const point = (o: Vec3): JointRef => ({
  kind: 'point',
  o,
  z: [0, 0, 1],
  at: o,
})

/** Matriz de una rotación alrededor de Z (más una traslación). */
function rz(a: number, t: Vec3 = [0, 0, 0]): Affine {
  const [c, s] = [Math.cos(a), Math.sin(a)]
  return [c, -s, 0, t[0], s, c, 0, t[1], 0, 0, 1, t[2]]
}
/** Matriz de una rotación alrededor de X (más una traslación). */
function rx(a: number, t: Vec3 = [0, 0, 0]): Affine {
  const [c, s] = [Math.cos(a), Math.sin(a)]
  return [1, 0, 0, t[0], 0, c, -s, t[1], 0, s, c, t[2]]
}

let n = 0
function joint(type: JointType, a: string, ra: JointRef, b: string, rb: JointRef, extra: Partial<JointDef> = {}): JointDef {
  n++
  return {
    id: `J${n}`,
    name: `${type}${n}`,
    type,
    a: { id: a, ref: ra },
    b: { id: b, ref: rb },
    ...extra,
  }
}

const close = (a: Vec3, b: Vec3, tol = 1e-9) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], -Math.log10(tol)))

function solve(components: Record<string, Affine>, joints: JointDef[], grounded: string[] = []) {
  const map = new Map(Object.entries(components))
  const r = solveJoints({ components: map, joints, grounded })
  const at = (id: string) => r.moved.get(id) ?? map.get(id)!
  return { ...r, at, pt: (id: string, p: Vec3) => affinePoint(at(id), p) }
}

describe('solver de uniones', () => {
  it('bisagra, la unión de rotación pone un eje sobre el otro y el ángulo gira la pieza', () => {
    const j = joint('revolute', 'lever', axis([0, 0, 0], [0, 0, -1]), 'base', axis([0, 0, 10], [0, 0, 1]))
    const comps = { base: IDENTITY_AFFINE, lever: rx(0.3, [50, 50, 50]) }
    const zero = solve(comps, [{ ...j, angle: 0 }])
    // Con 0°, la pieza queda girada 180° alrededor de Z (sus marcos se enfrentan), apoyada en (0,0,10).
    close(zero.pt('lever', [10, 0, 0]), [-10, 0, 10])
    const r = solve(comps, [{ ...j, angle: Math.PI / 2 }])
    close(r.pt('lever', [10, 0, 0]), [0, -10, 10])
    // Su +Z queda arriba: la referencia mira hacia abajo, afuera de la pieza.
    close(r.pt('lever', [0, 0, 5]), [0, 0, 15])
    expect(r.status.get(j.id)?.state).toBe('ok')
    expect(r.fixed).toEqual(['base'])
    expect(r.moved.has('base')).toBe(false)
  })

  it('al crearla, la unión mide el giro actual: la pieza sólo se alinea, no gira', () => {
    const j = joint('revolute', 'lever', axis([0, 0, 0], [0, 0, -1]), 'base', axis([0, 0, 10], [0, 0, 1]))
    const comps = { base: IDENTITY_AFFINE, lever: rz(0.7, [5, 5, 30]) }
    const fa = frameOfAffine(j.a.ref, comps.lever)!
    const fb = frameOfAffine(j.b.ref, comps.base)!
    const m = measureJoint(j, fa, fb)
    const r = solve(comps, [{ ...j, ...m }])
    // Sólo se trasladó: la dirección de su X es la misma.
    const x0 = affinePoint(comps.lever, [1, 0, 0]).map((v, i) => v - comps.lever[i * 4 + 3])
    const x1 = r.pt('lever', [1, 0, 0]).map((v, i) => v - r.at('lever')[i * 4 + 3])
    close(x1 as Vec3, x0 as Vec3)
    close(r.pt('lever', [0, 0, 0]), [0, 0, 10])
  })

  it('corredera y cilíndrica mueven sobre el eje', () => {
    const ref = axis([0, 0, 0], [1, 0, 0])
    const slide = solve({ rail: IDENTITY_AFFINE, car: rz(0.2, [3, 4, 5]) }, [joint('slider', 'car', ref, 'rail', ref, { flip: true, offset: 25 })])
    close(slide.pt('car', [0, 0, 0]), [25, 0, 0])
    close(slide.pt('car', [0, 1, 0]), [25, 1, 0])
    const cyl = solve({ rail: IDENTITY_AFFINE, car: rz(0.2, [3, 4, 5]) }, [
      joint('cylindrical', 'car', ref, 'rail', ref, {
        flip: true,
        offset: 5,
        angle: Math.PI / 2,
      }),
    ])
    close(cyl.pt('car', [0, 1, 0]), [5, 0, 1])
  })

  it('coincidente plano–plano enfrenta las caras y mueve lo mínimo', () => {
    const j = joint('coincident', 'top', plane([0, 0, 0], [0, 0, -1]), 'base', plane([0, 0, 10], [0, 0, 1]))
    const r = solve({ base: IDENTITY_AFFINE, top: rx(0.1, [3, 4, 20]) }, [j])
    close(r.pt('top', [0, 0, 0]), [3, 4, 10])
    const f = frameOfAffine(j.a.ref, r.at('top'))!
    close(f.m[2], [0, 0, -1])
    expect(r.status.get(j.id)?.state).toBe('ok')
  })

  it('concéntrica, distancia y ángulo', () => {
    const c = joint('concentric', 'pin', axis([0, 0, 0], [0, 0, 1]), 'hole', axis([0, 0, 0], [0, 0, 1]))
    const rc = solve({ hole: IDENTITY_AFFINE, pin: rx(0.05, [5, 5, 7]) }, [c])
    close(rc.pt('pin', [0, 0, 0]), [0, 0, 7])
    close(frameOfAffine(c.a.ref, rc.at('pin'))!.m[2], [0, 0, 1])

    const d = joint('distance', 'top', plane([0, 0, 0], [0, 0, -1]), 'base', plane([0, 0, 10], [0, 0, 1]), { offset: 5 })
    close(solve({ base: IDENTITY_AFFINE, top: rz(1, [3, 4, 30]) }, [d]).pt('top', [0, 0, 0]), [3, 4, 15])

    const a = joint('angle', 'flap', plane([0, 0, 0], [1, 0, 0]), 'base', plane([0, 0, 0], [0, 0, 1]), { angle: Math.PI / 3 })
    const ra = solve({ base: IDENTITY_AFFINE, flap: IDENTITY_AFFINE }, [a])
    const za = frameOfAffine(a.a.ref, ra.at('flap'))!.m[2]
    expect(za[2]).toBeCloseTo(Math.cos(Math.PI / 3), 9)
    expect(ra.status.get(a.id)?.state).toBe('ok')

    const pp = joint('coincident', 'b', point([1, 1, 1]), 'a', point([5, 0, 0]))
    close(solve({ a: IDENTITY_AFFINE, b: rz(0.4, [9, 9, 9]) }, [pp]).pt('b', [1, 1, 1]), [5, 0, 0])
  })

  it('varias restricciones sobre una pieza (concéntrica + apoyo plano) se resuelven juntas', () => {
    const c = joint('concentric', 'pin', axis([0, 0, 0], [0, 0, 1]), 'plate', axis([20, 0, 0], [0, 0, 1]))
    const p = joint('coincident', 'pin', plane([0, 0, 2], [0, 0, -1]), 'plate', plane([0, 0, 5], [0, 0, 1]))
    const r = solve({ plate: IDENTITY_AFFINE, pin: rx(0.2, [3, 3, 40]) }, [c, p])
    close(r.pt('pin', [0, 0, 2]), [20, 0, 5], 1e-8)
    close(r.pt('pin', [0, 0, 10]), [20, 0, 13], 1e-8)
    expect(r.status.get(c.id)?.state).toBe('ok')
    expect(r.status.get(p.id)?.state).toBe('ok')
  })

  it('en una cadena, el ángulo del brazo arrastra al antebrazo', () => {
    const up: Vec3 = [0, 0, 1]
    const chain = (t1: number, t2: number) => [
      joint('revolute', 'arm', axis([0, 0, 0], up), 'base', axis([0, 0, 0], up), { flip: true, angle: t1 }),
      joint('revolute', 'fore', axis([0, 0, 0], up), 'arm', axis([100, 0, 0], up), { flip: true, angle: t2 }),
    ]
    const comps = {
      base: IDENTITY_AFFINE,
      arm: rz(1, [7, 0, 0]),
      fore: rz(2, [0, 9, 0]),
    }
    close(solve(comps, chain(Math.PI / 2, 0), ['base']).pt('fore', [50, 0, 0]), [0, 150, 0])
    const r = solve(comps, chain(Math.PI / 6, Math.PI / 3), ['base'])
    close(r.pt('fore', [50, 0, 0]), [100 * Math.cos(Math.PI / 6), 100 * Math.sin(Math.PI / 6) + 50, 0])
  })

  it('un lazo consistente da una unión redundante; dos distancias distintas, conflicto', () => {
    const up: Vec3 = [0, 0, 1]
    const rev = joint('revolute', 'arm', axis([0, 0, 0], up), 'base', axis([0, 0, 0], up), { flip: true, angle: 0 })
    const tip = joint('coincident', 'arm', point([100, 0, 0]), 'base', point([100, 0, 0]))
    const r = solve({ base: IDENTITY_AFFINE, arm: rz(0.5) }, [rev, tip], ['base'])
    expect(r.status.get(rev.id)?.state).toBe('ok')
    expect(r.status.get(tip.id)?.state).toBe('redundant')

    const d5 = joint('distance', 'top', plane([0, 0, 0], [0, 0, -1]), 'base', plane([0, 0, 10], [0, 0, 1]), { offset: 5 })
    const d7 = { ...d5, id: 'other', offset: 7 }
    const c = solve({ base: IDENTITY_AFFINE, top: rz(0, [0, 0, 30]) }, [d5, d7], ['base'])
    expect([...c.status.values()].some((s) => s.state === 'conflict')).toBe(true)
  })

  it('la pieza fija no se mueve; sin fija, queda fija la `b` de la primera unión', () => {
    const j = joint('rigid', 'a', point([0, 0, 0]), 'b', point([0, 0, 0]), {
      flip: true,
    })
    const comps = { a: IDENTITY_AFFINE, b: rz(0.3, [10, 0, 0]) }
    const free = solve(comps, [j])
    expect(free.fixed).toEqual(['b'])
    expect(free.at('a')).toEqual(free.at('b').map((v) => expect.closeTo(v, 9)))
    const grounded = solve(comps, [j], ['a'])
    expect(grounded.moved.has('a')).toBe(false)
    close(grounded.pt('b', [1, 0, 0]), [1, 0, 0])
    // Entre dos piezas fijas, una unión que se cumple es redundante y una que no, un conflicto.
    expect(solve({ a: IDENTITY_AFFINE, b: IDENTITY_AFFINE }, [j], ['a', 'b']).status.get(j.id)?.state).toBe('redundant')
    expect(solve(comps, [j], ['a', 'b']).status.get(j.id)?.state).toBe('conflict')
  })

  it('un componente con simetría y escala uniforme conserva su forma', () => {
    const mirrored: Affine = [2, 0, 0, 40, 0, 2, 0, 0, 0, 0, -2, 0]
    const j = joint('revolute', 'm', axis([0, 0, 0], [0, 0, 1]), 'base', axis([0, 0, 10], [0, 0, 1]), { angle: 0.5 })
    const r = solve({ base: IDENTITY_AFFINE, m: mirrored }, [j])
    const p = poseOfAffine(r.at('m'))!
    expect(p.k).toBeCloseTo(2, 12)
    expect(p.mirror).toBe(true)
    close(r.pt('m', [0, 0, 0]), [0, 0, 10])
    const fa = frameOfAffine(j.a.ref, r.at('m'))!
    const fb = frameOfAffine(j.b.ref, IDENTITY_AFFINE)!
    expect(Math.max(...residuals(j, fa, fb, 1).map(Math.abs))).toBeLessThan(1e-9)
  })

  it('las uniones inválidas, suprimidas o con escala no uniforme se informan sin mover nada', () => {
    const bad = joint('concentric', 'a', plane([0, 0, 0], [0, 0, 1]), 'b', axis([0, 0, 0], [0, 0, 1]))
    const off = joint('rigid', 'a', point([0, 0, 0]), 'b', point([5, 0, 0]), {
      suppressed: true,
    })
    const skew = joint('rigid', 'c', point([0, 0, 0]), 'b', point([5, 0, 0]))
    const r = solve(
      {
        a: IDENTITY_AFFINE,
        b: IDENTITY_AFFINE,
        c: [1, 0, 0, 0, 0, 2, 0, 0, 0, 0, 1, 0],
      },
      [bad, off, skew],
    )
    expect(r.status.get(bad.id)?.state).toBe('invalid')
    expect(r.status.get(off.id)?.state).toBe('suppressed')
    expect(r.status.get(skew.id)?.message).toMatch(/non-uniform/)
    expect(r.moved.size).toBe(0)
  })

  it('los valores de una animación reemplazan los guardados sin tocarlos', () => {
    const j = joint('revolute', 'lever', axis([0, 0, 0], [0, 0, 1]), 'base', axis([0, 0, 0], [0, 0, 1]), { flip: true, angle: 0 })
    const map = new Map(Object.entries({ base: IDENTITY_AFFINE, lever: IDENTITY_AFFINE }))
    const r = solveJoints({ components: map, joints: [j], grounded: [] }, { [j.id]: { angle: Math.PI } })
    close(affinePoint(r.moved.get('lever')!, [10, 0, 0]), [-10, 0, 0])
    expect(j.angle).toBe(0)
  })
})
