import { vadd, vcross, vdot, vlen, vnorm, vscale, vsub } from '../geom/vec3'
import type { Vec3 } from '../math'

/**
 * Cómo se apoya la textura en una pieza o en una cara. El material dice qué imagen es y cuánto mide; el mapeo, por
 * dónde se la proyecta. Sin dependencias del dibujo: funciones puras.
 */

/**
 * `auto`: cada cara según su forma. `planar`: desde un plano. `box`: seis planos. `cylinder`, `sphere`: envuelve. `shrink`:
 * envuelve desde arriba, con un solo polo. `polar`: anillos desde un centro. `face`: una copia entera en cada cara.
 */
export const MAPPING_KINDS = ['auto', 'planar', 'box', 'cylinder', 'sphere', 'shrink', 'polar', 'face'] as const
export type MappingKind = (typeof MAPPING_KINDS)[number]

/** El lugar del mapeo: su centro y las puntas de medio ancho, medio alto y medio fondo. Sólo puntos: cualquier transformación lo lleva. */
export type MappingBox = [Vec3, Vec3, Vec3, Vec3]

export interface Mapping {
  kind: MappingKind
  /** En coordenadas del dibujo; `auto` y `face` no lo usan. */
  box?: MappingBox
  /** Copias a lo ancho y a lo alto. Sin esto, la textura va a su tamaño real. */
  copies?: [number, number]
  /** Corrimiento en milímetros o, con copias, en partes de una. */
  offset?: [number, number]
  /** En grados, en contra de las agujas del reloj. */
  rotation?: number
  /** Espejada a lo ancho, a lo alto. */
  flip?: [boolean, boolean]
  /** En un cilindro: las puntas, planas. */
  caps?: boolean
}

export const AUTO: Mapping = { kind: 'auto' }
/** ¿Se ubica en el espacio? */
export const isPlaced = (kind: MappingKind): boolean => kind !== 'auto' && kind !== 'face'
/** Un mapeo que no dice nada distinto del inicial. */
export const isPlain = (m: Mapping): boolean => m.kind === 'auto' && !m.rotation && !m.offset?.some(Boolean) && !m.flip?.some(Boolean)

export const movedMapping = (m: Mapping, fn: (v: Vec3) => Vec3): Mapping => (m.box ? { ...m, box: m.box.map(fn) as MappingBox } : m)

/** El lugar de un mapeo como ejes de largo uno y medias medidas. */
export interface MappingFrame {
  at: Vec3
  axes: [Vec3, Vec3, Vec3]
  half: Vec3
}

export function frameOf([at, x, y, z]: MappingBox): MappingFrame {
  const [dx, dy, dz] = [x, y, z].map((p) => vsub(p, at))
  // Una escala despareja pudo haber torcido los ejes.
  const w = vnorm(dz)
  const u = vnorm(vsub(dx, vscale(w, vdot(dx, w))))
  const v = vcross(w, u)
  return { at, axes: [u, vdot(v, dy) < 0 ? vscale(v, -1) : v, w], half: [vlen(dx), vlen(dy), vlen(dz)] }
}
export const boxOf = ({ at, axes, half }: MappingFrame): MappingBox => [[...at], ...(axes.map((a, i) => vadd(at, vscale(a, half[i]))) as [Vec3, Vec3, Vec3])]

/** Ejes para mirar hacia `w` con lo de arriba arriba. */
export function uprightAxes(toward: Vec3): [Vec3, Vec3, Vec3] {
  const w = vnorm(toward)
  if (Math.abs(w[2]) > 0.99) {
    const u = vnorm(vsub([1, 0, 0], vscale(w, w[0])))
    return [u, vcross(w, u), w]
  }
  const v = vnorm(vsub([0, 0, 1], vscale(w, w[2])))
  return [vcross(v, w), v, w]
}

/** Lo que gira alrededor de un eje es igual de ancho para todos lados. */
const evened = (kind: MappingKind, [a, b, c]: Vec3): Vec3 => {
  if (kind === 'cylinder' || kind === 'polar') return [Math.max(a, b), Math.max(a, b), c]
  if (kind === 'sphere' || kind === 'shrink') return [Math.max(a, b, c), Math.max(a, b, c), Math.max(a, b, c)]
  return [a, b, c]
}

