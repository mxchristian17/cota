import { insetFace, type Side } from './faceInset'
import type { RawShape } from './types'
import { weldRows } from './weld'

/**
 * Aristas redondeadas a la vista. Ninguna pieza real tiene aristas perfectas: el filo siempre toma un hilo de luz, y sin
 * él un render parece de juguete. Acá no se cambia la forma: junto a cada arista viva se agrega una franja angosta donde
 * la normal gira de una cara a la otra, que es lo que ve la luz.
 */
type V3 = [number, number, number]

interface HardEdge {
  /** Esquina del triángulo de donde sale. */
  key: number
  a: V3
  b: V3
  /** Normales de la cara vecina en cada punta. */
  na: V3
  nb: V3
  /** Hacia adentro de esta cara, perpendicular a la arista. */
  inward: V3
}

/** Una pieza con más aristas vivas que esto (una malla importada ruidosa) queda como está. */
const MAX_EDGES = 30000
/** Desde qué ángulo entre caras una arista es viva. */
const COS_HARD = Math.cos((25 * Math.PI) / 180)

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const unit = (a: V3): V3 => {
  const l = Math.hypot(...a) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}
const mix = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]

interface Vert {
  p: V3
  n: V3
}

/** `limit`: con más triángulos que esto, la pieza queda como está. */
export function softenEdges(same: RawShape, width: number, limit = Infinity): RawShape {
  const { position: pos, normal: nor, face: ids } = same
  const count = pos.length / 9
  if (!(width > 0) || !count) return same
  // Puntos soldados a una millonésima de metro.
  const { ids: vid, count: points } = weldRows(count * 3, 3, (r, c) => pos[3 * r + c] * 1e6)
  const P = (i: number): V3 => [pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]]
  const N = (i: number): V3 => [nor[3 * i], nor[3 * i + 1], nor[3 * i + 2]]
  const owner = new Map<number, number>()
  const key = (a: number, b: number): number => a * points + b
  for (let t = 0; t < count; t++) for (let k = 0; k < 3; k++) owner.set(key(vid[3 * t + k], vid[3 * t + ((k + 1) % 3)]), 3 * t + k)

  // Caras: triángulos unidos por aristas suaves. Las aristas vivas y convexas quedan en la lista de su cara.
  const face = new Int32Array(count).map((_, i) => i)
  const root = (i: number): number => {
    while (face[i] !== i) i = face[i] = face[face[i]]
    return i
  }
  const hard: Array<[number, HardEdge]> = []
  for (let t = 0; t < count; t++) for (let k = 0; k < 3; k++) {
    const i = 3 * t + k
    const j = 3 * t + ((k + 1) % 3)
    const o = owner.get(key(vid[j], vid[i]))
    if (o === undefined) continue
    const u = Math.floor(o / 3)
    const oi = 3 * u + ((o % 3) + 1) % 3 // la vecina recorre la arista al revés: `o` es j, el siguiente es i
    const [n1, n2, m1, m2] = [N(i), N(j), N(oi), N(o)]
    if (dot(n1, m1) > COS_HARD && dot(n2, m2) > COS_HARD) {
      face[root(t)] = root(u)
      continue
    }
    const [a, b, c] = [P(i), P(j), P(3 * t + ((k + 2) % 3))]
    const far = P(3 * u + (((o % 3) + 2) % 3))
    const mid = unit([n1[0] + n2[0], n1[1] + n2[1], n1[2] + n2[2]])
    // Cóncava: la cara vecina sube por delante de ésta. Ahí no hay filo que redondear.
    if (dot(sub(far, a), mid) > 1e-7) continue
    const d = unit(sub(b, a))
    const h = sub(c, a)
    const along = dot(h, d)
    hard.push([t, { key: i, a, b, na: m1, nb: m2, inward: unit([h[0] - along * d[0], h[1] - along * d[1], h[2] - along * d[2]]) }])
  }
  if (!hard.length || hard.length > MAX_EDGES) return same
  const byFace = new Map<number, HardEdge[]>()
  for (const [t, e] of hard) {
    const r = root(t)
    const list = byFace.get(r)
    if (list) list.push(e)
    else byFace.set(r, [e])
  }

  const outP: number[] = []
  const outN: number[] = []
  const outF: number[] = []
  const put = (v: Vert, near: readonly HardEdge[]): void => {
    outP.push(...v.p)
    outN.push(...softNormal(v, near, width))
  }
  const byRoot = new Map<number, number[]>()
  for (let t = 0; t < count; t++) {
    const r = root(t)
    const list = byRoot.get(r)
    if (list) list.push(t)
    else byRoot.set(r, [t])
  }
  for (const [r, tris] of byRoot) {
    const edges = byFace.get(r) ?? []
    if (edges.length && flatFace(tris, edges)) continue
    for (const t of tris) {
      const tri = [0, 1, 2].map((k): Vert => ({ p: P(3 * t + k), n: N(3 * t + k) }))
      const near = edges.filter((e) => close(tri, e, width))
      let polys: Vert[][] = [tri]
      for (const e of near) polys = polys.flatMap((q) => (touches(q, e, width) ? split(q, e, width) : [q]))
      for (const q of polys) for (let k = 1; k + 1 < q.length; k++) {
        put(q[0], near)
        put(q[k], near)
        put(q[k + 1], near)
        if (ids) outF.push(ids[t])
      }
      if (outP.length / 9 > limit) return same
    }
  }

  /** Una cara plana se arma por su contorno; false si no es plana o no se puede. */
  function flatFace(tris: readonly number[], edges: readonly HardEdge[]): boolean {
    // Dos caras a ras, cada una con lo suyo: armadas juntas se perdería dónde termina una y empieza la otra.
    if (ids && tris.some((t) => ids[t] !== ids[tris[0]])) return false
    const n = unit(N(3 * tris[0]))
    let area = 0
    for (const t of tris) {
      for (let k = 0; k < 3; k++) if (dot(N(3 * t + k), n) < 0.99999) return false
      const [a, b, c] = [P(3 * t), P(3 * t + 1), P(3 * t + 2)]
      const [x, y] = [sub(b, a), sub(c, a)]
      area += dot([x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]], n) / 2
    }
    const own = root(tris[0])
    const hardAt = new Map(edges.map((e) => [e.key, e]))
    const at = new Map<number, V3>()
    const sides: Array<Side & { edge?: HardEdge }> = []
    for (const t of tris) for (let k = 0; k < 3; k++) {
      const [i, j] = [3 * t + k, 3 * t + ((k + 1) % 3)]
      const twin = owner.get(key(vid[j], vid[i]))
      if (twin !== undefined && root(Math.floor(twin / 3)) === own) continue
      const edge = hardAt.get(i)
      at.set(vid[i], P(i))
      at.set(vid[j], P(j))
      sides.push({ from: vid[i], to: vid[j], soft: !!edge, edge })
    }
    const f = insetFace(sides, (v) => at.get(v)!, n, width, area)
    if (!f) return false
    for (const i of f.tris) put({ p: [...f.points[i]], n }, f.touching[i].flatMap((k) => sides[k].edge ?? []))
    if (ids) for (let i = 0; i < f.tris.length; i += 3) outF.push(ids[tris[0]])
    return true
  }
  return { position: new Float32Array(outP), normal: new Float32Array(outN), ...(ids && { face: new Uint32Array(outF) }) }
}

