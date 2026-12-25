import { fitRound, nearest, rhoOf, same, upright, type RoundFit } from '../../core/geom/round'
import { vadd, vcross, vdot, vlen, vnorm, vscale, vsub } from '../../core/geom/vec3'
import type { Vec3 } from '../../core/math'
import type { RawShape } from './types'
import { weldRows } from './weld'

/**
 * Qué superficie es cada cara de una pieza, para apoyarle la textura como corresponde: la chapa plana, el eje
 * desenrollado, la punta torneada desde su centro. Se reconoce por sus puntos y sus normales, así sirve igual para un
 * sólido de Cota y para una pieza importada. En metros, desde la esquina de la pieza.
 */
export type Surface =
  /** `turn`: por dónde giraría en un torno; null si es un plano fresado en una pieza torneada. */
  | { kind: 'plane'; u: Vec3; v: Vec3; turn: Turn | null; radius: number }
  /** Punta plana de una pieza de revolución. */
  | { kind: 'end'; turn: Turn; radius: number }
  | { kind: 'round'; turn: Turn; radius: number; profile: Profile }
  /** Cono que se angosta mucho: se desarrolla como un cono de papel. `sin`: del ángulo entre el eje y la generatriz. */
  | { kind: 'cone'; turn: Turn; radius: number; sin: number }
  /** Empalme entre planos: sigue la textura del plano que toca. */
  | { kind: 'blend'; turn: Turn; radius: number; u: Vec3; v: Vec3 }
  | { kind: 'free' }

/** Eje de una o varias caras redondas. El ángulo cero mira hacia `x`; la altura cero está en el medio de la pieza. */
export interface Turn {
  at: Vec3
  axis: Vec3
  x: Vec3
  y: Vec3
}

/** Largo recorrido sobre la superficie, de abajo hacia arriba: una recta (cilindro, cono) o un arco (esfera, empalme). */
export type Profile = { kind: 'line'; from: number; slope: number } | { kind: 'arc'; from: number; rho: number; h: number; r: number; mid: number; start: number }

/** Con más caras que esto (una malla importada cara por cara) no vale la pena reconocerlas: van con la proyección de caja. */
const MAX_FACES = 3000
/** Puntos de cada cara que alcanzan para reconocerla. */
const SAMPLES = 240
/** Desde cuánto se aparta el centro de las caras de un eje se sabe que no dan la vuelta entera (285°). */
const OPEN = 0.3

const FREE: Surface = { kind: 'free' }

interface Face {
  tris: number[]
  area: number
  /** Normal si es plana. */
  flat: Vec3 | null
  /** Puntos y normales, algunos. */
  p: Vec3[]
  n: Vec3[]
  lo: Vec3
  hi: Vec3
  round?: Round
}

interface Round extends RoundFit {
  group?: Group
}

/** Caras que comparten eje: un mismo cilindro partido en dos se textura como uno. */
interface Group {
  axis: Vec3
  at: Vec3
  /** Suma de las direcciones hacia afuera, por área: cerca de cero si dan la vuelta entera. */
  side: Vec3
  area: number
  turn: Turn
  open: boolean
}

type Measure = readonly [rho: number, h: number]

export function surfacesOf(raw: RawShape): Surface[] {
  const count = (raw.face?.reduce((m, f) => Math.max(m, f), 0) ?? 0) + 1
  if (count > MAX_FACES) return new Array<Surface>(count).fill(FREE)
  const faces = facesOf(raw)
  const lo = [0, 1, 2].map((k) => Math.min(...faces.map((f) => f.lo[k]))) as Vec3
  const hi = [0, 1, 2].map((k) => Math.max(...faces.map((f) => f.hi[k]))) as Vec3
  const center = vscale(vadd(lo, hi), 0.5)
  const size = vsub(hi, lo)
  const order = [0, 1, 2].sort((a, b) => size[b] - size[a] || a - b)
  for (const f of faces) if (!f.flat) f.round = fitRound(f.p, f.n) ?? undefined
  const groups = groupAxes(faces, center, vlen(size), raw)
  const planes = new Map<Face, Surface & { kind: 'plane' }>()
  for (const f of faces) if (f.flat) planes.set(f, planeFrame(f, f.flat, order, raw, groups))
  return faces.map((f) => {
    if (f.flat) return turnedEnd(f, f.flat, groups) ?? planes.get(f)!
    if (!f.round) return FREE
    return roundSurface(f, f.round, planes)
  })
}

// ---------------------------------------------------------------------------------------------
// Caras
// ---------------------------------------------------------------------------------------------

