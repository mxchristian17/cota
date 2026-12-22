import { Earcut } from 'three/src/extras/Earcut.js'

type V3 = readonly [number, number, number]
type V2 = [number, number]

/** Un lado del contorno de una cara, con la cara a su izquierda. `soft`: su filo toma luz. */
export interface Side {
  from: number
  to: number
  soft: boolean
}

export interface Inset {
  tris: number[]
  points: V3[]
  /** Lados cuyo filo toca cada punto; vacío en los de adentro, que miran como la cara. */
  touching: number[][]
}

/** Desde qué giro entre dos lados hay una esquina, y no una curva en tramos. */
const COS_CORNER = 0.95
/** Con más lados que esto conviene el método general. */
const MAX_SIDES = 900
const cross2 = (a: V2, b: V2): number => a[0] * b[1] - a[1] * b[0]

/**
 * Arma una cara plana por su contorno: una franja de `w` junto a los filos y el interior de una vez. Da unos tres
 * triángulos por lado, vengan como vengan los de la cara. null si no se puede (contorno abierto, o más angosto que las
 * franjas): ahí sirve el método general.
 */
export function insetFace(sides: readonly Side[], at: (vertex: number) => V3, normal: V3, w: number, area: number): Inset | null {
  if (sides.length < 3 || sides.length > MAX_SIDES) return null
  const next = new Map<number, number>()
  for (let i = 0; i < sides.length; i++) {
    if (next.has(sides[i].from)) return null // dos contornos que se tocan en un punto
    next.set(sides[i].from, i)
  }
  const [u, v] = basis(normal)
  const flat = (p: V3): V2 => [p[0] * u[0] + p[1] * u[1] + p[2] * u[2], p[0] * v[0] + p[1] * v[1] + p[2] * v[2]]

  const loops: number[][] = []
  const seen = new Set<number>()
  for (let s = 0; s < sides.length; s++) {
    if (seen.has(s)) continue
    const loop: number[] = []
    for (let i: number | undefined = s; i !== undefined && !seen.has(i); i = next.get(sides[i].to)) {
      seen.add(i)
      loop.push(i)
    }
    if (loop.length < 3 || sides[loop[loop.length - 1]].to !== sides[loop[0]].from) return null
    loops.push(loop)
  }

  const border: V2[] = []
  const inside: V2[] = []
  const inner: V3[] = []
  const out: number[] = []
  const into: number[] = []
  const strips: Array<[number, number]> = []
  /** Puntos a una franja de cada esquina: sin ellos, el brillo del filo se torcería a lo largo de todo el lado. */
  const extra: Array<{ p: V2; at: V3; side: number }> = []
  const near = new Map<string, number>()
  const rings: Array<{ start: number; n: number; area: number }> = []
  for (const loop of loops) {
    const start = border.length
    const n = loop.length
    const pts = loop.map((i) => flat(at(sides[i].from)))
    const dirs = pts.map((p, i): V2 => {
      const q = pts[(i + 1) % n]
      const l = Math.hypot(q[0] - p[0], q[1] - p[1])
      return l > 0 ? [(q[0] - p[0]) / l, (q[1] - p[1]) / l] : [0, 0]
    })
    for (let i = 0; i < n; i++) {
      const k = (i + n - 1) % n
      const move = corner(dirs[k], dirs[i], sides[loop[k]].soft ? w : 0, sides[loop[i]].soft ? w : 0)
      if (!move || Math.hypot(...move) > 4 * w) return null
      const p3 = at(sides[loop[i]].from)
      border.push(pts[i])
      inside.push([pts[i][0] + move[0], pts[i][1] + move[1]])
      inner.push([p3[0] + u[0] * move[0] + v[0] * move[1], p3[1] + u[1] * move[0] + v[1] * move[1], p3[2] + u[2] * move[0] + v[2] * move[1]])
      out.push(loop[i])
      into.push(loop[k])
      strips.push([start + i, start + ((i + 1) % n)])
      if (!sides[loop[k]].soft || !sides[loop[i]].soft || dirs[k][0] * dirs[i][0] + dirs[k][1] * dirs[i][1] > COS_CORNER) continue
      for (const [side, dir, way] of [[i, dirs[i], 1], [k, dirs[k], -1]] as const) {
        const d = move[0] * dir[0] + move[1] * dir[1]
        if (d * way <= 0) continue // esquina hacia adentro: el filo no llega
        near.set(`${start + side}|${way}`, extra.length)
        extra.push({ p: [pts[i][0] + dir[0] * d, pts[i][1] + dir[1] * d], at: [p3[0] + (u[0] * dir[0] + v[0] * dir[1]) * d, p3[1] + (u[1] * dir[0] + v[1] * dir[1]) * d, p3[2] + (u[2] * dir[0] + v[2] * dir[1]) * d], side: loop[side] })
      }
    }
    for (let i = 0; i < n; i++) {
      const [a, b] = [inside[start + i], inside[start + ((i + 1) % n)]]
      if ((b[0] - a[0]) * dirs[i][0] + (b[1] - a[1]) * dirs[i][1] < 0) return null // el lado se dio vuelta: no entra
    }
    let twice = 0
    for (let i = 0; i < n; i++) twice += cross2(inside[start + i], inside[start + ((i + 1) % n)])
    rings.push({ start, n, area: twice / 2 })
  }
  if (tooClose(border, inside, strips, out, sides, w)) return null

  const N = border.length
  const tris: number[] = []
  let sum = 0
  const pt = (i: number): V2 => (i < N ? border[i] : i < 2 * N ? inside[i - N] : extra[i - 2 * N].p)
  const push = (a: number, b: number, c: number): boolean => {
    const [p, q, r] = [pt(a), pt(b), pt(c)]
    const s = cross2([q[0] - p[0], q[1] - p[1]], [r[0] - p[0], r[1] - p[1]]) / 2
    if (Math.abs(s) < 1e-13) return true
    if (s < 0) return false
    sum += s
    tris.push(a, b, c)
    return true
  }
  for (const [a, b] of strips) {
    let [from, to] = [a, b]
    const [first, last] = [near.get(`${a}|1`), near.get(`${a}|-1`)]
    if (first !== undefined && !push(a, (from = 2 * N + first), N + a)) return null
    if (last !== undefined && !push((to = 2 * N + last), b, N + b)) return null
    if (!push(from, to, N + b) || !push(from, N + b, N + a)) return null
  }

  // El interior: un contorno de afuera con los agujeros que tiene adentro.
  const outer = rings.filter((r) => r.area > 0)
  if (outer.length !== 1) return null
  const order = [outer[0], ...rings.filter((r) => r !== outer[0])]
  const coords: number[] = []
  const index: number[] = []
  const holes: number[] = []
  for (const r of order) {
    if (coords.length) holes.push(coords.length / 2)
    for (let i = 0; i < r.n; i++) {
      coords.push(...inside[r.start + i])
      index.push(N + r.start + i)
    }
  }
  const ear = Earcut.triangulate(coords, holes, 2) as number[]
  for (let i = 0; i < ear.length; i += 3) {
    const [a, b, c] = [index[ear[i]], index[ear[i + 1]], index[ear[i + 2]]]
    if (!push(a, b, c) && !push(a, c, b)) return null
  }
  if (Math.abs(sum - area) > area * 2e-3) return null
  return {
    tris,
    points: [...out.map((s) => at(sides[s].from)), ...inner, ...extra.map((e) => e.at)],
    touching: [...out.map((s, i) => [into[i], s]), ...inner.map(() => []), ...extra.map((e) => [e.side])],
  }
}