/** ¿La franja de la arista puede tocar el triángulo? (por sus cajas) */
function close(tri: readonly Vert[], e: HardEdge, w: number): boolean {
  for (let k = 0; k < 3; k++) {
    if (Math.max(tri[0].p[k], tri[1].p[k], tri[2].p[k]) < Math.min(e.a[k], e.b[k]) - w) return false
    if (Math.min(tri[0].p[k], tri[1].p[k], tri[2].p[k]) > Math.max(e.a[k], e.b[k]) + w) return false
  }
  return true
}

/** ¿La franja toca de verdad este pedazo? Sin esto, cada arista de un agujero corta toda la cara. */
function touches(q: readonly Vert[], e: HardEdge, w: number): boolean {
  const ab = sub(e.b, e.a)
  const len = Math.hypot(...ab) || 1
  let [lo, hi, near] = [Infinity, -Infinity, Infinity]
  for (const v of q) {
    const d = sub(v.p, e.a)
    const s = dot(d, ab) / len
    if (s < lo) lo = s
    if (s > hi) hi = s
    near = Math.min(near, dot(d, e.inward))
  }
  return near < w * 0.999 && hi > -w && lo < len + w
}

/** Corta el polígono por el borde interior de la franja. */
function split(q: Vert[], e: HardEdge, w: number): Vert[][] {
  const side = q.map((v) => dot(sub(v.p, e.a), e.inward) - w)
  const eps = w * 1e-3
  if (side.every((s) => s >= -eps) || side.every((s) => s <= eps)) return [q]
  const lo: Vert[] = []
  const hi: Vert[] = []
  for (let i = 0; i < q.length; i++) {
    const j = (i + 1) % q.length
    if (side[i] <= eps) lo.push(q[i])
    if (side[i] >= -eps) hi.push(q[i])
    if ((side[i] < -eps && side[j] > eps) || (side[i] > eps && side[j] < -eps)) {
      const t = side[i] / (side[i] - side[j])
      const v: Vert = { p: mix(q[i].p, q[j].p, t), n: mix(q[i].n, q[j].n, t) }
      lo.push(v)
      hi.push(v)
    }
  }
  return [lo, hi].filter((x) => x.length > 2)
}

/** Normal en la franja: la de la cara más la de cada cara vecina, según qué tan cerca está su arista. */
function softNormal(v: Vert, near: readonly HardEdge[], w: number): V3 {
  let n = v.n
  // Los tramos de un mismo borde (un círculo) cuentan una sola vez: el más cercano.
  const seen: Array<{ m: V3; k: number }> = []
  for (const e of near) {
    const ab = sub(e.b, e.a)
    const len = dot(ab, ab)
    const s = len > 0 ? Math.min(1, Math.max(0, dot(sub(v.p, e.a), ab) / len)) : 0
    const d = Math.hypot(...sub(v.p, mix(e.a, e.b, s)))
    const k = 1 - d / w
    if (k <= 1e-3) continue
    const m = unit(mix(e.na, e.nb, s))
    const twin = seen.find((x) => dot(x.m, m) > 0.9)
    if (!twin) seen.push({ m, k })
    else if (k > twin.k) Object.assign(twin, { m, k })
  }
  for (const { m, k } of seen) n = [n[0] + m[0] * k, n[1] + m[1] * k, n[2] + m[2] * k]
  return unit(Math.hypot(...n) < 1e-9 ? v.n : n)
}
