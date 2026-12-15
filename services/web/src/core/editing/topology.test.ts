import { describe, expect, it } from 'vitest'
import '../../render/csg'
import type { SolidProps } from '../document/types'
import { buildTopology, weld, edgeChain, edgeLoop, edgeMidpoint, endTangent, nearestEdge, rayEdge, solidTopology } from './topology'

const box: SolidProps = { op: 'BOX', origin: [0, 0, 0], width: 10, depth: 10, height: 10 }
const cyl: SolidProps = { op: 'CYLINDER', base: [0, 0, 0], radius: 5, height: 10, segments: 48 }

describe('topología derivada de la malla', () => {
  it('caja: 6 caras y 12 aristas rectas convexas', () => {
    const t = solidTopology(box)
    expect(t).not.toBeNull()
    expect(t?.faceCount).toBe(6)
    expect(t?.edges).toHaveLength(12)
    expect(t?.edges.every((e) => e.kind === 'line' && e.convex)).toBe(true)
  })

  it('cilindro: 3 caras y 2 bordes circulares', () => {
    const t = solidTopology(cyl)
    expect(t?.faceCount).toBe(3)
    expect(t?.edges).toHaveLength(2)
    expect(t?.edges.every((e) => e.kind === 'circle' && e.closed && e.convex)).toBe(true)
  })

  it('caja menos caja: aristas cóncavas en el escalón y T-junctions resueltas', () => {
    const step: SolidProps = {
      op: 'SUBTRACT',
      operands: [box, { op: 'BOX', origin: [5, -1, 5], width: 6, depth: 12, height: 6 }],
    }
    const t = solidTopology(step)
    expect(t?.faceCount).toBe(8)
    expect(t?.edges).toHaveLength(18)
    expect(t?.edges.filter((e) => !e.convex)).toHaveLength(1)
    const inner = t?.edges.find((e) => !e.convex)
    expect(inner?.kind).toBe('line')
  })

  it('picking por punto y por rayo, punto medio y lazo de cara', () => {
    const t = solidTopology(box)
    if (!t) throw new Error('sin topología')
    const near = nearestEdge(t, [5, 0.3, 10.2])
    expect(near?.dist).toBeCloseTo(Math.hypot(0.3, 0.2))
    const mid = edgeMidpoint(t.edges[near?.edge ?? 0])
    expect(mid).toEqual([5, 0, 10])
    // Rayo vertical desde arriba sobre el borde y = 0: la arista superior (z = 10) es la más cercana.
    const hit = rayEdge(t, [5, 0.05, 50], [0, 0, -1], 0.1)
    expect(hit?.point[2]).toBeCloseTo(10)
    const e = t.edges[hit?.edge ?? 0]
    const top = e.faces.find((f) => t.edges.filter((x) => x.faces.includes(f)).length === 4) ?? -1
    expect(edgeLoop(t, hit?.edge ?? 0, top)).toHaveLength(4)
    expect(edgeChain(t, hit?.edge ?? 0)).toHaveLength(1)
  })
})

