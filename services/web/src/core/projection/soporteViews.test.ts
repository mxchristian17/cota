import { beforeAll, describe, expect, it } from 'vitest'
import { OcctKernel } from 'occt-wasm'
import type { SolidProps } from '../document/types'
import type { Vec3 } from '../math'
import { evalSolid } from '../occt/occtEval'
import { flatshotItems } from './flatshot'
import type { CircleHint, Mesh, ProjBasis, ProjItem } from './orthographic'

/**
 * Vistas del ejemplo del soporte de rodamiento (`examples/soporte-rodamiento`), proyectadas como FLATSHOT y VIEWBASE
 * con el resultado del núcleo exacto: ninguna arista de menos ni cortada. Con la malla de la CSG (lo que salía cuando la
 * vista no esperaba al núcleo) el empalme R10 de la planta quedaba en cinco pedazos y faltaba la oculta del agujero.
 */
const SOPORTE = {
  op: 'CHAMFEREDGE',
  solid: {
    op: 'FILLETEDGE',
    solid: {
      op: 'SUBTRACT',
      operands: [
        {
          op: 'UNION',
          operands: [
            { op: 'BOX', origin: [-70, -30, 0], width: 140, depth: 60, height: 16 },
            { op: 'BOX', origin: [-30, -20, 16], width: 60, depth: 40, height: 40 },
            { op: 'CYLINDER', base: [0, 25, 56], radius: 35, height: 50, segments: 48, axis: [0, -1, 0] },
            {
              op: 'EXTRUDE',
              profile: [
                [30, 4, 16],
                [45, 4, 16],
                [30, 4, 42],
              ],
              height: 8,
              axis: [0, -1, 0],
            },
            {
              op: 'EXTRUDE',
              profile: [
                [-30, 4, 16],
                [-45, 4, 16],
                [-30, 4, 42],
              ],
              height: 8,
              axis: [0, -1, 0],
            },
          ],
        },
        { op: 'CYLINDER', base: [0, 40, 56], radius: 20, height: 80, segments: 48, axis: [0, -1, 0] },
        { op: 'CYLINDER', base: [55, 0, -5], radius: 6.5, height: 30, segments: 48, axis: [0, 0, 1] },
        { op: 'CYLINDER', base: [-55, 0, -5], radius: 6.5, height: 30, segments: 48, axis: [0, 0, 1] },
        { op: 'CYLINDER', base: [0, 0, 80], radius: 3, height: 20, segments: 48, axis: [0, 0, 1] },
      ],
    },
    edges: [{ at: [70, -30, 8] }, { at: [70, 30, 8] }, { at: [-70, -30, 8] }, { at: [-70, 30, 8] }],
    radius: 10,
  },
  edges: [{ at: [2.5025284862279112e-14, -25, 36], base: [1.360813867952888e-10, -24.822571141017026, 35.999999997924206] }],
  d1: 1.5,
  d2: 1.5,
} as unknown as SolidProps

const VIEWS: Record<string, ProjBasis> = {
  front: { right: [1, 0, 0], up: [0, 0, 1], out: [0, -1, 0] },
  top: { right: [1, 0, 0], up: [0, 1, 0], out: [0, 0, 1] },
  right: { right: [0, 1, 0], up: [0, 0, 1], out: [1, 0, 0] },
  left: { right: [0, -1, 0], up: [0, 0, 1], out: [-1, 0, 0] },
}
type P2 = [number, number]
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const to2 = (b: ProjBasis, p: Vec3): P2 => [dot(p, b.right), dot(p, b.up)]

