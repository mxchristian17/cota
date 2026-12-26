import type { SolidProps } from '../core/document/types'
import { faceAt, faceMappings, faceMaterials, paintedAt, type FacePick } from '../core/editing/faceLooks'
import type { Mapping } from '../core/materials/mapping'
import { hasLooks } from '../core/editing/solidActive'
import { solidTopology } from '../core/editing/topology'
import { vcross, vnorm, vsub } from '../core/geom/vec3'
import type { Vec3 } from '../core/math'

/** Las caras de un sólido en los triángulos que se dibujan, que no son los de su topología. */

/** Triángulos de una geometría: con o sin índice, sin copiarla. */
export interface Soup {
  pos: ArrayLike<number>
  nor: ArrayLike<number>
  index: ArrayLike<number> | null
  /** Cara de cada triángulo, con cualquier numeración. */
  face: ((triangle: number) => number) | null
  /** De dónde salen las posiciones: una pieza lejos del origen no pierde precisión. */
  origin: Readonly<Vec3>
}

/** Materiales por cara que entran en una pieza. */
const MAX_LOOKS = 255

/** Lo que `at` dice de cada triángulo. Se mira un punto de cada pedazo de superficie: así una curva no se corta por el medio. */
function byPatch({ pos, nor, index, origin }: Soup, face: (triangle: number) => number, at: (p: Vec3, n: Vec3) => number): Uint16Array {
  const n = (index ? index.length : pos.length / 3) / 3
  const vert = (t: number, c: number): number => (index ? index[3 * t + c] : 3 * t + c)
  // Pedazos: triángulos de una superficie que comparten vértices.
  const up = new Int32Array(n).map((_, t) => t)
  const top = (t: number): number => {
    while (up[t] !== t) t = up[t] = up[up[t]]
    return t
  }
  const seen = new Map<string, number>()
  const area = new Float64Array(n)
  for (let t = 0; t < n; t++) {
    const p = [0, 1, 2].map((c) => [0, 1, 2].map((a) => pos[3 * vert(t, c) + a]) as Vec3)
    for (const v of p) {
      const key = `${face(t)} ${v}`
      const other = seen.get(key)
      if (other === undefined) seen.set(key, t)
      else up[top(t)] = top(other)
    }
    area[t] = Math.hypot(...vcross(vsub(p[1], p[0]), vsub(p[2], p[0])))
  }
  const big = new Map<number, number>()
  for (let t = 0; t < n; t++) if (area[t] > (area[big.get(top(t)) ?? -1] ?? -1)) big.set(top(t), t)
  const slot = new Map<number, number>()
  for (const [patch, t] of big) {
    const mid = [0, 1, 2].map((a) => origin[a] + (pos[3 * vert(t, 0) + a] + pos[3 * vert(t, 1) + a] + pos[3 * vert(t, 2) + a]) / 3) as Vec3
    slot.set(patch, at(mid, vnorm([0, 1, 2].map((a) => nor[3 * vert(t, 0) + a] + nor[3 * vert(t, 1) + a] + nor[3 * vert(t, 2) + a]) as Vec3)))
  }
  return new Uint16Array(n).map((_, t) => slot.get(top(t))!)
}

/** Lo que lleva cada triángulo de un sólido, por su lugar en una lista más uno; 0: el material de la pieza, la textura según la forma. */
export interface TriangleLooks {
  ids: string[]
  of: Uint8Array
  maps: Mapping[]
  mapOf: Uint8Array
}
export function triangleLooks(p: SolidProps, soup: Soup, known: (id: string) => boolean): TriangleLooks | null {
  if (!soup.face || !hasLooks(p)) return null
  const topo = solidTopology(p)
  if (!topo) return null
  const looks = faceMaterials(p)
  for (const [f, m] of looks) if (!known(m)) looks.delete(f)
  const mapped = faceMappings(p)
  if (!looks.size && !mapped.size) return null
  const ids = [...new Set(looks.values())].slice(0, MAX_LOOKS)
  const [maps, keys] = [[] as Mapping[], [] as string[]]
  const slotOf = (m: Mapping | undefined): number => {
    if (!m) return 0
    const key = JSON.stringify(m)
    if (!keys.includes(key) && keys.length < MAX_LOOKS) {
      keys.push(key)
      maps.push(m)
    }
    return keys.indexOf(key) + 1
  }
  // Las dos cosas juntas: buscar la cara de cada triángulo es lo que tarda.
  const both = new Map([...new Set([...looks.keys(), ...mapped.keys()])].map((f) => [f, 256 * slotOf(mapped.get(f)) + ids.indexOf(looks.get(f) ?? '') + 1]))
  const at = paintedAt(topo, both)
  const found = byPatch(soup, soup.face, (q, n) => at(q, n) ?? 0)
  return { ids, of: Uint8Array.from(found, (v) => v & 255), maps, mapOf: Uint8Array.from(found, (v) => v >> 8) }
}

/** Los triángulos (sueltos, en coordenadas del dibujo) de las caras tocadas en `picks`. */
export function pickedTriangles(p: SolidProps, soup: Soup, picks: readonly FacePick[]): number[] {
  const topo = soup.face && solidTopology(p)
  if (!topo) return []
  const faces = new Map(picks.map((k) => [faceAt(topo, k.at, k.n), 'x'] as const).filter(([f]) => f >= 0))
  if (!faces.size) return []
  const at = paintedAt(topo, faces)
  const mine = byPatch(soup, soup.face!, (q, n) => (at(q, n) ? 1 : 0))
  const out: number[] = []
  mine.forEach((on, t) => {
    if (on) for (let c = 0; c < 3; c++) for (let a = 0; a < 3; a++) out.push(soup.pos[3 * (soup.index ? soup.index[3 * t + c] : 3 * t + c) + a] + soup.origin[a])
  })
  return out
}

/** Una parte de lo que se dibuja de una pieza. `like`: las posiciones de la pieza entera, para que la veta no cambie de lugar. */
export interface FacePart {
  pos: ArrayLike<number>
  nor: ArrayLike<number>
  idx?: Uint32Array
  like?: ArrayLike<number>
  /** Coordenadas de textura, en unidades del dibujo, si la pieza tiene un mapeo elegido. */
  uv?: ArrayLike<number>
}

/** Parte lo que se dibuja de una pieza en uno por material: el primero, lo que lleva el suyo (puede quedar vacío). */
export function splitFaces(whole: FacePart, of: Uint8Array, count: number): FacePart[] {
  const { pos, nor, idx } = whole
  return Array.from({ length: count + 1 }, (_, k) => {
    const [p, n]: [number[], number[]] = [[], []]
    of.forEach((mine, t) => {
      if (mine !== k) return
      for (let c = 0; c < 3; c++) {
        const v = 3 * (idx ? idx[3 * t + c] : 3 * t + c)
        p.push(pos[v], pos[v + 1], pos[v + 2])
        n.push(nor[v], nor[v + 1], nor[v + 2])
      }
    })
    return { pos: p, nor: n, like: pos }
  })
}
