import { describe, expect, it } from 'vitest'
import { acisSamples } from '../../test/acisSamples'
import { acisBox } from '../editing/brepLeaf'
import { acisEdges } from './acis'
import { acisDisplay, acisFormat, boxOf, displayWire, importedBrep, type BrepDisplay, type ImportedBrep } from './importedBrep'
import { sabWithTransform } from './acisWrite'

const sab = acisSamples('sample_AC1032.dwg')
const sat = acisSamples('sample_AC1015.dwg')
const cube = sab.find((s) => s.type === 'Solid3D')!.data

describe('sólidos importados en el hilo de lectura', () => {
  it('lo que se dibuja: triángulos con la cara del modelo de cada uno, las aristas del modelo y su caja', () => {
    const d = acisDisplay(cube)!
    expect(d.display.tri.length % 3).toBe(0)
    expect(d.display.faceOf.length).toBe(d.display.tri.length / 3)
    // El cubo: 6 caras y 12 aristas.
    expect(new Set(d.display.faceOf).size).toBe(6)
    expect(d.display.wireCounts.length).toBe(12)
    expect(displayWire(d.display)).toEqual(acisEdges(cube))
    // La misma caja que la de la hoja (`acisBox`), sin leer el modelo dos veces.
    expect(d.box).toEqual(acisBox(cube))
  })

  it('formato SAB o SAT; un mismo modelo se arma una vez y sus bytes se copian', () => {
    expect(acisFormat(cube)).toBe('sab')
    expect(acisFormat(sat[0].data)).toBe('sat')
    const known: Record<string, ImportedBrep> = {}
    const a = importedBrep(cube, false, known)!
    expect(a.brep.bytes).toEqual(cube)
    expect(a.brep.bytes.buffer).not.toBe(cube.buffer) // se transfiere sola, sin el archivo entero
    known[a.ref] = a.brep
    expect(importedBrep(cube, false, known)!.brep).toBe(a.brep)
    // En un teléfono, malla más liviana.
    const light = importedBrep(sab[2].data, true)!
    const full = importedBrep(sab[2].data, false)!
    expect(light.brep.display.tri.length).toBeLessThanOrEqual(full.brep.display.tri.length)
  })

  it('la caja: la de las aristas más lo que la malla abomba cerca; lo que se sale lejos no cuenta', () => {
    const edges = [
      [
        [0, 0, 0],
        [1, 0, 0],
        [1, 1, 0],
        [0, 1, 0],
      ] as [number, number, number][],
    ]
    const verts = new Float64Array([0.5, 0.5, 0.2, 100, 100, 100])
    expect(boxOf(edges, verts)).toEqual([
      [0, 0, 0],
      [1, 1, 0.2],
    ])
    // Sin aristas (una esfera entera), la de la malla; con el ruido de punto flotante limpio.
    expect(
      boxOf(
        [],
        [
          [0.1 + 0.2, 0, 0],
          [1, 1, 1],
        ],
      ),
    ).toEqual([
      [0.3, 0, 0],
      [1, 1, 1],
    ])
  })
})

/** Por triángulo, cuánto coincide la normal de sus vértices con la de su orientación (1: igual; −1: al revés). */
function normalAgreement(d: BrepDisplay): number[] {
  const { pos: P, nor: N, tri } = d
  const out: number[] = []
  for (let t = 0; t < tri.length; t += 3) {
    const [a, b, c] = [tri[t] * 3, tri[t + 1] * 3, tri[t + 2] * 3]
    const u = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]]
    const v = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]]
    const g = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    const gl = Math.hypot(g[0], g[1], g[2])
    if (gl < 1e-12) continue
    const n = [N![a] + N![b] + N![c], N![a + 1] + N![b + 1] + N![c + 1], N![a + 2] + N![b + 2] + N![c + 2]]
    out.push((g[0] * n[0] + g[1] * n[1] + g[2] * n[2]) / gl / (Math.hypot(n[0], n[1], n[2]) || 1))
  }
  return out
}

describe('normales exactas de la superficie en lo que se dibuja', () => {
  const solids = [...sab, ...sat].filter((x) => x.type === 'Solid3D')

  it('una por vértice, unitarias y hacia afuera como los triángulos (todas las piezas de ejemplo)', () => {
    expect(solids.length).toBeGreaterThan(1)
    for (const { data } of solids) {
      const d = acisDisplay(data)!.display
      expect(d.nor!.length).toBe(d.pos.length)
      for (let i = 0; i < d.nor!.length; i += 3) expect(Math.hypot(d.nor![i], d.nor![i + 1], d.nor![i + 2])).toBeCloseTo(1, 5)
      const agree = normalAgreement(d)
      expect(Math.min(...agree)).toBeGreaterThan(0.5)
    }
  })

  it('en el cubo, la de cada cara plana; reflejado sigue hacia afuera', () => {
    const d = acisDisplay(cube)!.display
    expect(Math.min(...normalAgreement(d))).toBeCloseTo(1, 6)
    const mirrored = sabWithTransform(cube, [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0])!
    const r = acisDisplay(mirrored)!.display
    expect(Math.min(...normalAgreement(r))).toBeCloseTo(1, 6)
  })
})