function facesOf({ position: P, normal: N, face }: RawShape): Face[] {
  const out: Face[] = []
  const count = P.length / 9
  for (let t = 0; t < count; t++) {
    const id = face?.[t] ?? 0
    const f = (out[id] ??= { tris: [], area: 0, flat: null, p: [], n: [], lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity] })
    f.tris.push(t)
  }
  for (const f of out) {
    let best = 0
    const geo = f.tris.map((t) => {
      const c = triCross(P, t)
      const a = vlen(c)
      f.area += a / 2
      if (a > best) [best, f.flat] = [a, vscale(c, 1 / a)]
      for (let i = 9 * t; i < 9 * t + 9; i++) {
        const k = i % 3
        if (P[i] < f.lo[k]) f.lo[k] = P[i]
        if (P[i] > f.hi[k]) f.hi[k] = P[i]
      }
      return [c, a] as const
    })
    // Una astilla no dice nada de la dirección de la cara.
    if (f.flat && geo.some(([c, a]) => a > 1e-6 * best && vdot(c, f.flat!) < 0.99995 * a)) f.flat = null
    if (f.flat && vdot(f.flat, at3(N, 3 * f.tris[0])) < 0) f.flat = vscale(f.flat, -1)
    let step = Math.max(1, Math.floor((3 * f.tris.length) / SAMPLES))
    // Que no caiga siempre en la misma esquina de los triángulos.
    while (step > 1 && (step % 2 === 0 || step % 3 === 0)) step++
    for (let i = 0; i < 3 * f.tris.length; i += step) {
      const v = 3 * f.tris[Math.floor(i / 3)] + (i % 3)
      f.p.push(at3(P, v))
      f.n.push(at3(N, v))
    }
  }
  return out
}

const at3 = (a: Float32Array, v: number): Vec3 => [a[3 * v], a[3 * v + 1], a[3 * v + 2]]

function triCross(P: Float32Array, t: number): Vec3 {
  const a = at3(P, 3 * t)
  return vcross(vsub(at3(P, 3 * t + 1), a), vsub(at3(P, 3 * t + 2), a))
}

// ---------------------------------------------------------------------------------------------
// Caras redondas
// ---------------------------------------------------------------------------------------------

function groupAxes(faces: readonly Face[], center: Vec3, size: number, raw: RawShape): Group[] {
  const groups: Group[] = []
  for (const f of faces) {
    const r = f.round
    if (!r || r.sphere) continue
    let g = groups.find((o) => vdot(o.axis, r.axis) > 0.99995 && rhoOf(r.at, o.at, o.axis) < 1e-3 * size)
    if (!g) groups.push((g = { axis: r.axis, at: r.at, side: [0, 0, 0], area: 0, turn: null!, open: false }))
    join(g, f, raw)
  }
  // Una esfera en la punta de un eje gira con él; suelta, sobre el suyo.
  for (const f of faces) if (f.round?.sphere) {
    const r = f.round
    let g = groups.find((o) => rhoOf(r.at, o.at, o.axis) < 1e-3 * size)
    if (!g) groups.push((g = { axis: r.axis, at: r.at, side: [0, 0, 0], area: 0, turn: null!, open: false }))
    join(g, f, raw)
  }
  for (const g of groups) {
    g.open = vlen(g.side) > OPEN * g.area
    const at = vadd(g.at, vscale(g.axis, vdot(vsub(center, g.at), g.axis)))
    // Si no da la vuelta entera, la costura queda del lado que falta.
    g.turn = turnOf(at, g.axis, g.open ? g.side : square(g.axis))
  }
  return groups
}

function join(g: Group, f: Face, { position: P }: RawShape): void {
  f.round!.group = g
  for (const t of f.tris) {
    const a = vlen(triCross(P, t)) / 2
    const d = vsub(vscale(vadd(vadd(at3(P, 3 * t), at3(P, 3 * t + 1)), at3(P, 3 * t + 2)), 1 / 3), g.at)
    g.side = vadd(g.side, vscale(vnorm(vsub(d, vscale(g.axis, vdot(d, g.axis)))), a))
    g.area += a
  }
}

/** El eje del mundo que sigue al dominante. */
const square = (axis: Vec3): Vec3 => {
  const k = axis.reduce((m, v, i) => (Math.abs(v) > Math.abs(axis[m]) ? i : m), 0)
  return [0, 1, 2].map((i) => (i === (k + 1) % 3 ? 1 : 0)) as Vec3
}

function turnOf(at: Vec3, axis: Vec3, toward: Vec3): Turn {
  const x = vnorm(vsub(toward, vscale(axis, vdot(toward, axis))))
  return { at, axis, x, y: vcross(axis, x) }
}

/** Distancia al eje y altura. */
export function measureOf(t: Turn, p: Vec3): Measure {
  const d = vsub(p, t.at)
  return [Math.hypot(vdot(d, t.x), vdot(d, t.y)), vdot(d, t.axis)]
}

