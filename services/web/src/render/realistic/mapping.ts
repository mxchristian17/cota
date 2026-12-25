import { vadd, vcross, vdot, vlen, vnorm, vscale, vsub } from '../../core/geom/vec3'
import { frameOf, movedMapping, type Mapping, type MappingFrame } from '../../core/materials/mapping'
import type { Vec3 } from '../../core/math'
import { anglesOf, cutSectors, ringTangent, SECTORS, triangleUv, wrap, type Cut, type FacedTriangles, type Lay } from './faceUv'
import type { Surface } from './surfaces'
import { boxAxes, boxTriangle, tangents, type UvResult } from './uv'

/** Coordenadas de textura de las caras que llevan un mapeo elegido. Todo en metros, desde la esquina de la pieza. */

/** Un mapeo en el espacio de la pieza. */
export interface LocalMapping extends Omit<Mapping, 'box'> {
  frame?: MappingFrame
}
export function localMapping(m: Mapping, toPiece: (p: Vec3) => Vec3): LocalMapping {
  const { box, ...rest } = movedMapping(m, toPiece)
  return box ? { ...rest, frame: frameOf(box) } : rest
}

/** Lo que hace falta saber del material: ver `ShapeOptions`. */
export interface Weave {
  tile: number
  lay: Lay
  /** Lo que mide la textura: con copias, hay que llevarla a esa medida. */
  unit: readonly [number, number]
}

/** Tres puntos sobre la textura, en metros desde el centro del mapeo, y lo que mide entero. */
interface Flat {
  a: number[]
  b: number[]
  size: readonly [number, number]
}

/** Con cuánto giro dentro de un triángulo hay que partirlo: interpolar un ángulo lo tuerce. */
const WIDE = (4 * Math.PI) / SECTORS
const MAX_SPLITS = 5
/** Desde qué inclinación una cara es una punta del cilindro (45°). */
const CAP = Math.SQRT1_2

const AROUND: ReadonlySet<string> = new Set(['cylinder', 'sphere', 'shrink', 'polar'])

export function mappedUv(given: FacedTriangles, surfaces: readonly Surface[], maps: { of: ArrayLike<number>; list: readonly LocalMapping[] }, w: Weave): FacedTriangles & UvResult {
  const mapOf = (face: number): LocalMapping => maps.list[maps.of[face] - 1]
  const g = cutUp(given, mapOf)
  const { position: P, normal: N, face } = g
  const uv = new Float32Array((P.length / 3) * 2)
  const at = (v: number): Vec3 => [P[3 * v], P[3 * v + 1], P[3 * v + 2]]
  const box = boxAxes(P)
  /** Como en `faceUv`, sin mirar qué material es. */
  const own = (t: number): number[] => {
    const s = surfaces[face[t]] ?? { kind: 'free' as const }
    if (s.kind !== 'free') return triangleUv(s, [at(3 * t), at(3 * t + 1), at(3 * t + 2)])
    const out = new Float32Array(6)
    boxTriangle(P, 9 * t, out, 0, box)
    return [...out]
  }
  const spans = spansOf(face, (f) => mapOf(f).kind === 'face', own, surfaces)
  for (let t = 0; t < face.length; t++) {
    const m = mapOf(face[t])
    const p = [at(3 * t), at(3 * t + 1), at(3 * t + 2)]
    let flat: Flat
    if (m.frame) flat = project(m, m.frame, p, facing(N, t), w)
    else {
      const q = own(t)
      const [mid, size] = spans.get(face[t]) ?? [[0, 0], [0, 0]]
      flat = { a: [0, 2, 4].map((i) => q[i] - mid[0]), b: [1, 3, 5].map((i) => q[i] - mid[1]), size }
    }
    uv.set(laid(m, flat, w), 6 * t)
  }
  const tangent = tangents(P, N, uv)
  for (let v = 0; v < P.length / 3; v++) {
    const m = mapOf(face[Math.floor(v / 3)])
    // En los anillos la dirección sale exacta; girada o espejada, de sus coordenadas.
    if (m.kind === 'polar' && !m.rotation && !m.flip?.some(Boolean)) ringTangent({ ...cutAt(m.frame!), axis: vscale(m.frame!.axes[2], -1) }, at(v), vnorm([N[3 * v], N[3 * v + 1], N[3 * v + 2]]), tangent, 4 * v)
  }
  return { ...g, uv, tangent }
}

const facing = (N: Float32Array, t: number): Vec3 => vnorm([0, 1, 2].map((k) => N[9 * t + k] + N[9 * t + 3 + k] + N[9 * t + 6 + k]) as Vec3)

