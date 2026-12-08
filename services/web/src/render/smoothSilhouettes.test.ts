import { describe, expect, it } from 'vitest'
import { smoothSilhouettes, type SmoothMesh, type SilhouetteView } from './smoothSilhouettes'

/** Cilindro de eje Z (radio r, alto h, n lados) como lo dibuja una pieza importada: lado suave y tapas planas aparte. */
function cylinder(r: number, h: number, n = 64): SmoothMesh {
  const pos: number[] = []
  const nor: number[] = []
  const idx: number[] = []
  const v = (x: number, y: number, z: number, nx: number, ny: number, nz: number) => {
    pos.push(x, y, z)
    nor.push(nx, ny, nz)
    return pos.length / 3 - 1
  }
  const side: Array<[number, number]> = []
  for (let k = 0; k < n; k++) {
    const a = (2 * Math.PI * k) / n
    const [c, s] = [Math.cos(a), Math.sin(a)]
    side.push([v(r * c, r * s, 0, c, s, 0), v(r * c, r * s, h, c, s, 0)])
  }
  for (let k = 0; k < n; k++) {
    const [b0, t0] = side[k]
    const [b1, t1] = side[(k + 1) % n]
    idx.push(b0, b1, t1, b0, t1, t0)
  }
  for (const [z, nz] of [
    [0, -1],
    [h, 1],
  ]) {
    const c = v(0, 0, z, 0, 0, nz)
    const ring: number[] = []
    for (let k = 0; k < n; k++) {
      const a = (2 * Math.PI * k) / n
      ring.push(v(r * Math.cos(a), r * Math.sin(a), z, 0, 0, nz))
    }
    for (let k = 0; k < n; k++) idx.push(...(nz > 0 ? [c, ring[k], ring[(k + 1) % n]] : [c, ring[(k + 1) % n], ring[k]]))
  }
  return { pos, nor, idx }
}

/** Prisma (caja) de caras planas con sus normales. */
function box(a: number, b: number, c: number): SmoothMesh {
  const pos: number[] = []
  const nor: number[] = []
  const idx: number[] = []
  const faces: Array<[number[], number[][]]> = [
    [[0, 0, -1], [[0, 0, 0], [a, 0, 0], [a, b, 0], [0, b, 0]]],
    [[0, 0, 1], [[0, 0, c], [a, 0, c], [a, b, c], [0, b, c]]],
    [[0, -1, 0], [[0, 0, 0], [a, 0, 0], [a, 0, c], [0, 0, c]]],
    [[0, 1, 0], [[0, b, 0], [a, b, 0], [a, b, c], [0, b, c]]],
    [[-1, 0, 0], [[0, 0, 0], [0, b, 0], [0, b, c], [0, 0, c]]],
    [[1, 0, 0], [[a, 0, 0], [a, b, 0], [a, b, c], [a, 0, c]]],
  ]
  for (const [n, q] of faces) {
    const base = pos.length / 3
    for (const p of q) {
      pos.push(...p)
      nor.push(...n)
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }
  return { pos, nor, idx }
}

function segments(m: SmoothMesh, view: SilhouetteView): Array<[number[], number[]]> {
  const out: number[] = []
  const n = smoothSilhouettes(m, view, out)
  expect(out.length).toBe(n * 6)
  const segs: Array<[number[], number[]]> = []
  for (let i = 0; i < out.length; i += 6) segs.push([out.slice(i, i + 3), out.slice(i + 3, i + 6)])
  return segs
}

const len = ([a, b]: [number[], number[]]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
const unit = (x: number, y: number, z: number): [number, number, number] => {
  const l = Math.hypot(x, y, z)
  return [x / l, y / l, z / l]
}

describe('smoothSilhouettes', () => {
  const cyl = cylinder(10, 40)

  it('un cilindro r=10 h=40 visto de frente da sus dos generatrices en x = ±10, de largo total 80', () => {
    const segs = segments(cyl, { dir: [0, -1, 0] }) // FRONT: el observador está en -Y
    expect(segs.length).toBeGreaterThan(0)
    const right = segs.filter(([a]) => a[0] > 0)
    const left = segs.filter(([a]) => a[0] < 0)
    expect(right.length + left.length).toBe(segs.length)
    for (const [side, x] of [
      [right, 10],
      [left, -10],
    ] as const) {
      for (const [a, b] of side) {
        expect(Math.abs(a[0] - x)).toBeLessThanOrEqual(0.01)
        expect(Math.abs(b[0] - x)).toBeLessThanOrEqual(0.01)
        expect(Math.abs(a[1])).toBeLessThanOrEqual(0.01)
      }
      const total = side.reduce((s, g) => s + len(g), 0)
      expect(Math.abs(total - 40)).toBeLessThanOrEqual(0.4)
    }
    const total = segs.reduce((s, g) => s + len(g), 0)
    expect(Math.abs(total - 80)).toBeLessThanOrEqual(0.8)
  })

  it('un prisma no tiene siluetas (sus aristas vivas ya se dibujan)', () => {
    for (const dir of [unit(0, -1, 0), unit(1, -1, 1), unit(0.3, -1, 0.5)]) expect(segments(box(10, 20, 30), { dir })).toHaveLength(0)
    expect(segments(box(10, 20, 30), { eye: [5, -100, 15] })).toHaveLength(0)
  })

  it('visto a lo largo del eje no da ninguna generatriz (la pared queda de canto)', () => {
    expect(segments(cyl, { dir: [0, 0, 1] })).toHaveLength(0)
    expect(segments(cyl, { dir: [0, 0, -1] })).toHaveLength(0)
  })

  it('en una dirección cualquiera, las siluetas siguen sobre el cilindro, paralelas al eje y de largo h cada una', () => {
    const segs = segments(cyl, { dir: unit(0.3, -1, 0.5) })
    const total = segs.reduce((s, g) => s + len(g), 0)
    expect(Math.abs(total - 80)).toBeLessThanOrEqual(0.8)
    for (const [a, b] of segs) {
      for (const p of [a, b]) expect(Math.hypot(p[0], p[1])).toBeGreaterThan(10 * Math.cos(Math.PI / 64) - 1e-6)
      expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeLessThan(0.01) // paralelo al eje
    }
  })

  it('en perspectiva, cada lado da una silueta de largo h tangente desde el ojo', () => {
    const eye: [number, number, number] = [0, -200, 20]
    const segs = segments(cyl, { eye })
    const total = segs.reduce((s, g) => s + len(g), 0)
    expect(Math.abs(total - 80)).toBeLessThanOrEqual(0.8)
    // La tangente desde un punto a 200 del eje toca el círculo con x = ±r·√(1 − (r/d)²).
    const x = 10 * Math.sqrt(1 - (10 / 200) ** 2)
    for (const [a] of segs) expect(Math.abs(Math.abs(a[0]) - x)).toBeLessThan(0.05)
  })

  it('en una malla sin cilindros ni curvas (sólo índices), no agrega nada', () => {
    expect(segments({ pos: [], nor: [], idx: [] }, { dir: [0, -1, 0] })).toHaveLength(0)
  })
})
