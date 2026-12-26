import { vadd, vcross, vdot, vnorm, vscale, vsub } from '../../core/geom/vec3'
import type { Vec3 } from '../../core/math'
import { measureOf, profileLength, type Surface, type Turn } from './surfaces'
import { boxAxes, boxTriangle, tangents, type UvResult } from './uv'

/** Triángulos sueltos con su cara. */
export interface FacedTriangles {
  position: Float32Array
  normal: Float32Array
  face: Uint32Array
}

/** Sectores en que se corta una punta torneada: con menos, los anillos se verían como polígonos. */
export const SECTORS = 96

/**
 * Hacia dónde corren las marcas de un material con dirección. `grain`: a lo largo del eje. `turned`: alrededor, una vuelta por
 * repetición. `ground`: alrededor, las que entren. `knurled`: igual, y las puntas lisas.
 */
export type Lay = 'grain' | 'turned' | 'ground' | 'knurled'

/** Una cara que las marcas no tocan: cae en un punto de la textura donde el relieve es plano. */
const SMOOTH = [0, 0, 0, 0, 0, 0]

/**
 * Coordenadas de textura cara por cara, en metros y sin estirar. `tile`: ancho de la textura si el material tiene dirección:
 * dando la vuelta entra un número justo de repeticiones, y no hay costura.
 */
export function faceUv(given: FacedTriangles, surfaces: readonly Surface[], tile = 0, lay: Lay = 'grain'): FacedTriangles & UvResult {
  const rings = surfaces.map((s) => ringsOf(s, tile, lay))
  const g = rings.some(Boolean) ? cutSectors(given, (t) => rings[given.face[t]]?.turn ?? null) : given
  const { position: P, normal: N, face } = g
  const uv = new Float32Array((P.length / 3) * 2)
  const box = boxAxes(P)
  const at = (v: number): Vec3 => [P[3 * v], P[3 * v + 1], P[3 * v + 2]]
  for (let t = 0; t < face.length; t++) {
    const s = surfaces[face[t]]
    const ring = rings[face[t]]
    const p = [at(3 * t), at(3 * t + 1), at(3 * t + 2)]
    if (ring) uv.set(aroundUv(ring.turn, p, wrap(0.7 * ring.radius, tile, lay), (m) => m[0]), 6 * t)
    else if (tile > 0 && lay !== 'grain' && isSmooth(s, lay)) uv.set(SMOOTH, 6 * t)
    else if (tile > 0 && lay !== 'grain' && s.kind === 'round') uv.set(aroundUv(s.turn, p, wrap(s.radius, tile, lay), (m) => profileLength(s.profile, m)), 6 * t)
    else if (tile > 0 && lay !== 'grain' && s.kind === 'cone') uv.set(aroundUv(s.turn, p, wrap(s.radius, tile, lay), (m) => m[0] / s.sin), 6 * t)
    else if (s.kind === 'free') boxTriangle(P, 9 * t, uv, 6 * t, box)
    else uv.set(triangleUv(s, p), 6 * t)
  }
  const tangent = tangents(P, N, uv)
  for (let v = 0; v < P.length / 3; v++) {
    const ring = rings[face[Math.floor(v / 3)]]
    if (ring) ringTangent(ring.turn, at(v), vnorm([N[3 * v], N[3 * v + 1], N[3 * v + 2]]), tangent, 4 * v)
  }
  return { ...g, uv, tangent }
}

interface Ring {
  turn: Turn
  radius: number
}

/** Las caras planas que llevan las marcas en anillos. */
function ringsOf(s: Surface, tile: number, lay: Lay): Ring | null {
  if (!(tile > 0)) return null
  if (s.kind === 'end') return lay === 'knurled' ? null : s
  return s.kind === 'plane' && lay === 'turned' && s.turn ? { turn: s.turn, radius: s.radius } : null
}

/** En un torno sólo se marca lo que gira; un moleteado no llega a las puntas. */
const isSmooth = (s: Surface, lay: Lay): boolean => (lay === 'turned' ? s.kind === 'plane' || s.kind === 'blend' || s.kind === 'free' : lay === 'knurled' && s.kind === 'end')

/** Metros de textura por radián a esa distancia del eje. */
export const wrap = (radius: number, tile: number, lay: Lay): number => ((lay === 'turned' ? 1 : Math.max(1, Math.round((2 * Math.PI * radius) / tile))) * tile) / (2 * Math.PI)

/** U gira alrededor del eje y V corre por la superficie. */
function aroundUv(turn: Turn, p: readonly Vec3[], once: number, along: (m: readonly [number, number]) => number): number[] {
  return anglesOf(turn, p).flatMap((a, i) => [a * once, along(measureOf(turn, p[i]))])
}

export function triangleUv(s: Exclude<Surface, { kind: 'free' }>, p: readonly Vec3[]): number[] {
  if (s.kind === 'plane') return p.flatMap((q) => [vdot(q, s.u), vdot(q, s.v)])
  const { turn } = s
  if (s.kind === 'end') return p.flatMap((q) => [vdot(vsub(q, turn.at), turn.x), vdot(vsub(q, turn.at), turn.y)])
  const angle = anglesOf(turn, p)
  const m = p.map((q) => measureOf(turn, q))
  if (s.kind === 'round') return angle.flatMap((a, i) => [profileLength(s.profile, m[i]), a * s.radius])
  if (s.kind === 'cone') return angle.flatMap((a, i) => {
    const slant = m[i][0] / s.sin
    return [slant * Math.cos(a * s.sin), slant * Math.sin(a * s.sin)]
  })
  // Un empalme: el punto se lleva, rodando, al plano que toca.
  return p.flatMap((_, i) => {
    const q = vadd(vadd(turn.at, vscale(turn.axis, m[i][1])), vadd(vscale(turn.x, s.radius), vscale(turn.y, s.radius * angle[i])))
    return [vdot(q, s.u), vdot(q, s.v)]
  })
}