describe('picking de aristas como el pickbox del CAD clásico (revisión 2026-10-13)', () => {
  it('gana la arista más cercana al cursor aunque otra dentro de la tolerancia esté más cerca de la cámara', () => {
    const t = solidTopology(box)
    if (!t) throw new Error('sin topología')
    // Vista ISO SE: el cursor está exactamente sobre la arista vertical (10, 10, z) a media altura; la
    // arista superior (x = 10, z = 10) pasa a menos de la tolerancia y más cerca del observador.
    const d: [number, number, number] = [-1 / Math.sqrt(3), 1 / Math.sqrt(3), -1 / Math.sqrt(3)]
    const p: [number, number, number] = [10, 10, 5]
    const o: [number, number, number] = [p[0] - d[0] * 100, p[1] - d[1] * 100, p[2] - d[2] * 100]
    const hit = rayEdge(t, o, d, 6)
    const e = t.edges[hit?.edge ?? 0]
    expect(edgeMidpoint(e)).toEqual([10, 10, 5])
  })

  it('en estilos sombreados no se toma una arista tapada por el sólido; en alambre, sí', () => {
    const t = solidTopology(box)
    if (!t) throw new Error('sin topología')
    // Desde SE (+x, −y, +z) la arista vertical trasera (0, 10, z) queda detrás de la caja.
    const d: [number, number, number] = [-1 / Math.sqrt(3), 1 / Math.sqrt(3), -1 / Math.sqrt(3)]
    const p: [number, number, number] = [0, 10, 5]
    const o: [number, number, number] = [p[0] - d[0] * 100, p[1] - d[1] * 100, p[2] - d[2] * 100]
    const shaded = rayEdge(t, o, d, 0.5)
    if (shaded) expect(edgeMidpoint(t.edges[shaded.edge])).not.toEqual([0, 10, 5])
    const wire = rayEdge(t, o, d, 0.5, true)
    expect(edgeMidpoint(t.edges[wire?.edge ?? 0])).toEqual([0, 10, 5])
  })

  it('el borde de un agujero en una caja es una sola arista cerrada (tramos unidos por bridgeGaps)', () => {
    const holed: SolidProps = {
      op: 'SUBTRACT',
      operands: [
        { op: 'BOX', origin: [-20, -20, 0], width: 40, depth: 40, height: 10 },
        { op: 'CYLINDER', base: [0, 0, -5], radius: 6, height: 20, segments: 48 },
      ],
    }
    const t = solidTopology(holed)
    if (!t) throw new Error('sin topología')
    const rims = t.edges.filter((e) => e.closed && e.pts.every((q) => Math.abs(Math.hypot(q[0], q[1]) - 6) < 0.1))
    expect(rims).toHaveLength(2) // arriba y abajo, cada uno entero
  })
})

describe('tangente en el extremo de una arista facetada', () => {
  it('arco de esfera menos caja: la del círculo, no la del último tramo (girada medio paso)', () => {
    const cut: SolidProps = {
      op: 'SUBTRACT',
      operands: [
        { op: 'SPHERE', center: [0, 0, 0], radius: 10, segments: 48 },
        { op: 'BOX', origin: [0, 0, 0], width: 20, depth: 20, height: 20 },
      ],
    }
    const t = solidTopology(cut)
    if (!t) throw new Error('sin topología')
    // El arco de la pared x=0 (y² + z² = 100) termina en (0, 0, 10): la tangente de salida es exactamente −y.
    const arc = t.edges.find((e) => !e.closed && e.pts.every((q) => Math.abs(q[0]) < 1e-6 && Math.abs(Math.hypot(q[1], q[2]) - 10) < 1e-3))
    if (!arc) throw new Error('sin arco')
    const end = arc.pts[0][2] > arc.pts[arc.pts.length - 1][2] ? 0 : 1
    const out = endTangent(arc, end)
    expect(out[1]).toBeCloseTo(-1, 4)
    expect(Math.abs(out[2])).toBeLessThan(1e-3)
    // Una arista recta sigue dando su propia dirección.
    const line = t.edges.find((e) => e.kind === 'line')
    if (!line) throw new Error('sin recta')
    const [a, b] = [line.pts[line.pts.length - 2], line.pts[line.pts.length - 1]]
    const d = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])
    expect(endTangent(line, 1)).toEqual([(b[0] - a[0]) / d, (b[1] - a[1]) / d, (b[2] - a[2]) / d])
  })
})