/** El medio y la medida de cada cara sobre su propia textura. */
function spansOf(face: Uint32Array, wanted: (f: number) => boolean, own: (t: number) => number[], surfaces: readonly Surface[]): Map<number, [mid: number[], size: [number, number]]> {
  const ends = new Map<number, [number[], number[]]>()
  face.forEach((f, t) => {
    if (!wanted(f)) return
    const e = ends.get(f) ?? [[Infinity, Infinity], [-Infinity, -Infinity]]
    own(t).forEach((v, i) => {
      e[0][i % 2] = Math.min(e[0][i % 2], v)
      e[1][i % 2] = Math.max(e[1][i % 2], v)
    })
    ends.set(f, e)
  })
  return new Map([...ends].map(([f, [lo, hi]]) => {
    const s = surfaces[f]
    const mid = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2]
    const size: [number, number] = [hi[0] - lo[0], hi[1] - lo[1]]
    // Una que da la vuelta entera tiene que empalmar justo.
    const turn = s?.kind === 'round' ? 2 * Math.PI * s.radius : Infinity
    return [f, size[1] > 0.97 * turn ? [[mid[0], 0], [size[0], turn]] : [mid, size]]
  }))
}

/** Los ejes de un mapeo que envuelve, a escala: así uno aplastado da vueltas parejas. */
const cutAt = ({ at, axes: [u, v], half }: MappingFrame): Cut => ({ at, x: vscale(u, 1 / half[0]), y: vscale(v, 1 / half[1]) })
const isCap = (m: LocalMapping, n: Vec3): boolean => !!m.caps && Math.abs(vdot(m.frame!.axes[2], n)) > CAP

function project(m: LocalMapping, f: MappingFrame, p: readonly Vec3[], n: Vec3, { tile, lay }: Weave): Flat {
  const q = p.map((v) => f.axes.map((a) => vdot(vsub(v, f.at), a)) as Vec3)
  const [hx, hy, hz] = f.half
  const to = f.axes.map((a) => vdot(a, n))
  /** Sobre el plano de dos ejes, derecha y arriba de quien mira la cara desde afuera. */
  const plane = (x: 0 | 1 | 2, y: 0 | 1 | 2, side: number): Flat => ({ a: q.map((v) => side * v[x]), b: q.map((v) => v[y]), size: [2 * f.half[x], 2 * f.half[y]] })
  const side = (k: number): number => (to[k] < 0 ? -1 : 1)
  if (m.kind === 'planar') return plane(0, 1, 1)
  if (m.kind === 'box') {
    const k = [0, 1, 2].reduce((b, i) => (Math.abs(to[i]) > Math.abs(to[b]) + 1e-6 ? i : b), 0)
    return k === 2 ? plane(0, 1, side(2)) : k === 0 ? plane(1, 2, side(0)) : plane(0, 2, -side(1))
  }
  if (m.kind === 'cylinder' && isCap(m, n)) return plane(0, 1, side(2))
  const angle = anglesOf(cutAt(f), p)
  // Un material con dirección da la vuelta un número justo de veces.
  const once = (radius: number): number => (tile > 0 ? wrap(radius, tile, lay) : radius)
  if (m.kind === 'cylinder') return { a: angle.map((x) => x * once(hx)), b: q.map((v) => v[2]), size: [2 * Math.PI * once(hx), 2 * hz] }
  const s = q.map((v): Vec3 => [v[0] / hx, v[1] / hy, v[2] / hz])
  // El ancho corre al revés que el ángulo: con lo de arriba hacia afuera, así se lee derecho.
  if (m.kind === 'polar') return { a: angle.map((x) => -x * once(0.7 * hx)), b: s.map((v) => (Math.hypot(v[0], v[1]) - 0.5) * hx), size: [2 * Math.PI * once(0.7 * hx), hx] }
  const up = s.map((v) => Math.atan2(v[2], Math.hypot(v[0], v[1])))
  if (m.kind === 'sphere') return { a: angle.map((x) => x * once(hx)), b: up.map((x) => x * hx), size: [2 * Math.PI * once(hx), Math.PI * hx] }
  // Un solo polo, abajo: la imagen se cierra ahí como una bolsa.
  const far = up.map((x) => (Math.PI / 2 - x) * hx)
  return { a: far.map((r, i) => r * Math.cos(angle[i])), b: far.map((r, i) => r * Math.sin(angle[i])), size: [2 * Math.PI * hx, 2 * Math.PI * hx] }
}

