import type { Vec3 } from '../../core/math'
import { frameOf, isPlaced, moveMapping, regionMapping, sizedAxes, sizeMapping, turnMapping, type Mapping, type MappingFrame } from '../../core/materials/mapping'
import { add, alongAxis, dot, rayPlane, sub, type Ray } from './handles'

/** El mapeo dibujado sobre el modelo: su forma, sus manejadores y a dónde lo lleva cada uno. Funciones puras. */

export type GizmoMode = 'move' | 'turn' | 'size'
type Axis = 0 | 1 | 2
/** `free`: del centro, sin eje. `side`: en una medida, de qué lado está la perilla. */
export interface Grip {
  mode: GizmoMode
  axis: Axis | 'free'
  side?: 1 | -1
  at: Vec3
}
export const gripId = (g: Grip): string => `${g.mode}${g.axis}${g.side ?? ''}`

/** Desde qué distancia, en grados, el giro se pega a cada 45°. */
const SNAP = 4
const TURN = 2 * Math.PI

const at = (f: MappingFrame, x: number, y: number, z: number): Vec3 => add(add(add(f.at, f.axes[0], x * f.half[0]), f.axes[1], y * f.half[1]), f.axes[2], z * f.half[2])
const ring = (f: MappingFrame, p: (c: number, s: number) => Vec3, n = 48): Vec3[] => Array.from({ length: n + 1 }, (_, i) => at(f, ...p(Math.cos((i * TURN) / n), Math.sin((i * TURN) / n))))

export interface Stroke {
  pts: Vec3[]
  /** Lo que marca por dónde empieza la textura. */
  mark?: boolean
}