describe('malla importada: caras invertidas (opción orient) y medias aristas sueltas (opción open)', () => {
  /** Sopa de triángulos de una caja 10×10×10 (2 por cara, antihorarios desde afuera); `flipTop` invierte la de arriba. */
  function boxSoup(flipTop: boolean): number[] {
    const p = (x: number, y: number, z: number) => [x * 10, y * 10, z * 10]
    const quad = (a: number[], b: number[], c: number[], d: number[]) => [...a, ...b, ...c, ...a, ...c, ...d]
    const top = flipTop ? quad(p(0, 0, 1), p(0, 1, 1), p(1, 1, 1), p(1, 0, 1)) : quad(p(0, 0, 1), p(1, 0, 1), p(1, 1, 1), p(0, 1, 1))
    return [
      ...quad(p(0, 0, 0), p(0, 1, 0), p(1, 1, 0), p(1, 0, 0)),
      ...top,
      ...quad(p(0, 0, 0), p(1, 0, 0), p(1, 0, 1), p(0, 0, 1)),
      ...quad(p(0, 1, 0), p(0, 1, 1), p(1, 1, 1), p(1, 1, 0)),
      ...quad(p(0, 0, 0), p(0, 0, 1), p(0, 1, 1), p(0, 1, 0)),
      ...quad(p(1, 0, 0), p(1, 1, 0), p(1, 1, 1), p(1, 0, 1)),
    ]
  }

  it('sin orientar, la cara invertida no se empareja con sus vecinas y pierde sus 4 aristas', () => {
    const t = buildTopology(boxSoup(true), null, undefined, false, { open: true })
    expect(t.edges).toHaveLength(8)
    expect(t.open).toHaveLength(8) // los 4 lados de la tapa, vistos desde cada cara
  })

  it('orientada: 6 caras, 12 aristas convexas y ninguna media arista suelta; conserva el sentido de la mayoría', () => {
    const t = buildTopology(boxSoup(true), null, undefined, false, { orient: true, open: true })
    expect(t.faceCount).toBe(6)
    expect(t.edges).toHaveLength(12)
    expect(t.edges.every((e) => e.convex)).toBe(true)
    expect(t.open).toEqual([])
    // La tapa quedó con la normal hacia afuera (+Z), como las otras cinco.
    const top = t.tris.findIndex((tri) => tri.every((v) => t.verts[v][2] === 10))
    expect(t.normals[top][2]).toBeCloseTo(1, 9)
  })

  it('sin las opciones no cambia nada (sólidos de Cota): no devuelve medias aristas sueltas', () => {
    expect(buildTopology(boxSoup(false)).open).toBeUndefined()
  })
})

describe('superficie de cada triángulo después de descartar astillas', () => {
  it('con una astilla en el triángulo 0, `triSurf` sigue a los triángulos que quedan', () => {
    // Triángulo 0: astilla (superficie 9). Después, un cuadrado de superficie 1 y otro, al lado y doblado, de superficie 2.
    const tri = (a: number[], b: number[], c: number[]) => [...a, ...b, ...c]
    const pos = [
      ...tri([0, 0, 0], [10, 0, 0], [5, 1e-12, 0]),
      ...tri([0, 0, 0], [10, 0, 0], [10, 10, 0]),
      ...tri([0, 0, 0], [10, 10, 0], [0, 10, 0]),
      ...tri([10, 0, 0], [20, 0, 5], [20, 10, 5]),
      ...tri([10, 0, 0], [20, 10, 5], [10, 10, 0]),
    ]
    const surf = [9, 1, 1, 2, 2]
    const t = buildTopology(pos, surf)
    expect(t.tris).toHaveLength(4)
    expect(t.triSurf).toHaveLength(4)
    // Cada triángulo de la topología tiene la superficie del triángulo de la malla con sus mismos vértices.
    const key = (p: number[]) => p.map((x) => x.toFixed(6)).join(',')
    const surfOf = new Map<string, number>()
    for (let i = 0; i < surf.length; i++) {
      const vs = [0, 1, 2].map((k) => key(pos.slice(i * 9 + k * 3, i * 9 + k * 3 + 3)))
      surfOf.set(vs.sort().join('|'), surf[i])
    }
    t.tris.forEach((tr, i) => expect(t.triSurf![i]).toBe(surfOf.get(tr.map((v) => key(t.verts[v])).sort().join('|'))))
    expect(buildTopology(pos).triSurf).toBeUndefined()
  })
})