/** Distancia de un punto a los trazos (rectas, arcos y círculos) de una clase (visible u oculta). */
function distTo(items: ProjItem[], q: P2): number {
  let best = Infinity
  for (const it of items) {
    if (it.kind === 'line') {
      const [dx, dy] = [it.b[0] - it.a[0], it.b[1] - it.a[1]]
      const l2 = dx * dx + dy * dy
      const t = l2 > 0 ? Math.max(0, Math.min(1, ((q[0] - it.a[0]) * dx + (q[1] - it.a[1]) * dy) / l2)) : 0
      best = Math.min(best, Math.hypot(q[0] - it.a[0] - dx * t, q[1] - it.a[1] - dy * t))
      continue
    }
    const r = Math.abs(Math.hypot(q[0] - it.c[0], q[1] - it.c[1]) - it.r)
    if (it.kind === 'circle') best = Math.min(best, r)
    else {
      const ccw = (x: number) => ((x % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)
      const a = Math.atan2(q[1] - it.c[1], q[0] - it.c[0])
      if (ccw(a - it.a0) <= ccw(it.a1 - it.a0) + 1e-9) best = Math.min(best, r)
      else for (const e of [it.a0, it.a1]) best = Math.min(best, Math.hypot(q[0] - it.c[0] - it.r * Math.cos(e), q[1] - it.c[1] - it.r * Math.sin(e)))
    }
  }
  return best
}

let k: OcctKernel
let mesh: Mesh
let hints: CircleHint[]
let lines: Array<[Vec3, Vec3]>
beforeAll(async () => {
  k = await OcctKernel.init()
  const out = evalSolid(k, SOPORTE)
  const P = out.mesh.positions
  const vertices: Vec3[] = []
  for (let i = 0; i < P.length; i += 3) vertices.push([P[i], P[i + 1], P[i + 2]])
  const faces: number[][] = []
  for (let i = 0; i < out.mesh.indices.length; i += 3) faces.push([out.mesh.indices[i], out.mesh.indices[i + 1], out.mesh.indices[i + 2]])
  mesh = { vertices, faces, surf: out.mesh.triGroup }
  const edges = out.mesh.edges ?? []
  hints = edges.flatMap((e) => (e.kind === 'circle' && e.c && e.n && e.r ? [{ c: e.c, n: e.n, r: e.r }] : []))
  lines = edges.filter((e) => e.kind === 'line').map((e) => [e.pts.slice(0, 3) as Vec3, e.pts.slice(-3) as Vec3])
}, 60_000)

describe('Vistas del soporte de rodamiento con el núcleo exacto', () => {
  it.each(Object.keys(VIEWS))('%s: las aristas rectas del modelo paralelas al papel quedan cubiertas', (name) => {
    const b = VIEWS[name]
    // Como VIEWBASE: con las ocultas y las aristas tangentes (las rectas que bordean los empalmes también son del modelo).
    const items = flatshotItems([mesh], hints, b, { showObscured: true, tangential: true })
    let total = 0
    const missing: P2[] = []
    for (const [p, q] of lines) {
      const d: Vec3 = [q[0] - p[0], q[1] - p[1], q[2] - p[2]]
      const len = Math.hypot(...d)
      if (len < 1 || Math.abs(dot(d, b.out)) > len * 1e-4) continue
      for (let i = 1; i < 20; i++) {
        const s = to2(b, [p[0] + (d[0] * i) / 20, p[1] + (d[1] * i) / 20, p[2] + (d[2] * i) / 20])
        total++
        if (distTo(items, s) > 0.05) missing.push(s)
      }
    }
    expect(total).toBeGreaterThan(100)
    expect(missing).toEqual([])
  })

  it('planta: los empalmes R10 salen enteros (un arco visible por esquina) y la oculta del agujero en x = ±20', () => {
    const items = flatshotItems([mesh], hints, VIEWS.top, { showObscured: true, tangential: false })
    const fillets = items.filter((it) => it.kind === 'arc' && !it.hidden && Math.abs(it.r - 10) < 1e-3)
    expect(fillets).toHaveLength(4)
    for (const x of [-20, 20]) {
      const hole = items.filter((it) => it.kind === 'line' && it.hidden && Math.abs(it.a[0] - x) < 0.05 && Math.abs(it.b[0] - x) < 0.05)
      expect(hole.reduce((s, it) => s + (it.kind === 'line' ? Math.abs(it.b[1] - it.a[1]) : 0), 0)).toBeGreaterThan(45)
    }
  })

  it('alzado y laterales: los extremos de la base (silueta de los empalmes) salen de punta a punta', () => {
    for (const [name, end] of [
      ['front', 70],
      ['right', 30],
      ['left', 30],
    ] as const) {
      const items = flatshotItems([mesh], hints, VIEWS[name], { showObscured: true, tangential: false })
      for (const u of [-end, end]) {
        for (const v of [1, 8, 15])
          expect(
            distTo(
              items.filter((it) => !it.hidden),
              [u, v],
            ),
            `${name} u=${u} v=${v}`,
          ).toBeLessThan(0.05)
      }
    }
  })
})