/** Las líneas de la forma. */
export function gizmoShape(m: Mapping): Stroke[] {
  if (!m.box || !isPlaced(m.kind)) return []
  const f = frameOf(m.box)
  const frame = (z: number): Vec3[] => ([[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]] as const).map(([x, y]) => at(f, x, y, z))
  // La costura de lo que envuelve está del lado de −X.
  switch (m.kind) {
    case 'planar':
      return [{ pts: frame(0) }, { pts: [at(f, 0, 1, 0), at(f, 0, 1.18, 0)], mark: true }]
    case 'box':
      return [{ pts: frame(-1) }, { pts: frame(1) }, ...([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([x, y]) => ({ pts: [at(f, x, y, -1), at(f, x, y, 1)] }))]
    case 'cylinder':
      return [
        ...[-1, 1].map((z) => ({ pts: ring(f, (c, s) => [c, s, z]) })),
        ...([[1, 0], [0, 1], [0, -1]] as const).map(([x, y]) => ({ pts: [at(f, x, y, -1), at(f, x, y, 1)] })),
        { pts: [at(f, -1, 0, -1), at(f, -1, 0, 1)], mark: true },
      ]
    case 'polar':
      return [{ pts: ring(f, (c, s) => [c, s, 0]) }, { pts: ring(f, (c, s) => [c / 2, s / 2, 0]) }, { pts: [at(f, 0, 0, 0), at(f, -1, 0, 0)], mark: true }]
    default: {
      const half = Array.from({ length: 25 }, (_, i) => (i / 24 - 0.5) * Math.PI)
      return [
        { pts: ring(f, (c, s) => [c, s, 0]) },
        { pts: ring(f, (c, s) => [0, c, s]) },
        { pts: half.map((a) => at(f, Math.cos(a), 0, Math.sin(a))) },
        { pts: half.map((a) => at(f, -Math.cos(a), 0, Math.sin(a))), mark: true },
      ]
    }
  }
}

/** Radio de los anillos de giro. */
const turnRadius = (f: MappingFrame): number => 1.12 * Math.max(...f.half.slice(0, 2))
const across = (axis: Axis): [Axis, Axis] => [((axis + 1) % 3) as Axis, ((axis + 2) % 3) as Axis]

/** El anillo de giro alrededor de un eje. */
export function turnRing(m: Mapping, axis: Axis, n = 64): Vec3[] {
  const f = frameOf(m.box!)
  const [u, v] = across(axis).map((k) => f.axes[k])
  const r = turnRadius(f)
  return Array.from({ length: n + 1 }, (_, i) => add(add(f.at, u, r * Math.cos((i * TURN) / n)), v, r * Math.sin((i * TURN) / n)))
}

/** Los manejadores de un modo. `reach`: largo de las flechas. */
export function gizmoGrips(m: Mapping, mode: GizmoMode, reach: number): Grip[] {
  if (!m.box || !isPlaced(m.kind)) return []
  const f = frameOf(m.box)
  const axes: Axis[] = [0, 1, 2]
  if (mode === 'move') return [...axes.map((axis): Grip => ({ mode, axis, at: add(f.at, f.axes[axis], reach) })), { mode, axis: 'free', at: f.at }]
  if (mode === 'turn') {
    const r = turnRadius(f)
    // Cada perilla a 45° de los ejes: no se tapan entre ellas ni con la forma.
    return axes.map((axis): Grip => {
      const [u, v] = across(axis).map((k) => f.axes[k])
      return { mode, axis, at: add(add(f.at, u, r * Math.SQRT1_2), v, r * Math.SQRT1_2) }
    })
  }
  return sizedAxes(m).flatMap((axis) => ([1, -1] as const).map((side): Grip => ({ mode, axis, side, at: add(f.at, f.axes[axis], side * f.half[axis]) })))
}

/** Lo que falta saber del arrastre: por dónde se agarró. */
export interface GripStart {
  m: Mapping
  grip: Grip
  /** Qué valía al agarrarlo: el punto, el ángulo o la distancia al centro. */
  from: Vec3 | number | null
}

/** Lo que mide el cursor para un manejador; null si desde esta vista no se puede saber. */
function measure({ m, grip }: Pick<GripStart, 'm' | 'grip'>, r: Ray, view: Vec3): Vec3 | number | null {
  const f = frameOf(m.box!)
  if (grip.axis === 'free') {
    // Un plano corre por su propio plano, si se lo ve de frente.
    const flat = (m.kind === 'planar' || m.kind === 'polar') && Math.abs(dot(f.axes[2], view)) > 0.35
    return rayPlane(r, f.at, flat ? f.axes[2] : view)
  }
  const w = f.axes[grip.axis]
  if (grip.mode !== 'turn') return alongAxis(r, f.at, w)
  const [u, v] = across(grip.axis).map((k) => f.axes[k])
  if (Math.abs(dot(w, view)) < 0.2) {
    // De canto no se ve el anillo: se gira corriendo por su tangente.
    const d = sub(grip.at, f.at)
    const tangent: Vec3 = [0, 1, 2].map((k) => (v[k] * dot(d, u) - u[k] * dot(d, v)) / turnRadius(f)) as Vec3
    const t = alongAxis(r, grip.at, tangent)
    return t === null ? null : t / turnRadius(f)
  }
  const p = rayPlane(r, f.at, w)
  return p && Math.atan2(dot(sub(p, f.at), v), dot(sub(p, f.at), u))
}
export const grab = (m: Mapping, grip: Grip, r: Ray, view: Vec3): GripStart => ({ m, grip, from: measure({ m, grip }, r, view) })

export interface Dragged {
  m: Mapping
  /** Lo que se está cambiando, para mostrarlo: grados al girar, unidades del dibujo en lo demás. */
  value: number
}
/** El mapeo con el cursor ahí. `loose`: sin pegarse a cada 45°. */
export function dragGrip(s: GripStart, r: Ray, view: Vec3, loose = false): Dragged | null {
  const now = measure(s, r, view)
  if (now === null || s.from === null) return null
  const { m, grip } = s
  const f = frameOf(m.box!)
  if (typeof now !== 'number') {
    const by = sub(now, s.from as Vec3)
    return { m: moveMapping(m, by), value: Math.hypot(...by) }
  }
  const axis = grip.axis as Axis
  const by = now - (s.from as number)
  if (grip.mode === 'move') return { m: moveMapping(m, [0, 1, 2].map((k) => f.axes[axis][k] * by) as Vec3), value: by }
  if (grip.mode === 'size') {
    // La perilla queda bajo el cursor; pasar para el otro lado no la da vuelta.
    const half = Math.max(1e-3 * Math.max(...f.half), f.half[axis] + (grip.side ?? 1) * by)
    return { m: sizeMapping(m, axis, half), value: 2 * half }
  }
  let deg = (by * 180) / Math.PI
  deg -= 360 * Math.round(deg / 360)
  const step = 45 * Math.round(deg / 45)
  if (!loose && Math.abs(deg - step) < SNAP) deg = step
  return { m: turnMapping(m, axis, (deg * Math.PI) / 180), value: deg }
}

/** El mapeo que ocupa de una esquina a la otra sobre su propio plano; null si desde esta vista está de canto o no hay nada que ocupar. */
export function dragRegion(m: Mapping, from: Ray, to: Ray, view: Vec3): Mapping | null {
  const { at, axes: [u, v, w] } = frameOf(m.box!)
  if (Math.abs(dot(w, view)) < 0.05) return null
  const [p, q] = [rayPlane(from, at, w), rayPlane(to, at, w)]
  if (!p || !q) return null
  const d = sub(q, p)
  const [a, b] = [dot(d, u), dot(d, v)]
  if (!(Math.abs(a) > 0) || !(Math.abs(b) > 0)) return null
  const low = add(add(p, u, Math.min(a, 0)), v, Math.min(b, 0))
  const right = add(low, u, Math.abs(a))
  return regionMapping(m, [low, right, add(right, v, Math.abs(b))])
}
