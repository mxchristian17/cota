import type { Vec3 } from '../core/math'
import type { BrepProps } from '../core/document/types'
import { brepDisplay } from '../core/document/brepStore'
import { affineDet } from '../core/geom/affine'
import type { BrepDisplay } from '../core/io/importedBrep'
import type { OcctEdge, OcctMesh } from '../core/occt/occtEval'
import { meshRenderFlat, type MeshRender } from './meshBuffers'
import { requestBrepDisplay } from './brepDisplayPool'

/** Lo que se dibuja en los lotes de una hoja `BREP` sola: triángulos indexados con normales y sus aristas exactas. */
export interface BrepRender extends MeshRender {
  edges: Float32Array
}

/** Ángulo de quiebre del sombreado: el de las mallas importadas (dentro de cada cara del modelo; entre caras, siempre). */
const CREASE_DEG = 30

/** Vértices de la malla de la importación con la matriz de la hoja. */
function placedPositions(d: BrepDisplay, m: number[] | undefined): Float64Array {
  if (!m) return d.pos
  const P = d.pos
  const out = new Float64Array(P.length)
  for (let i = 0; i < P.length; i += 3) {
    const x = P[i],
      y = P[i + 1],
      z = P[i + 2]
    out[i] = m[0] * x + m[1] * y + m[2] * z + m[3]
    out[i + 1] = m[4] * x + m[5] * y + m[6] * z + m[7]
    out[i + 2] = m[8] * x + m[9] * y + m[10] * z + m[11]
  }
  return out
}

/**
 * Malla del núcleo con sus normales exactas (por vértice de cada cara): sin promediar triángulos, que en una superficie
 * B-spline o cónica de triángulos largos y finos daba un sombreado arrugado.
 */
function exactRender(P: Float32Array, N: Float32Array, idx: Uint32Array, origin: Vec3): MeshRender {
  const pos = new Float32Array(P.length)
  for (let i = 0; i < P.length; i += 3) {
    pos[i] = P[i] - origin[0]
    pos[i + 1] = P[i + 1] - origin[1]
    pos[i + 2] = P[i + 2] - origin[2]
  }
  return { pos, nor: N, idx }
}

/**
 * La malla de la importación con sus normales exactas (`BrepDisplay.nor`), ubicada con la matriz de la hoja y relativa
 * a `origin`. Las normales pasan por la parte lineal de la matriz; reflejada, la normal de afuera sigue afuera.
 */
function displayRender(d: BrepDisplay, m: number[] | undefined, flip: boolean, origin: Vec3): MeshRender {
  const P = placedPositions(d, m)
  const pos = new Float32Array(P.length)
  for (let i = 0; i < P.length; i += 3) {
    pos[i] = P[i] - origin[0]
    pos[i + 1] = P[i + 1] - origin[1]
    pos[i + 2] = P[i + 2] - origin[2]
  }
  let nor = d.nor!
  if (m) {
    const N = nor
    nor = new Float32Array(N.length)
    for (let i = 0; i < N.length; i += 3) {
      const x = m[0] * N[i] + m[1] * N[i + 1] + m[2] * N[i + 2],
        y = m[4] * N[i] + m[5] * N[i + 1] + m[6] * N[i + 2],
        z = m[8] * N[i] + m[9] * N[i + 1] + m[10] * N[i + 2]
      const l = Math.hypot(x, y, z) || 1
      nor[i] = x / l
      nor[i + 1] = y / l
      nor[i + 2] = z / l
    }
  }
  return { pos, nor, idx: flip ? flipped(d.tri) : d.tri }
}

/** Triángulos dados vuelta (una pieza reflejada: así siguen mirando hacia afuera). */
function flipped(tri: Uint32Array): Uint32Array {
  const out = new Uint32Array(tri.length)
  for (let t = 0; t < tri.length; t += 3) {
    out[t] = tri[t]
    out[t + 1] = tri[t + 2]
    out[t + 2] = tri[t + 1]
  }
  return out
}

/** Segmentos de las aristas del modelo (con la matriz de la hoja), relativos a `origin`. */
export function brepEdgeSegments(d: BrepDisplay, m: number[] | undefined, origin: Vec3): Float32Array {
  let n = 0
  for (const c of d.wireCounts) n += Math.max(0, c - 1)
  const out = new Float32Array(n * 6)
  const W = d.wirePts
  let o = 0
  let base = 0
  const put = (i: number) => {
    const x = W[i * 3],
      y = W[i * 3 + 1],
      z = W[i * 3 + 2]
    if (m) {
      out[o++] = m[0] * x + m[1] * y + m[2] * z + m[3] - origin[0]
      out[o++] = m[4] * x + m[5] * y + m[6] * z + m[7] - origin[1]
      out[o++] = m[8] * x + m[9] * y + m[10] * z + m[11] - origin[2]
    } else {
      out[o++] = x - origin[0]
      out[o++] = y - origin[1]
      out[o++] = z - origin[2]
    }
  }
  for (const c of d.wireCounts) {
    for (let k = 0; k + 1 < c; k++) {
      put(base + k)
      put(base + k + 1)
    }
    base += c
  }
  return out
}