/** De metros sobre el mapeo a coordenadas de textura: espejada, girada, corrida y a su medida. */
function laid(m: LocalMapping, { a, b, size: [A, B] }: Flat, { lay, unit }: Weave): number[] {
  // Las marcas de mecanizado van siempre a su medida.
  const copies = lay === 'grain' && m.kind !== 'auto' && A > 0 && B > 0 ? (m.copies ?? (m.kind === 'face' ? [1, 1] : null)) : null
  const [fu, fv] = [m.flip?.[0] ? -1 : 1, m.flip?.[1] ? -1 : 1]
  const turn = ((m.rotation ?? 0) * Math.PI) / 180
  const [c, s] = [Math.cos(turn), Math.sin(turn)]
  const [ou, ov] = m.offset ?? [0, 0]
  const [du, dv] = copies ? [A, B] : [1, 1]
  return a.flatMap((x, i) => {
    const [u, v] = [(fu * x) / du, (fv * b[i]) / dv]
    const [ru, rv] = [u * c + v * s, v * c - u * s]
    if (copies) return [((ru + 0.5) * copies[0] - ou) * unit[0], ((rv + 0.5) * copies[1] - ov) * unit[1]]
    return [ru + A / 2 - ou / 1000, rv + B / 2 - ov / 1000]
  })
}

/** Parte los triángulos en los que la textura se torcería. */
function cutUp(given: FacedTriangles, mapOf: (face: number) => LocalMapping): FacedTriangles {
  const kinds = new Set([...new Set(given.face)].map((f) => mapOf(f).kind))
  if (![...kinds].some((k) => AROUND.has(k))) return given
  const { position: P, normal: N } = given
  const corners = (t: number): Vec3[] => [0, 3, 6].map((k) => [P[9 * t + k], P[9 * t + k + 1], P[9 * t + k + 2]])
  const cut = cutSectors(given, (t) => {
    const m = mapOf(given.face[t])
    if (m.kind === 'polar') return cutAt(m.frame!)
    if (m.kind !== 'cylinder' || isCap(m, facing(N, t))) return null
    const c = cutAt(m.frame!)
    const a = anglesOf(c, corners(t))
    return Math.max(...a) - Math.min(...a) > WIDE ? c : null
  })
  return kinds.has('sphere') || kinds.has('shrink') ? splitWide(cut, mapOf) : cut
}

type Corner = [p: Vec3, n: Vec3]
/** Parte en cuatro lo que ocupa mucho visto desde el centro de una esfera. */
function splitWide(g: FacedTriangles, mapOf: (face: number) => LocalMapping): FacedTriangles {
  const [P, N, F] = [[] as number[], [] as number[], [] as number[]]
  const put = (tri: readonly Corner[], face: number): void => {
    for (const [p, n] of tri) {
      P.push(...p)
      N.push(...n)
    }
    F.push(face)
  }
  const mid = (a: Corner, b: Corner): Corner => [vscale(vadd(a[0], b[0]), 0.5), vscale(vadd(a[1], b[1]), 0.5)]
  const visit = (tri: Corner[], face: number, f: MappingFrame, left: number): void => {
    const ray = tri.map(([p]) => {
      const d = vsub(p, f.at)
      return f.axes.map((a, i) => vdot(d, a) / f.half[i]) as Vec3
    })
    const wide = Math.max(...[0, 1, 2].map((i) => Math.atan2(vlen(vcross(ray[i], ray[(i + 1) % 3])), vdot(ray[i], ray[(i + 1) % 3]))))
    if (!left || wide < 1.5 * WIDE) return put(tri, face)
    const [a, b, c] = tri
    const [ab, bc, ca] = [mid(a, b), mid(b, c), mid(c, a)]
    for (const q of [[a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]]) visit(q, face, f, left - 1)
  }
  for (let t = 0; t < g.face.length; t++) {
    const tri = [0, 3, 6].map((k): Corner => [[g.position[9 * t + k], g.position[9 * t + k + 1], g.position[9 * t + k + 2]], [g.normal[9 * t + k], g.normal[9 * t + k + 1], g.normal[9 * t + k + 2]]])
    const m = mapOf(g.face[t])
    if (m.kind === 'sphere' || m.kind === 'shrink') visit(tri, g.face[t], m.frame!, MAX_SPLITS)
    else put(tri, g.face[t])
  }
  return { position: new Float32Array(P), normal: new Float32Array(N), face: new Uint32Array(F) }
}