/** Cuánto se corre una esquina para que sus dos lados se corran `d1` y `d2` hacia adentro; null si no hay una sola. */
function corner(a: V2, b: V2, d1: number, d2: number): V2 | null {
  const n1: V2 = [-a[1], a[0]]
  const n2: V2 = [-b[1], b[0]]
  const det = cross2(n1, n2)
  if (Math.abs(det) < 1e-4) return Math.abs(d1 - d2) < 1e-12 && a[0] * b[0] + a[1] * b[1] > 0 ? [n1[0] * d1, n1[1] * d1] : null
  return [(d1 * n2[1] - d2 * n1[1]) / det, (n1[0] * d2 - n2[0] * d1) / det]
}

/** ¿Alguna franja se mete en la de otro lado? (una pared más fina que dos franjas) */
function tooClose(border: readonly V2[], inside: readonly V2[], strips: ReadonlyArray<[number, number]>, out: readonly number[], sides: readonly Side[], w: number): boolean {
  for (let i = 0; i < inside.length; i++) for (const [a, b] of strips) {
    if (a === i || b === i || !sides[out[a]].soft) continue
    const [p, q, x] = [border[a], border[b], inside[i]]
    if (Math.max(p[0], q[0]) < x[0] - w || Math.min(p[0], q[0]) > x[0] + w || Math.max(p[1], q[1]) < x[1] - w || Math.min(p[1], q[1]) > x[1] + w) continue
    const d: V2 = [q[0] - p[0], q[1] - p[1]]
    const l = d[0] * d[0] + d[1] * d[1] || 1
    const t = Math.min(1, Math.max(0, ((x[0] - p[0]) * d[0] + (x[1] - p[1]) * d[1]) / l))
    if (Math.hypot(p[0] + d[0] * t - x[0], p[1] + d[1] * t - x[1]) < w * 0.7) return true
  }
  return false
}

function basis(n: V3): [V3, V3] {
  const a: V3 = Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]
  const x: V3 = [a[1] * n[2] - a[2] * n[1], a[2] * n[0] - a[0] * n[2], a[0] * n[1] - a[1] * n[0]]
  const l = Math.hypot(...x)
  const u: V3 = [x[0] / l, x[1] / l, x[2] / l]
  return [u, [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]]]
}
