import type { SolidThread } from '../core/document/types'
import { threadAxis } from '../core/thread/geometry'
import type { ThreadInfo, ThreadSeries } from '../core/thread/tables'
import { vcross, vdot, vnorm, vsub } from '../core/geom/vec3'
import type { Vec3 } from '../core/math'
import type { Soup } from './faceLooks'

/**
 * Los filetes de una rosca en la imagen final. En el dibujo una rosca es convencional: una cara cilíndrica anotada. Acá esa cara, con el chaflán que tenga en la punta, se cambia
 * por la superficie helicoidal de su norma. El sólido no cambia: es sólo lo que ve la imagen.
 */

/** Semiángulo del filete, redondeo y plano del fondo (en pasos) y plano de la cresta interior de cada serie. */
interface Form {
  half: number
  /** Profundidad exterior e interior, en pasos. */
  depth: [number, number]
  round: [number, number]
  flat: [number, number]
}
const METRIC: Form = { half: 30, depth: [0.6134, 0.5413], round: [0.1443, 0], flat: [0, 0.125] }
const WHITWORTH: Form = { half: 27.5, depth: [0.6403, 0.6403], round: [0.1373, 0.1373], flat: [0, 0] }
const FORMS: Record<ThreadSeries, Form> = { M: METRIC, MF: METRIC, BSW: WHITWORTH, BSP: WHITWORTH, TR: { half: 15, depth: [0.55, 0.5], round: [0, 0], flat: [0.34, 0.366] } }

/** Lados de una vuelta. */
const SIDES = 64
/** Vueltas en que una rosca que no termina en un chaflán pierde su profundidad. */
const RUNOUT = 1.5
const TAU = 2 * Math.PI

/** Perfil de un filete: a qué fracción del paso y a qué profundidad (en pasos) está cada punto, desde el principio de la cresta. */
export function threadProfile(info: Pick<ThreadInfo, 'series' | 'internal'>): Array<[number, number]> {
  const f = FORMS[info.series]
  const i = info.internal ? 1 : 0
  const [h, r, half] = [f.depth[i], f.round[i], (f.half * Math.PI) / 180]
  const turn = Math.PI / 2 - half
  /** Donde el flanco se encuentra con el fondo: qué tan hondo, y a cuánto del medio. */
  const [deep, side] = r ? [h - r * (1 - Math.cos(turn)), r * Math.sin(turn)] : [h, f.flat[i] / 2]
  const flank = deep * Math.tan(half)
  const crest = Math.max(0.02, 1 - 2 * (flank + side))
  const mid = (1 + crest) / 2
  const root: Array<[number, number]> = r ? [-1, -0.5, 0, 0.5, 1].map((k) => [mid + r * Math.sin(k * turn), h - r * (1 - Math.cos(k * turn))]) : [[mid - side, h], [mid + side, h]]
  return [[0, 0], [crest, 0], [crest + flank / 2, deep / 2], ...root, [1 - flank / 2, deep / 2], [1, 0]]
}

const depthAt = (profile: ReadonlyArray<[number, number]>, turn: number): number => {
  const w = turn - Math.floor(turn)
  const i = Math.max(1, profile.findIndex(([x]) => x >= w))
  const [[x0, y0], [x1, y1]] = [profile[i - 1], profile[i]]
  return y0 + ((y1 - y0) * (w - x0)) / (x1 - x0 || 1)
}

/** Una punta de la cara roscada: dónde termina y con qué radio, si sigue con un chaflán que se angosta hacia ahí. */
interface End {
  z: number
  r: number
  taper: boolean
}
interface Wall {
  triangles: number[]
  ends: [End, End]
}

