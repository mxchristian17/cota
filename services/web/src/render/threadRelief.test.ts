import { describe, expect, it } from 'vitest'
import type { SolidProps } from '../core/document/types'
import { partBlock } from '../core/parts/library'
import { solidThreads } from '../core/thread/geometry'
import { threadInfo, THREADS } from '../core/thread/tables'
import type { Vec3 } from '../core/math'
import { solidGeometry } from './csg'
import type { Soup } from './faceLooks'
import { finestPitch, threadProfile, withThreads } from './threadRelief'

function soupOf(p: SolidProps): Soup {
  const g = solidGeometry(p)
  const index = g.getIndex()?.array ?? null
  const surf = g.getAttribute('surf')?.array
  return { pos: g.getAttribute('position').array, nor: g.getAttribute('normal').array, index, face: (t) => (surf ? surf[index ? index[3 * t] : 3 * t] : 0), origin: [0, 0, 0] }
}
const solid = (family: string, size: string, length?: number): SolidProps => (partBlock({ family, size, length }).entities[0].props as SolidProps)
const volume = ({ pos: v, index }: Soup): number => {
  let sum = 0
  const n = index ? index.length : v.length / 3
  const at = (i: number): Vec3 => [0, 1, 2].map((a) => v[3 * (index ? index[i] : i) + a]) as Vec3
  for (let i = 0; i < n; i += 3) {
    const [a, b, c] = [at(i), at(i + 1), at(i + 2)]
    sum += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6
  }
  return sum
}

describe('Filetes de una rosca en la imagen', () => {
  it('el perfil cierra en un paso y llega a la profundidad de la norma', () => {
    for (const series of ['M', 'MF', 'BSW', 'BSP', 'TR'] as const) for (const internal of [false, true]) {
      const p = threadProfile({ series, internal })
      expect(p[0]).toEqual([0, 0])
      expect(p[p.length - 1]).toEqual([1, 0])
      for (let i = 1; i < p.length; i++) expect(p[i][0]).toBeGreaterThan(p[i - 1][0])
      expect(Math.max(...p.map(([, h]) => h))).toBeGreaterThan(0.49)
    }
    // Métrica: cresta de P/8 y fondo en d3.
    expect(threadProfile({ series: 'M', internal: false })[1][0]).toBeCloseTo(0.125, 2)
  })

  it('un bulón: la caña queda entre el fondo y la cresta, cerrada, y con la luz hacia afuera', () => {
    const p = solid('ISO4017', 'M8', 40)
    const s = soupOf(p)
    const { soup, from } = withThreads(s, solidThreads(p))!
    const n = soup.pos.length / 9
    expect(from).toHaveLength(n)
    let [low, high, turned] = [Infinity, 0, 0]
    for (let i = 0; i < soup.pos.length; i += 3) {
      const [x, y, z] = [soup.pos[i], soup.pos[i + 1], soup.pos[i + 2]]
      if (z > -34 && z < -10) {
        const r = Math.hypot(x, y)
        low = Math.min(low, r)
        high = Math.max(high, r)
        if (soup.nor[i] * x + soup.nor[i + 1] * y < 0) turned++
      }
      expect(Math.hypot(soup.nor[i], soup.nor[i + 1], soup.nor[i + 2])).toBeCloseTo(1, 4)
    }
    expect(low).toBeCloseTo(6.466 / 2, 2)
    expect(high).toBeCloseTo(4, 3)
    expect(turned).toBe(0)
    // Sale el material de los filetes: la sección media queda entre el diámetro de fondo y el exterior.
    const [before, after] = [volume(s), volume(soup)]
    const mean = Math.sqrt((16 * Math.PI * 37 - (before - after)) / (Math.PI * 37)) * 2
    expect(mean).toBeGreaterThan(7)
    expect(mean).toBeLessThan(7.45)
  })

  it('la rosca corre hacia la derecha: subiendo por ella se gira al revés del reloj', () => {
    const p = solid('ISO4017', 'M20', 60)
    const { soup } = withThreads(soupOf(p), solidThreads(p))!
    // Crestas (radio máximo) lejos de las puntas: z - paso·ángulo es constante en cada una.
    const phase = (sign: number): number[] => {
      const out: number[] = []
      for (let i = 0; i < soup.pos.length; i += 3) {
        const [x, y, z] = [soup.pos[i], soup.pos[i + 1], soup.pos[i + 2]]
        if (z < -20 && z > -40 && Math.hypot(x, y) > 9.99) out.push((((z - (sign * 2.5 * Math.atan2(y, x)) / (2 * Math.PI)) % 2.5) + 2.5) % 2.5)
      }
      return out
    }
    const width = (list: number[]): number => new Set(list.map((v) => Math.floor(v / 0.25))).size
    expect(width(phase(1))).toBeLessThanOrEqual(3)
    expect(width(phase(-1))).toBeGreaterThan(8)
  })

  it('una tuerca: los filetes entran en el material', () => {
    const p = solid('ISO4032', 'M8')
    const s = soupOf(p)
    const { soup } = withThreads(s, solidThreads(p))!
    expect(volume(soup)).toBeLessThan(volume(s))
    const deep = Math.max(...Array.from({ length: soup.pos.length / 3 }, (_, i) => (Math.abs(soup.pos[3 * i + 2] - 3.4) < 1.2 && Math.hypot(soup.pos[3 * i], soup.pos[3 * i + 1]) < 5 ? Math.hypot(soup.pos[3 * i], soup.pos[3 * i + 1]) : 0)))
    expect(deep).toBeCloseTo(4, 2)
  })

  it('una cara cortada por una chaveta queda convencional, y una rosca corta se desvanece sin chaflán', () => {
    const axis = { base: [0, 0, 0], axis: [0, 0, 1], ref: [1, 0, 0], segments: 48 } as const
    const rod: SolidProps = { op: 'REVOLVE', ...axis, base: [0, 0, 0], axis: [0, 0, 1], ref: [1, 0, 0], profile: [[0, 0], [5, 0], [5, 30], [0, 30]] }
    const spec = THREADS.M.find((t) => t.designation === 'M10')!
    const thread = { a: [0, 0, 10], b: [0, 0, 20], rim: [5, 0, 10], info: threadInfo(spec, false) } as const
    const threads = [{ ...thread, a: [...thread.a] as Vec3, b: [...thread.b] as Vec3, rim: [...thread.rim] as Vec3 }]
    const made = withThreads(soupOf(rod), threads)!.soup
    const radii = Array.from({ length: made.pos.length / 3 }, (_, i) => [Math.hypot(made.pos[3 * i], made.pos[3 * i + 1]), made.pos[3 * i + 2]]).filter(([r]) => r > 1)
    for (const [r, z] of radii) if (z <= 10 || z >= 20) expect(r).toBeCloseTo(5, 3)
    expect(Math.min(...radii.map(([r]) => r))).toBeCloseTo(4.08, 2)
    const keyed: SolidProps = { op: 'SUBTRACT', operands: [rod, { op: 'BOX', origin: [3, -1, -1], width: 3, depth: 2, height: 32 }] }
    expect(withThreads(soupOf(keyed), threads)).toBeNull()
    expect(finestPitch(threads)).toBe(1.5)
  })
})