function roundSurface(f: Face, r: Round, planes: ReadonlyMap<Face, Surface & { kind: 'plane' }>): Surface {
  const g = r.group!
  const m = f.p.map((p) => measureOf(g.turn, p))
  const rho = m.map((v) => v[0])
  const [thin, wide] = [Math.min(...rho), Math.max(...rho)]
  const cylinder = !r.sphere && wide - thin <= 0.005 * wide
  if (g.open) {
    if (r.sphere) return FREE
    if (!cylinder) return FREE
    return blend(f, g, wide, planes) ?? { kind: 'round', turn: g.turn, radius: wide, profile: { kind: 'line', from: 0, slope: 1 } }
  }
  if (cylinder) return { kind: 'round', turn: g.turn, radius: wide, profile: { kind: 'line', from: 0, slope: 1 } }
  // En el corte que pasa por el eje, las normales de un cono son paralelas; las de un arco se juntan en su centro. Sobre el eje no hay corte.
  const side = m.flatMap((v, i) => (v[0] > 1e-3 * wide ? [i] : []))
  const N = side.map((i): Vec3 => {
    const d = vsub(f.p[i], g.turn.at)
    const out = vnorm(vsub(d, vscale(g.axis, vdot(d, g.axis))))
    return vnorm([vdot(f.n[i], out), vdot(f.n[i], g.axis), 0])
  })
  const low = Math.min(...m.map((v) => v[1]))
  if (N.every((n) => vdot(n, N[0]) > 0.9999)) {
    const [out, up] = N[0]
    // `out`: cuánto mira al costado; con la generatriz perpendicular a la normal, ρ cambia −up/out por unidad de altura.
    if (thin > 0.5 * wide || Math.abs(up) < 1e-6) return { kind: 'round', turn: g.turn, radius: (thin + wide) / 2, profile: { kind: 'line', from: low, slope: 1 / Math.max(Math.abs(out), 0.01) } }
    return { kind: 'cone', turn: g.turn, radius: wide, sin: Math.abs(up) }
  }
  const c = nearest(side.map((i): Vec3 => [m[i][0], m[i][1], 0]), N)
  const away = c && m.map(([a, b]) => Math.hypot(a - c[0], b - c[1]))
  if (!c || !away || !same(away, 0.01)) return { kind: 'round', turn: g.turn, radius: wide, profile: { kind: 'line', from: 0, slope: 1 } }
  const [dx, dy] = m.reduce(([x, y], [a, b]) => [x + a - c[0], y + b - c[1]], [0, 0])
  const tube = Math.max(...away)
  const profile = { kind: 'arc' as const, from: low, rho: c[0], h: c[1], r: tube, mid: Math.hypot(dx, dy) > 0.05 * tube * m.length ? Math.atan2(dy, dx) : 0, start: 0 }
  // La vuelta empieza donde la cara está más abajo, para seguir a la de al lado.
  profile.start = arcAngle(profile, m[m.findIndex((v) => v[1] === low)])
  return { kind: 'round', turn: g.turn, radius: r.sphere ? wide : (thin + wide) / 2, profile }
}

/** Ángulo sobre el arco del perfil, creciente hacia arriba, sin salto en el medio de la cara. */
function arcAngle(a: Extract<Profile, { kind: 'arc' }>, [rho, h]: Measure): number {
  const t = Math.atan2(h - a.h, rho - a.rho) - a.mid
  const way = Math.cos(a.mid) < 0 ? -1 : 1
  return way * (t - 2 * Math.PI * Math.round(t / (2 * Math.PI)))
}

/** Largo recorrido sobre la superficie hasta un punto. */
export const profileLength = (p: Profile, m: Measure): number => p.from + (p.kind === 'line' ? (m[1] - p.from) * p.slope : p.r * (arcAngle(p, m) - p.start))

/** Un tramo de cilindro que nace tangente a un plano sigue su textura: la veta de una tapa no se corta en la esquina redondeada. */
function blend(f: Face, g: Group, radius: number, planes: ReadonlyMap<Face, Surface & { kind: 'plane' }>): Surface | null {
  const near = 0.01 * radius
  let best: Face | null = null
  for (const p of planes.keys()) {
    const n = p.flat!
    if (best && p.area <= best.area) continue
    if (Math.abs(vdot(n, g.axis)) > 1e-3 || Math.abs(Math.abs(vdot(vsub(g.turn.at, p.p[0]), n)) - radius) > near) continue
    if ([0, 1, 2].some((k) => p.lo[k] > f.hi[k] + near || p.hi[k] < f.lo[k] - near)) continue
    if (f.n.some((v) => vdot(v, n) > 0.9999)) best = p
  }
  if (!best) return null
  const n = best.flat!
  const { u, v } = planes.get(best)!
  return { kind: 'blend', turn: turnOf(g.turn.at, g.axis, vdot(vsub(g.turn.at, best.p[0]), n) < 0 ? n : vscale(n, -1)), radius, u, v }
}