/** La cara de la rosca y sus chaflanes, si son vueltas enteras: con una chaveta o un agujero que las corta, la rosca queda convencional. */
function findWall(s: Soup, t: SolidThread): Wall | null {
  const { d, len, radius, u } = threadAxis(t)
  if (!(len > 0) || !(radius > 0) || !s.face) return null
  const v = vcross(d, u)
  const from = vsub(t.a, s.origin as Vec3)
  const tol = 2e-3 * radius
  const count = (s.index ? s.index.length : s.pos.length / 3) / 3
  /** Altura, radio y ángulo de las tres esquinas. */
  const corners = (i: number): Vec3[] =>
    [0, 1, 2].map((c) => {
      const k = 3 * (s.index ? s.index[3 * i + c] : 3 * i + c)
      const q = vsub([s.pos[k], s.pos[k + 1], s.pos[k + 2]], from)
      const [x, y] = [vdot(q, u), vdot(q, v)]
      return [vdot(q, d), Math.hypot(x, y), Math.atan2(y, x)]
    })
  const side = [] as Array<{ i: number; at: Vec3[] }>
  const near = [] as Array<{ i: number; at: Vec3[] }>
  for (let i = 0; i < count; i++) {
    const at = corners(i)
    const on = at.filter(([, r]) => Math.abs(r - radius) < tol).length
    const zs = at.map(([z]) => z)
    if (on === 3 && Math.max(...zs) - Math.min(...zs) > tol) side.push({ i, at })
    else if (on) near.push({ i, at })
  }
  const mine = side.filter(({ at }) => Math.max(...at.map(([z]) => z)) > tol && Math.min(...at.map(([z]) => z)) < len - tol)
  if (!mine.length) return null
  const zs = mine.flatMap(({ at }) => at.map(([z]) => z))
  const [z0, z1] = [Math.min(...zs), Math.max(...zs)]
  /** Lo que abarca un triángulo desplegado, en ángulo por altura. */
  const spread = (at: readonly Vec3[]): number => {
    const a = at.map(([, , w]) => at[0][2] + ((((w - at[0][2] + Math.PI) % TAU) + TAU) % TAU) - Math.PI)
    return Math.abs((a[1] - a[0]) * (at[2][0] - at[0][0]) - (a[2] - a[0]) * (at[1][0] - at[0][0])) / 2
  }
  const covers = (list: ReadonlyArray<{ at: Vec3[] }>, height: number): boolean => Math.abs(list.reduce((n, { at }) => n + spread(at), 0) / (TAU * height) - 1) < 0.01
  if (!covers(mine, z1 - z0)) return null
  const triangles = mine.map(({ i }) => i)
  const end = (z: number, out: 1 | -1): End => {
    const plain: End = { z, r: radius, taper: false }
    if (Math.abs(z - (out > 0 ? len : 0)) > 0.05 * radius) return plain
    const cone = near.filter(({ at }) => at.every(([h]) => (h - z) * out > -tol) && at.some(([h, r]) => Math.abs(h - z) < tol && Math.abs(r - radius) < tol))
    const far = cone.flatMap(({ at }) => at.filter(([h]) => (h - z) * out > tol))
    if (!far.length) return plain
    const [zf, rf] = far[0]
    const narrows = t.info.internal ? rf > radius + tol : rf < radius - tol
    if (!narrows || !far.every(([h, r]) => Math.abs(h - zf) < tol && Math.abs(r - rf) < tol) || !covers(cone, Math.abs(zf - z))) return plain
    triangles.push(...cone.map(({ i }) => i))
    return { z: zf, r: rf, taper: true }
  }
  return { triangles, ends: [end(z0, -1), end(z1, 1)] }
}

/** Desde qué ángulo entre dos pedazos de la rosca hay una arista: la de la cresta con el flanco sí, las del fondo redondeado no. */
const COS_SHARP = Math.cos((40 * Math.PI) / 180)

/** La superficie roscada, desde `t.a` y en las unidades del dibujo: posiciones y normales de triángulos sueltos. */
function helix(t: SolidThread, wall: Wall, pitch: number): { pos: number[]; nor: number[] } {
  const { d, len, radius, u } = threadAxis(t)
  const v = vcross(d, u)
  const profile = threadProfile(t.info)
  const [lo, hi] = wall.ends
  const inside = t.info.internal
  // Hasta dónde llega el filete, y desde dónde va perdiendo profundidad si no hay chaflán.
  const [start, stop] = [lo.taper ? lo.z : Math.max(lo.z, 0), hi.taper ? hi.z : Math.min(hi.z, len)]
  const fade = (z: number): number => Math.max(0, Math.min(1, lo.taper ? 1 : (z - start) / (RUNOUT * pitch), hi.taper ? 1 : (stop - z) / (RUNOUT * pitch)))
  /** Radio de la pieza sin rosca: el cilindro y sus chaflanes. */
  const blank = (z: number): number => {
    if (lo.taper && z < 0) return radius + ((lo.r - radius) * z) / lo.z
    if (hi.taper && z > len) return radius + ((hi.r - radius) * (z - len)) / (hi.z - len)
    return radius
  }
  const at = (z: number, r: number, side: number): Vec3 => {
    const [c, s] = [r * Math.cos((TAU * side) / SIDES), r * Math.sin((TAU * side) / SIDES)]
    return [0, 1, 2].map((a) => z * d[a] + c * u[a] + s * v[a]) as Vec3
  }
  const pos: number[] = []
  const nor: number[] = []
  /** Un cuadrado de la grilla, con la normal de cada esquina: dos triángulos, sin los que quedaron en nada. */
  const quad = (p: readonly Vec3[], n: readonly Vec3[]): void => {
    for (const tri of inside ? [[0, 2, 1], [0, 3, 2]] : [[0, 1, 2], [0, 2, 3]]) {
      if (Math.hypot(...vcross(vsub(p[tri[1]], p[tri[0]]), vsub(p[tri[2]], p[tri[0]]))) < 1e-7 * radius * pitch) continue
      for (const c of tri) {
        pos.push(...p[c])
        nor.push(...n[c])
      }
    }
  }

  // Filas a lo largo de la hélice: la fila `i` al completar la vuelta es la `i + turn` del principio.
  const turn = profile.length - 1
  const first = Math.floor(start / pitch) - 1
  const rows = turn * (Math.ceil(stop / pitch) - first) + 1
  const grid = Array.from({ length: rows }, (_, i) =>
    Array.from({ length: SIDES + 1 }, (_, j) => {
      const row = (first + Math.floor(i / turn) + profile[i % turn][0]) * pitch
      const z = Math.max(start, Math.min(stop, row + (pitch * j) / SIDES))
      const cut = pitch * depthAt(profile, z / pitch - j / SIDES) * fade(z)
      return at(z, inside ? Math.max(blank(z), radius + cut) : Math.min(blank(z), radius - cut), j)
    }),
  )
  const flip = inside ? -1 : 1
  const faces = grid.slice(0, -1).map((low, i) =>
    Array.from({ length: SIDES }, (_, j) => {
      const n = vcross(vsub(grid[i + 1][j + 1], low[j]), vsub(grid[i + 1][j], low[j + 1]))
      const l = Math.hypot(...n)
      return l > 1e-7 * radius * pitch ? (n.map((c) => (flip * c) / l) as Vec3) : null
    }),
  )
  const face = (i: number, j: number): Vec3 | null => (j < 0 ? faces[i - turn]?.[j + SIDES] : j >= SIDES ? faces[i + turn]?.[j - SIDES] : faces[i]?.[j]) ?? null
  faces.forEach((line, i) => line.forEach((own, j) => {
    if (!own) return
    const corner = (di: number, dj: number): Vec3 => {
      const around = [face(i + di - 1, j + dj - 1), face(i + di - 1, j + dj), face(i + di, j + dj - 1), face(i + di, j + dj)].filter((f): f is Vec3 => !!f && vdot(f, own) > COS_SHARP)
      return vnorm(around.reduce<Vec3>((m, f) => [m[0] + f[0], m[1] + f[1], m[2] + f[2]], [0, 0, 0]))
    }
    quad([grid[i][j], grid[i][j + 1], grid[i + 1][j + 1], grid[i + 1][j]], [corner(0, 0), corner(0, 1), corner(1, 1), corner(1, 0)])
  }))
  // Lo que queda liso de la cara, a cada lado.
  for (const [z0, z1] of [[lo.z, start], [stop, hi.z]]) if (z1 - z0 > 1e-6 * radius) for (let j = 0; j < SIDES; j++) {
    const [n0, n1] = [at(0, flip, j), at(0, flip, j + 1)]
    quad([at(z0, radius, j), at(z0, radius, j + 1), at(z1, radius, j + 1), at(z1, radius, j)], [n0, n1, n1, n0])
  }
  return { pos, nor }
}

