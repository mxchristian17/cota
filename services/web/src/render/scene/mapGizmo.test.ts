import { describe, expect, it } from 'vitest'
import type { Vec3 } from '../../core/math'
import { frameOf, startMapping, type Mapping, type MappingKind } from '../../core/materials/mapping'
import type { Ray } from './handles'
import { dragGrip, gizmoGrips, gizmoShape, grab, gripId, dragRegion, turnRing, type GizmoMode } from './mapGizmo'

const points = [0, 100].flatMap((x) => [0, 60].flatMap((y) => [0, 40].map((z): Vec3 => [x, y, z])))
const map = (kind: MappingKind, more: Partial<Mapping> = {}): Mapping => ({ ...startMapping(kind, { points }), ...more })
/** Un cursor que mira derecho hacia abajo, o desde el frente. */
const down = (x: number, y: number): Ray => ({ origin: [x, y, 500], dir: [0, 0, -1] })
const front = (x: number, z: number): Ray => ({ origin: [x, -500, z], dir: [0, 1, 0] })
const BELOW: Vec3 = [0, 0, -1]
const AHEAD: Vec3 = [0, 1, 0]
const grip = (m: Mapping, mode: GizmoMode, id: string) => gizmoGrips(m, mode, 30).find((g) => gripId(g) === id)!
const near = (a: readonly number[], b: readonly number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 6))

describe('gizmo del mapeo', () => {
  it('cada tipo tiene su forma, con la marca de por dónde empieza', () => {
    for (const kind of ['planar', 'cylinder', 'sphere', 'shrink', 'polar'] as const) expect(gizmoShape(map(kind)).filter((s) => s.mark)).toHaveLength(1)
    expect(gizmoShape(map('box'))).toHaveLength(6)
    expect(gizmoShape({ kind: 'auto' })).toEqual([])
    // Todo cae sobre su caja.
    for (const p of gizmoShape(map('box')).flatMap((s) => s.pts)) near([Math.abs(p[0] - 50), Math.abs(p[1] - 30), Math.abs(p[2] - 20)], [50, 30, 20])
    expect(turnRing(map('box'), 2).every((p) => Math.abs(p[2] - 20) < 1e-9)).toBe(true)
  })

  it('los manejadores: tres flechas y el centro, tres anillos, y sólo las medidas que cuentan', () => {
    expect(gizmoGrips(map('planar'), 'move', 30).map(gripId)).toEqual(['move0', 'move1', 'move2', 'movefree'])
    expect(gizmoGrips(map('planar'), 'turn', 30)).toHaveLength(3)
    // A tamaño real el ancho de un plano no cambia nada.
    expect(gizmoGrips(map('planar'), 'size', 30)).toHaveLength(0)
    expect(gizmoGrips(map('planar', { copies: [1, 1] }), 'size', 30).map(gripId)).toEqual(['size01', 'size0-1', 'size11', 'size1-1'])
    expect(gizmoGrips(map('cylinder'), 'size', 30).map(gripId)).toEqual(['size01', 'size0-1'])
  })

  it('mover: por un eje, sólo por él; del centro, por su plano', () => {
    const m = map('planar')
    const s = grab(m, grip(m, 'move', 'move0'), down(80, 30), BELOW)
    const to = dragGrip(s, down(95, 55), BELOW)!
    near(frameOf(to.m.box!).at, [65, 30, 20])
    expect(to.value).toBeCloseTo(15, 9)
    const free = grab(m, grip(m, 'move', 'movefree'), down(50, 30), BELOW)
    near(frameOf(dragGrip(free, down(60, 35), BELOW)!.m.box!).at, [60, 35, 20])
    // Mirado de costado, por el plano de la vista.
    const side = grab(m, grip(m, 'move', 'movefree'), front(50, 20), AHEAD)
    near(frameOf(dragGrip(side, front(50, 45), AHEAD)!.m.box!).at, [50, 30, 45])
  })

  it('girar: se pega a cada 45° salvo que se pida libre; de canto, por la tangente', () => {
    const m = map('box')
    const g = grip(m, 'turn', 'turn2')
    const polar = (deg: number): Ray => down(50 + 50 * Math.cos((deg * Math.PI) / 180), 30 + 50 * Math.sin((deg * Math.PI) / 180))
    const s = grab(m, g, polar(45), BELOW)
    expect(dragGrip(s, polar(132), BELOW)!.value).toBeCloseTo(90, 6)
    near(frameOf(dragGrip(s, polar(132), BELOW)!.m.box!).axes[0], [0, 1, 0])
    expect(dragGrip(s, polar(132), BELOW, true)!.value).toBeCloseTo(87, 6)
    // Por el camino corto al pasar por 180°.
    expect(dragGrip(s, polar(250), BELOW, true)!.value).toBeCloseTo(-155, 6)
    const edge = grab(m, g, front(g.at[0], 20), AHEAD)
    const turned = dragGrip(edge, front(g.at[0] - 10, 20), AHEAD, true)!
    expect(turned.value).toBeGreaterThan(5)
  })

  it('cambiar de medida: la perilla sigue al cursor de los dos lados y no se da vuelta', () => {
    const m = map('box', { copies: [1, 1] })
    const right = grab(m, grip(m, 'size', 'size01'), down(100, 30), BELOW)
    expect(dragGrip(right, down(110, 30), BELOW)!.value).toBeCloseTo(120, 6)
    const left = grab(m, grip(m, 'size', 'size0-1'), down(0, 30), BELOW)
    expect(dragGrip(left, down(20, 30), BELOW)!.value).toBeCloseTo(60, 6)
    expect(frameOf(dragGrip(left, down(400, 30), BELOW)!.m.box!).half[0]).toBeGreaterThan(0)
  })

  it('una región se marca de esquina a esquina sobre su plano; si no se puede medir, no cambia nada', () => {
    // De cualquier esquina a la opuesta da lo mismo, y no se tuerce.
    for (const [a, b] of [[down(10, 5), down(30, 15)], [down(30, 5), down(10, 15)], [down(30, 15), down(10, 5)]]) {
      const f = frameOf(dragRegion(map('planar'), a, b, BELOW)!.box!)
      near([...f.at, ...f.half.slice(0, 2), ...f.axes.flat()], [20, 10, 20, 10, 5, 1, 0, 0, 0, 1, 0, 0, 0, 1])
    }
    expect(dragRegion(map('planar'), front(0, 0), front(10, 10), AHEAD)).toBeNull()
    expect(dragRegion(map('planar'), down(5, 5), down(5, 5), BELOW)).toBeNull()
    const m = map('box')
    // Mirando justo por el eje no se sabe cuánto se movió.
    expect(dragGrip(grab(m, grip(m, 'move', 'move2'), down(50, 30), BELOW), down(60, 30), BELOW)).toBeNull()
  })
})