// ---------------------------------------------------------------------------------------------
// Caras planas
// ---------------------------------------------------------------------------------------------

/** Direcciones en que se mira si el contorno es redondo, y cuántas pueden fallar: una punta con un plano fresado sigue siendo torneada. */
const [AROUND, ROUND_ENOUGH] = [36, 0.7]

function turnedEnd(f: Face, n: Vec3, groups: readonly Group[]): Surface | null {
  for (const g of groups) {
    if (g.open || Math.abs(vdot(g.axis, n)) < 0.99995) continue
    const xy = f.p.map((p) => [vdot(vsub(p, g.turn.at), g.turn.x), vdot(vsub(p, g.turn.at), g.turn.y)])
    const radius = Math.max(...xy.map(([x, y]) => Math.hypot(x, y)))
    let ok = 0
    for (let i = 0; i < AROUND; i++) {
      const [c, s] = [Math.cos((2 * Math.PI * i) / AROUND), Math.sin((2 * Math.PI * i) / AROUND)]
      if (Math.max(...xy.map(([x, y]) => x * c + y * s)) > 0.97 * radius) ok++
    }
    if (ok >= ROUND_ENOUGH * AROUND) return { kind: 'end', turn: g.turn, radius }
  }
  return null
}

/** U corre a lo largo del lado más largo de la cara, y V cruzado. `order`: ejes de la pieza, del más largo al más corto. */
function planeFrame(f: Face, n: Vec3, order: readonly number[], raw: RawShape, groups: readonly Group[]): Surface & { kind: 'plane' } {
  const unit = (k: number): Vec3 => [0, 1, 2].map((i) => (i === k ? 1 : 0)) as Vec3
  const flat = (a: Vec3): Vec3 => vsub(a, vscale(n, vdot(a, n)))
  const long = vnorm(flat(unit(order.find((k) => Math.abs(n[k]) < 0.9)!)))
  const dir = longestSide(f, n, long, raw) ?? long
  const u = upright(dir)
  // Una brida cuadrada también gira sobre el eje de la pieza; una chapa suelta, sobre su centro.
  const axes = groups.filter((g) => !g.open).sort((a, b) => b.area - a.area)
  const around = axes.find((g) => Math.abs(vdot(g.axis, n)) > 0.99995)?.turn
  const own = axes.length ? null : turnOf(vscale(vadd(f.lo, f.hi), 0.5), upright(n), u)
  const turn = around ?? own
  return { kind: 'plane', u, v: upright(vcross(n, u)), turn, radius: turn ? Math.max(...f.p.map((p) => measureOf(turn, p)[0])) : 0 }
}

/** Dirección en que el contorno de una cara tiene más largo; entre iguales, la más parecida a `prefer`. null si no hay una. */
function longestSide(f: Face, n: Vec3, prefer: Vec3, { position: P }: RawShape): Vec3 | null {
  const v = f.tris.flatMap((t) => [3 * t, 3 * t + 1, 3 * t + 2])
  const { ids, count } = weldRows(v.length, 3, (r, c) => P[3 * v[r] + c] * 1e6)
  const sides = new Map<number, [Vec3, Vec3]>()
  for (let i = 0; i < v.length; i++) {
    const j = i - (i % 3) + ((i + 1) % 3)
    const [a, b] = [ids[i], ids[j]]
    // El lado que comparten dos triángulos es de adentro.
    if (!sides.delete(b * count + a)) sides.set(a * count + b, [at3(P, v[i]), at3(P, v[j])])
  }
  const cross = vcross(n, prefer)
  const bins = new Map<number, [number, number]>()
  let total = 0
  for (const [a, b] of sides.values()) {
    const d = vsub(b, a)
    const l = vlen(d)
    if (!(l > 0)) continue
    total += l
    // Ida y vuelta son la misma dirección: se suma con el ángulo al doble.
    const w = 2 * Math.atan2(vdot(d, cross), vdot(d, prefer))
    const k = Math.round((w * 90) / Math.PI + 360) % 180
    const s = bins.get(k) ?? [0, 0]
    bins.set(k, [s[0] + l * Math.cos(w), s[1] + l * Math.sin(w)])
  }
  let [best, score] = [null as [number, number] | null, 0.1 * total]
  for (const s of bins.values()) {
    const l = Math.hypot(...s)
    const w = l + 1e-3 * total * (s[0] / l)
    if (w > score) [best, score] = [s, w]
  }
  if (!best) return null
  const w = Math.atan2(best[1], best[0]) / 2
  return vnorm(vadd(vscale(prefer, Math.cos(w)), vscale(cross, Math.sin(w))))
}