/** Alrededor de unos puntos, con esos ejes. */
export function fitted(kind: MappingKind, axes: [Vec3, Vec3, Vec3], points: Iterable<Vec3>): MappingFrame {
  const lo: Vec3 = [Infinity, Infinity, Infinity]
  const hi: Vec3 = [-Infinity, -Infinity, -Infinity]
  for (const p of points) axes.forEach((a, i) => {
    const d = vdot(p, a)
    lo[i] = Math.min(lo[i], d)
    hi[i] = Math.max(hi[i], d)
  })
  if (!(hi[0] >= lo[0])) return { at: [0, 0, 0], axes, half: [1, 1, 1] }
  const half = lo.map((v, i) => (hi[i] - v) / 2) as Vec3
  // En una cara plana un lado mide cero, y sin largo su punta no diría hacia dónde mira.
  const least = 0.1 * Math.max(...half) || 1
  return { at: axes.reduce<Vec3>((s, a, i) => vadd(s, vscale(a, (lo[i] + hi[i]) / 2)), [0, 0, 0]), axes, half: evened(kind, half.map((h) => Math.max(h, least)) as Vec3) }
}

/** Una superficie redonda: su eje, un punto de él (en una esfera, el centro) y su radio. */
export interface Round {
  at: Vec3
  axis: Vec3
  radius: number
  sphere: boolean
}
/** Lo que se está mapeando: sus puntos y, si se sabe, hacia dónde miran sus caras o alrededor de qué giran. */
export interface MappingTarget {
  points: readonly Vec3[]
  normal?: Vec3
  round?: Round
}

const AROUND: ReadonlySet<MappingKind> = new Set(['cylinder', 'polar'])
const BALL: ReadonlySet<MappingKind> = new Set(['sphere', 'shrink'])

/** Alrededor de lo mapeado; sobre algo redondo, en su centro y con su radio, aunque sea sólo un pedazo. */
function around(kind: MappingKind, axes: [Vec3, Vec3, Vec3], { points, round: r }: MappingTarget): MappingFrame {
  const f = fitted(kind, axes, points)
  if (!r) return f
  if (r.sphere) return BALL.has(kind) ? { ...f, at: [...r.at], half: [r.radius, r.radius, r.radius] } : f
  const w = axes[2]
  if (!AROUND.has(kind) || Math.abs(vdot(w, r.axis)) < 0.9999) return f
  return { ...f, at: vadd(r.at, vscale(w, vdot(vsub(f.at, r.at), w))), half: [Math.max(r.radius, f.half[0]), Math.max(r.radius, f.half[0]), f.half[2]] }
}

/** Un mapeo recién elegido, alrededor de la pieza o de sus caras. */
export function startMapping(kind: MappingKind, t: MappingTarget): Mapping {
  if (!isPlaced(kind)) return { kind }
  const toward = (kind === 'planar' || kind === 'polar' ? t.normal : undefined) ?? (AROUND.has(kind) && !t.round?.sphere ? t.round?.axis : undefined) ?? [0, 0, 1]
  return { kind, box: boxOf(around(kind, uprightAxes(toward), t)), ...(kind === 'cylinder' ? { caps: true } : {}) }
}

const placed = (m: Mapping, f: MappingFrame): Mapping => ({ ...m, box: boxOf(f) })
/** Cambia el lugar de un mapeo; uno que no lo tiene queda igual. */
const place = (m: Mapping, fn: (f: MappingFrame) => MappingFrame): Mapping => (m.box ? placed(m, fn(frameOf(m.box))) : m)

/** *Align*: mira hacia `toward`, a la medida de lo mapeado. */
export const alignMapping = (m: Mapping, toward: Vec3, t: MappingTarget): Mapping => place(m, () => around(m.kind, uprightAxes(toward), t))
/** *View*: como se ve ahora en la pantalla. */
export const faceView = (m: Mapping, right: Vec3, up: Vec3, t: MappingTarget): Mapping => place(m, () => around(m.kind, [right, up, vcross(right, up)], t))
/** *Fit*: a la medida de lo mapeado, sin girarlo. */
export const fitMapping = (m: Mapping, t: MappingTarget): Mapping => place(m, (f) => around(m.kind, f.axes, t))
/** *Center*: en el medio de lo mapeado, sin cambiar su medida. */
export const centerMapping = (m: Mapping, t: MappingTarget): Mapping => place(m, (f) => ({ ...f, at: around(m.kind, f.axes, t).at }))
/** *Image proportions*: el alto pasa a ser el que le toca al ancho. `aspect`: ancho sobre alto de la imagen. */
export const proportionMapping = (m: Mapping, aspect: number): Mapping =>
  place(m, (f) => {
    const [a, b, c] = f.half
    return { ...f, half: m.kind === 'cylinder' ? [a, b, (Math.PI * a) / aspect] : [a, a / aspect, c] }
  })