/** Segmentos de las aristas exactas del núcleo (ya en coordenadas del dibujo; una cerrada repite su primer punto), relativos a `origin`. */
export function kernelEdgeSegments(edges: OcctEdge[], origin: Vec3): Float32Array {
  let n = 0
  for (const e of edges) n += Math.max(0, e.pts.length / 3 - 1)
  const out = new Float32Array(n * 6)
  let o = 0
  const put = (P: number[], i: number) => {
    out[o++] = P[i * 3] - origin[0]
    out[o++] = P[i * 3 + 1] - origin[1]
    out[o++] = P[i * 3 + 2] - origin[2]
  }
  for (const e of edges) {
    const c = e.pts.length / 3
    for (let k = 0; k + 1 < c; k++) {
      put(e.pts, k)
      put(e.pts, k + 1)
    }
  }
  return out
}

/** Triángulos de la pieza relativos a `origin`: los del núcleo exacto (`kernel`) o los de la importación (`d`). */
export function brepTriangles(p: BrepProps, origin: Vec3, kernel: OcctMesh | null, d: BrepDisplay | undefined): MeshRender {
  const flip = !!p.m && affineDet(p.m) < 0
  if (kernel) return kernel.normals ? exactRender(kernel.positions, kernel.normals, kernel.indices, origin) : meshRenderFlat(kernel.positions, kernel.indices, CREASE_DEG, origin, kernel.triGroup)
  return d!.nor ? displayRender(d!, p.m, flip, origin) : meshRenderFlat(placedPositions(d!, p.m), flip ? flipped(d!.tri) : d!.tri, CREASE_DEG, origin, d!.faceOf)
}

/**
 * Lo que se dibuja de cada hoja `BREP` sola, por pasada de la escena: lo usado en una pasada sigue en la siguiente y
 * lo demás se olvida (la memoria queda en lo que está a la vista). La clave es el contenido (modelo, matriz, origen y
 * si es la malla del núcleo), así deshacer o rehacer, que copian el dibujo, no lo vuelven a calcular.
 */
export class BrepRenders {
  private cur = new Map<string, BrepRender>()
  private prev = new Map<string, BrepRender>()

  /** Empieza una pasada de la escena. */
  frame(): void {
    this.prev = this.cur
    this.cur = new Map()
  }

  /**
   * Malla y aristas de la pieza: la del núcleo exacto si ya la calculó (`kernel`) o la de la importación. null si
   * todavía no hay ninguna (un dibujo recién abierto: se pide aparte, ver `requestBrepDisplay`).
   */
  get(p: BrepProps, origin: Vec3, kernel: OcctMesh | null, fine = false): BrepRender | null {
    const d = brepDisplay(p.ref)
    if (!d) requestBrepDisplay(p.ref)
    if (!d && !kernel) return null
    const key = BrepRenders.key(p, origin, kernel, !!d, fine)
    let r = this.cur.get(key) ?? this.prev.get(key)
    if (!r) {
      const mesh = brepTriangles(p, origin, kernel, d)
      // Con el teselado fino (refinada), las aristas del núcleo: siguen esa misma malla y son tan lisas como las de
      // la importación (con la de pantalla, más gruesa, se verían poligonales). Si no, las de la importación; sin ella
      // (un dibujo reabierto: las piezas en formato 'brep' no la guardan), las del núcleo; sin ninguna, sólo siluetas.
      const own = kernel?.edges?.length ? kernel.edges : null
      const edges = own && (fine || !d) ? kernelEdgeSegments(own, origin) : d ? brepEdgeSegments(d, p.m, origin) : new Float32Array(0)
      r = { ...mesh, edges }
    }
    this.cur.set(key, r)
    return r
  }

  /**
   * Lo que ya se dibujó de la pieza en esta pasada (o en la anterior), sin calcular nada: las siluetas usan la
   * misma malla que los lotes y no guardan otra.
   */
  peek(p: BrepProps, origin: Vec3, kernels: ReadonlyArray<{ mesh: OcctMesh; fine: boolean }>): BrepRender | null {
    // La que se dibujó puede ser otra que la de ahora: la malla del núcleo (la fina o la de pantalla, o la de la
    // importación) llega y el redibujo espera (lo de los ratos libres, hasta que el usuario deja de orbitar). Se busca
    // primero la de ahora y después las otras; sin esto la pieza se quedaba sin siluetas justo mientras se giraba la vista.
    const display = !!brepDisplay(p.ref)
    for (const k of [...kernels, { mesh: null, fine: false }])
      for (const d of [display, !display]) {
        const key = BrepRenders.key(p, origin, k.mesh, d, k.fine)
        const r = this.cur.get(key) ?? this.prev.get(key)
        if (r) return r
      }
    return null
  }

  private static key(p: BrepProps, origin: Vec3, kernel: OcctMesh | null, display: boolean, fine: boolean): string {
    return `${kernel ? (fine ? 'f' : 'k') : 'm'}${display ? 'e' : ''}|${p.ref}|${p.m?.join(',') ?? ''}|${origin.join(',')}`
  }
}