describe('soldado de vértices con clave exacta', () => {
  /** El soldado de antes: siempre por el hash espacial (celdas de lado `tol`, 27 vecinas, primer punto a ≤ tol). */
  function weldRef(pos: ArrayLike<number>, tol: number): { verts: number[][]; idx: number[] } {
    const verts: number[][] = []
    const idx: number[] = []
    const map = new Map<number, number[]>()
    const c = (v: number) => Math.floor(v / tol)
    const key = (i: number, j: number, k: number) => ((i * 73856093) ^ (j * 19349663) ^ (k * 83492791)) | 0
    for (let p = 0; p + 2 < pos.length; p += 3) {
      const v = [pos[p], pos[p + 1], pos[p + 2]]
      let id = -1
      search: for (let di = -1; di <= 1; di++)
        for (let dj = -1; dj <= 1; dj++)
          for (let dk = -1; dk <= 1; dk++)
            for (const q of map.get(key(c(v[0]) + di, c(v[1]) + dj, c(v[2]) + dk)) ?? [])
              if (Math.hypot(verts[q][0] - v[0], verts[q][1] - v[1], verts[q][2] - v[2]) <= tol) {
                id = q
                break search
              }
      if (id < 0) {
        id = verts.length
        verts.push(v)
        const k = key(c(v[0]), c(v[1]), c(v[2]))
        map.set(k, [...(map.get(k) ?? []), id])
      }
      idx.push(id)
    }
    return { verts, idx }
  }

  /** Generador determinista (sin `Math.random`, para que un fallo se repita). */
  function rng(seed: number): () => number {
    let s = seed >>> 0
    return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32)
  }

  it('da los mismos vértices e índices que el soldado de antes: puntos repetidos, casi repetidos y entre dos', () => {
    const tol = 1e-3
    for (const seed of [1, 2, 3, 7, 42]) {
      const r = rng(seed)
      const base: number[][] = Array.from({ length: 400 }, () => [r() * 2, r() * 2, r() * 2].map((x) => Math.round(x / (tol * 1.5)) * tol * 1.5))
      const pos: number[] = []
      for (let i = 0; i < 6000; i++) {
        const b = base[Math.floor(r() * base.length)]
        const kind = r()
        // Exacto (lo común en una sopa), corrido menos de tol, corrido entre tol y 2·tol, o -0 en vez de 0.
        const jitter = kind < 0.6 ? 0 : kind < 0.85 ? tol * 0.9 : tol * 1.6
        pos.push(...b.map((x) => (kind > 0.97 && x === 0 ? -0 : x + (r() - 0.5) * jitter)))
      }
      const got = weld(new Float32Array(pos), tol)
      const ref = weldRef(new Float32Array(pos), tol)
      expect(got.idx).toEqual(ref.idx)
      expect(got.verts).toEqual(ref.verts)
    }
  })

  it('buildTopology de una caja y un cilindro no cambia', () => {
    for (const s of [box, cyl]) {
      const t = solidTopology(s)
      expect(t?.verts.length).toBeGreaterThan(0)
      expect(t?.faceCount).toBe(s === box ? 6 : 3)
    }
  })
})

describe('caras exactas: un empalme teselado grueso es una sola cara', () => {
  // Cuarto de cilindro de radio 2 a lo largo de x con tres rieles (0°, 45° y 90°): las facetas de cada lado del riel del
  // medio se doblan 45°, más que el umbral de cara suave (25°).
  const rail = (deg: number, x: number): number[] => {
    const a = (deg * Math.PI) / 180
    return [x, 2 * Math.cos(a), 2 * Math.sin(a)]
  }
  const pos: number[] = []
  for (const [d0, d1] of [[0, 45], [45, 90]])
    for (const x of [0, 10, 20]) pos.push(...rail(d0, x), ...rail(d0, x + 10), ...rail(d1, x), ...rail(d1, x), ...rail(d0, x + 10), ...rail(d1, x + 10))
  const surf = new Array(pos.length / 9).fill(1)

  it('con las caras del núcleo exacto: una cara, sin aristas adentro', () => {
    const t = buildTopology(pos, surf, undefined, true)
    expect(t.faceCount).toBe(1)
    expect(t.edges).toHaveLength(0)
  })

  it('sin caras exactas sigue partida en el doblez', () => {
    const t = buildTopology(pos, surf)
    expect(t.faceCount).toBe(2)
    expect(t.edges).toHaveLength(1)
  })
})