export const canProportion = (kind: MappingKind): boolean => kind === 'planar' || kind === 'cylinder'
/** *Region*: un rectángulo marcado en la pantalla, en tres esquinas seguidas: abajo a la izquierda, abajo a la derecha y arriba. */
export function regionMapping(m: Mapping, [a, b, c]: readonly [Vec3, Vec3, Vec3]): Mapping {
  const [x, y] = [vsub(b, a), vsub(c, b)]
  if (!(vlen(x) > 0) || !(vlen(y) > 0)) return m
  const [u, v] = [vnorm(x), vnorm(y)]
  return place(m, ({ half }) => ({ at: vscale(vadd(a, c), 0.5), axes: [u, v, vcross(u, v)], half: evened(m.kind, [vlen(x) / 2, vlen(y) / 2, half[2]]) }))
}

export const moveMapping = (m: Mapping, by: Vec3): Mapping => place(m, (f) => ({ ...f, at: vadd(f.at, by) }))
/** Gira alrededor de uno de sus ejes, en radianes. */
export function turnMapping(m: Mapping, axis: 0 | 1 | 2, angle: number): Mapping {
  return place(m, (f) => {
    const [c, s] = [Math.cos(angle), Math.sin(angle)]
    const k = f.axes[axis]
    const spin = (v: Vec3): Vec3 => vadd(vadd(vscale(v, c), vscale(vcross(k, v), s)), vscale(k, vdot(k, v) * (1 - c)))
    return { ...f, axes: f.axes.map(spin) as MappingFrame['axes'] }
  })
}
/** Cambia una medida desde el centro. `half`: media, en unidades del dibujo. */
export function sizeMapping(m: Mapping, axis: 0 | 1 | 2, half: number): Mapping {
  return place(m, (f) => {
    const h = [...f.half] as Vec3
    h[axis] = Math.max(half, 1e-6)
    const round = m.kind === 'sphere' || m.kind === 'shrink' ? [0, 1, 2] : (m.kind === 'cylinder' || m.kind === 'polar') && axis < 2 ? [0, 1] : [axis]
    for (const i of round) h[i] = h[axis]
    return { ...f, half: h }
  })
}
/** Qué ejes de un mapeo tienen una medida que cambia algo. A tamaño real, sólo el radio de lo que envuelve. */
export function sizedAxes({ kind, copies }: Mapping): Array<0 | 1 | 2> {
  if (!isPlaced(kind)) return []
  if (kind === 'planar' || kind === 'box') return !copies ? [] : kind === 'planar' ? [0, 1] : [0, 1, 2]
  return kind === 'cylinder' && copies ? [0, 2] : [0]
}
/** Otra forma de mapeo, con lo demás de `m`. La nueva se acomoda sola a lo elegido. */
export function withKind(m: Mapping, kind: MappingKind, t: MappingTarget): Mapping {
  const { rotation, flip } = m
  const copies = kind === 'auto' ? undefined : m.copies
  // El corrimiento cambia de unidad con las copias.
  const same = !copies === !m.copies && (kind === 'face') === (m.kind === 'face')
  return { ...startMapping(kind, t), ...(copies ? { copies } : {}), ...(same && m.offset ? { offset: m.offset } : {}), ...(rotation ? { rotation } : {}), ...(flip ? { flip } : {}) }
}

const isPoint = (p: unknown): p is Vec3 => Array.isArray(p) && p.length === 3 && p.every((v) => Number.isFinite(v))
const pair = (v: unknown, ok: (n: number) => boolean): [number, number] | undefined => (Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === 'number' && ok(n)) ? [v[0], v[1]] : undefined)
export const COPIES: [number, number] = [0.01, 1000]

/** Un mapeo leído de afuera, con sólo lo que sirve; null si no es uno. */
export function readMapping(raw: unknown): Mapping | null {
  const m = raw as Partial<Mapping> | null
  if (!m || !MAPPING_KINDS.includes(m.kind as MappingKind)) return null
  const kind = m.kind as MappingKind
  const box = Array.isArray(m.box) && m.box.length === 4 && m.box.every(isPoint) ? (structuredClone(m.box) as MappingBox) : undefined
  if (isPlaced(kind) && !box) return null
  const copies = pair(m.copies, (n) => n >= COPIES[0] && n <= COPIES[1])
  const offset = pair(m.offset, Number.isFinite)
  return {
    kind,
    ...(isPlaced(kind) ? { box } : {}),
    ...(copies && kind !== 'auto' ? { copies } : {}),
    ...(offset ? { offset } : {}),
    ...(Number.isFinite(m.rotation) && m.rotation ? { rotation: m.rotation } : {}),
    ...(Array.isArray(m.flip) ? { flip: [!!m.flip[0], !!m.flip[1]] as [boolean, boolean] } : {}),
    ...(kind === 'cylinder' && m.caps ? { caps: true } : {}),
  }
}