/** Ángulo de cada vértice, sin saltos dentro del triángulo aunque cruce la costura. Un vértice sobre el eje toma el del medio. */
export function anglesOf(t: Pick<Turn, 'at' | 'x' | 'y'>, p: readonly Vec3[]): number[] {
  const xy = p.map((q) => [vdot(vsub(q, t.at), t.x), vdot(vsub(q, t.at), t.y)])
  const mid = Math.atan2(xy[0][1] + xy[1][1] + xy[2][1], xy[0][0] + xy[1][0] + xy[2][0])
  const far = Math.max(...xy.map(([x, y]) => Math.hypot(x, y)))
  return xy.map(([x, y]) => {
    if (Math.hypot(x, y) < 1e-4 * far) return mid
    const a = Math.atan2(y, x) - mid
    return mid + a - 2 * Math.PI * Math.round(a / (2 * Math.PI))
  })
}

/** En una punta torneada, U gira con los anillos. */
export function ringTangent(turn: Turn, p: Vec3, n: Vec3, out: Float32Array, o: number): void {
  const radial = vsub(p, turn.at)
  const t = vcross(turn.axis, radial)
  const flat = vsub(t, vscale(n, vdot(t, n)))
  if (Math.hypot(...flat) < 1e-9) return
  const u = vnorm(flat)
  // V crece hacia afuera: el signo dice si el par queda a derecha o a izquierda.
  out.set([...u, vdot(vcross(n, u), radial) < 0 ? -1 : 1], o)
}

/** Un centro y dos ejes: se corta en sectores alrededor. */
export type Cut = Pick<Turn, 'at' | 'x' | 'y'>

/** Corta en sectores las puntas torneadas y lo que se envuelve: dentro de uno, el ángulo y el radio cambian parejo y se pueden interpolar. */
export function cutSectors(g: FacedTriangles, cutOf: (triangle: number) => Cut | null): FacedTriangles {
  const [P, N, F] = [[] as number[], [] as number[], [] as number[]]
  const keep = (t: number): void => {
    for (let i = 9 * t; i < 9 * t + 9; i++) {
      P.push(g.position[i])
      N.push(g.normal[i])
    }
    F.push(g.face[t])
  }
  for (let t = 0; t < g.face.length; t++) {
    const s = cutOf(t)
    if (!s) {
      keep(t)
      continue
    }
    const corners = [0, 1, 2].map((k): Corner => {
      const o = 9 * t + 3 * k
      const p: Vec3 = [g.position[o], g.position[o + 1], g.position[o + 2]]
      const d = vsub(p, s.at)
      return { p, n: [g.normal[o], g.normal[o + 1], g.normal[o + 2]], x: vdot(d, s.x), y: vdot(d, s.y) }
    })
    for (const q of sectors(corners)) for (let k = 1; k + 1 < q.length; k++) {
      for (const c of [q[0], q[k], q[k + 1]]) {
        P.push(...c.p)
        N.push(...c.n)
      }
      F.push(g.face[t])
    }
  }
  return { position: new Float32Array(P), normal: new Float32Array(N), face: new Uint32Array(F) }
}

interface Corner {
  p: Vec3
  n: Vec3
  /** En el plano de la punta, desde el eje. */
  x: number
  y: number
}

const RAYS = Array.from({ length: SECTORS }, (_, i) => [Math.cos((2 * Math.PI * i) / SECTORS), Math.sin((2 * Math.PI * i) / SECTORS)] as const)

function sectors(tri: readonly Corner[]): Corner[][] {
  const far = Math.max(...tri.map((c) => Math.hypot(c.x, c.y)))
  const out: Corner[][] = []
  for (let i = 0; i < SECTORS; i++) {
    const [a, b] = [RAYS[i], RAYS[(i + 1) % SECTORS]]
    // A la izquierda del primer rayo y a la derecha del segundo.
    const q = clip(clip(tri, (c) => a[0] * c.y - a[1] * c.x, far), (c) => b[1] * c.x - b[0] * c.y, far)
    if (q.length > 2 && Math.abs(area(q)) > 1e-7 * far * far) out.push(q)
  }
  return out
}

const area = (q: readonly Corner[]): number => q.reduce((s, c, i) => s + c.x * q[(i + 1) % q.length].y - c.y * q[(i + 1) % q.length].x, 0)

/** La parte del polígono donde `side` no es negativo. */
function clip(q: readonly Corner[], side: (c: Corner) => number, far: number): Corner[] {
  const s = q.map(side)
  // Las posiciones son de precisión simple: más fino que esto, un borde sobre el rayo daría astillas.
  const eps = 2e-6 * far
  if (s.every((v) => v <= eps)) return []
  if (s.every((v) => v >= -eps)) return [...q]
  const out: Corner[] = []
  for (let i = 0; i < q.length; i++) {
    const j = (i + 1) % q.length
    if (s[i] >= -eps) out.push(q[i])
    if ((s[i] < -eps && s[j] > eps) || (s[i] > eps && s[j] < -eps)) {
      const t = s[i] / (s[i] - s[j])
      const mix = (a: Vec3, b: Vec3): Vec3 => vadd(a, vscale(vsub(b, a), t))
      out.push({ p: mix(q[i].p, q[j].p), n: mix(q[i].n, q[j].n), x: q[i].x + (q[j].x - q[i].x) * t, y: q[i].y + (q[j].y - q[i].y) * t })
    }
  }
  return out
}