/** El paso en unidades del dibujo; las medidas de la rosca van en mm: un dibujo en pulgadas, o una pieza escalada. Un agujero apenas más grande no cambia el paso. */
function pitchOf(t: SolidThread): number {
  const f = FORMS[t.info.series]
  const nominal = t.info.d / 2 - (t.info.internal ? f.depth[1] * t.info.pitch : 0)
  const k = threadAxis(t).radius / nominal
  return t.info.pitch * (Math.abs(k - 1) < 0.1 ? 1 : k)
}
/** El paso más chico de las roscas, en unidades del dibujo; 0 si no hay. */
export const finestPitch = (threads: readonly SolidThread[]): number => (threads.length ? Math.min(...threads.map(pitchOf)) : 0)

/** La pieza con los filetes de sus roscas, y de qué triángulo original salió cada uno; null si no hay ninguna que se pueda. */
export function withThreads(s: Soup, threads: readonly SolidThread[]): { soup: Soup; from: Uint32Array } | null {
  const all = threads.flatMap((t) => {
    const wall = findWall(s, t)
    return wall ? [{ t, wall, made: helix(t, wall, pitchOf(t)) }] : []
  })
  if (!all.length) return null
  const gone = new Set(all.flatMap((m) => m.wall.triangles))
  const count = (s.index ? s.index.length : s.pos.length / 3) / 3
  const rest = Array.from({ length: count }, (_, i) => i).filter((i) => !gone.has(i))
  const total = rest.length + all.reduce((n, m) => n + m.made.pos.length / 9, 0)
  const [pos, nor, from] = [new Float32Array(9 * total), new Float32Array(9 * total), new Uint32Array(total)]
  rest.forEach((i, k) => {
    from[k] = i
    for (let c = 0; c < 3; c++) for (let a = 0; a < 3; a++) {
      const q = 3 * (s.index ? s.index[3 * i + c] : 3 * i + c) + a
      pos[9 * k + 3 * c + a] = s.pos[q]
      nor[9 * k + 3 * c + a] = s.nor[q]
    }
  })
  let k = rest.length
  for (const { t, wall, made } of all) {
    const at = vsub(t.a, s.origin as Vec3)
    nor.set(made.nor, 9 * k)
    for (let i = 0; i < made.pos.length; i++) pos[9 * k + i] = made.pos[i] + at[i % 3]
    from.fill(wall.triangles[0], k, (k += made.pos.length / 9))
  }
  return { soup: { pos, nor, index: null, face: (i) => s.face!(from[i]), origin: s.origin }, from }
}
