import type { Vec3 } from '../../core/math'
import type { RenderLight, RenderSetup, SceneCamera } from '../../core/render/setup'
import { cameraFromView, focalFor, verticalFov } from '../../core/render/lens'
export { cameraFromView, focalFor }

/** Cuentas de las cámaras y luces que se manejan en el viewport. Todo en unidades del dibujo, con Z hacia arriba. */
const RAD = Math.PI / 180
export const add = (a: Vec3, b: Vec3, k = 1): Vec3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
export const len = (a: Vec3): number => Math.hypot(a[0], a[1], a[2])
export const unit = (a: Vec3): Vec3 => {
  const l = len(a) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}

export interface Ray {
  origin: Vec3
  dir: Vec3
}

/** Hacia dónde mira algo, con su derecha y su arriba: igual que orienta el motor a una cámara o a un panel. */
export function frameOf(position: Vec3, target: Vec3): { forward: Vec3; right: Vec3; up: Vec3 } {
  const forward = unit(sub(target, position))
  const side = cross(forward, [0, 0, 1])
  const right: Vec3 = len(side) < 1e-6 ? [1, 0, 0] : unit(side)
  return { forward, right, up: cross(right, forward) }
}

/** Dónde corta un rayo a un plano; null si es casi paralelo o queda detrás. */
export function rayPlane(r: Ray, at: Vec3, normal: Vec3): Vec3 | null {
  const d = dot(r.dir, normal)
  if (Math.abs(d) < 1e-3) return null
  const t = dot(sub(at, r.origin), normal) / d
  return t > 0 ? add(r.origin, r.dir, t) : null
}

/** El punto de un eje más cercano a un rayo, como distancia desde `at` a lo largo de `axis` (unitario). */
export function alongAxis(r: Ray, at: Vec3, axis: Vec3): number | null {
  const w = sub(at, r.origin)
  const b = dot(axis, r.dir)
  const den = 1 - b * b
  if (den < 1e-4) return null
  return (b * dot(r.dir, w) - dot(axis, w)) / den
}

/** ¿La vista mira lo bastante desde arriba (o abajo) como para mover las cosas sobre un plano horizontal? */
export const looksDown = (view: Vec3): boolean => Math.abs(unit(view)[2]) > 0.2

/** Mover un punto siguiendo al cursor: a su misma altura o, en una vista de frente, en el plano de la vista. */
export function dragPoint(r: Ray, at: Vec3, view: Vec3): Vec3 | null {
  return rayPlane(r, at, looksDown(view) ? [0, 0, 1] : view)
}

/** Esquinas de la imagen de una cámara a la distancia `dist` (abajo-izquierda y en sentido antihorario). */
export function frustum(c: Pick<SceneCamera, 'position' | 'target' | 'focalLength'>, aspect: number, dist: number): Vec3[] {
  const { forward, right, up } = frameOf(c.position, c.target)
  const h = dist * Math.tan((verticalFov(c.focalLength, aspect) * RAD) / 2)
  const m = add(c.position, forward, dist)
  return ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([x, y]) => add(add(m, right, x * h * aspect), up, y * h))
}

/** Distancia al plano en foco, sobre el eje de la cámara. */
export function focusDistance(c: Pick<SceneCamera, 'position' | 'target' | 'focus'>): number {
  const { forward } = frameOf(c.position, c.target)
  return c.focus ? Math.max(1e-6, dot(sub(c.focus, c.position), forward)) : len(sub(c.target, c.position))
}

/** Esquinas de un panel de luz. `mm`: milímetros por unidad. */
export function panel(l: Pick<RenderLight, 'position' | 'target' | 'size'>, mm: number): Vec3[] {
  const { right, up } = frameOf(l.position, l.target)
  const [w, h] = [l.size[0] / 2 / mm, l.size[1] / 2 / mm]
  return ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([x, y]) => add(add(l.position, right, x * w), up, y * h))
}

/** Tamaño de un panel al llevar su esquina a `p`. */
export function panelSize(l: Pick<RenderLight, 'position' | 'target'>, p: Vec3, mm: number): [number, number] {
  const { right, up } = frameOf(l.position, l.target)
  const d = sub(p, l.position)
  const side = (v: number): number => Math.min(100_000, Math.max(10, Math.round(Math.abs(v) * 2 * mm)))
  return [side(dot(d, right)), side(dot(d, up))]
}

/** Borde del cono de un foco a la distancia de lo que apunta. */
export function cone(l: Pick<RenderLight, 'position' | 'target' | 'angle'>, n = 32): Vec3[] {
  const { right, up } = frameOf(l.position, l.target)
  const r = len(sub(l.target, l.position)) * Math.tan((Math.min(l.angle, 160) * RAD) / 2)
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * 2 * Math.PI
    return add(add(l.target, right, Math.cos(a) * r), up, Math.sin(a) * r)
  })
}

/** Abertura de un foco para que su borde pase por `p` (en el plano de lo que apunta). */
export function coneAngle(l: Pick<RenderLight, 'position' | 'target'>, p: Vec3): number {
  const r = len(sub(p, l.target))
  return Math.round(Math.min(160, Math.max(2, (2 * Math.atan(r / (len(sub(l.target, l.position)) || 1))) / RAD)))
}

/** Hacia dónde está el sol. Rumbo 0 = +Y, 90 = +X. */
export function sunDirection(azimuth: number, elevation: number): Vec3 {
  const [a, e] = [azimuth * RAD, elevation * RAD]
  return [Math.sin(a) * Math.cos(e), Math.cos(a) * Math.cos(e), Math.sin(e)]
}

/** Rumbo y altura del sol para que quede bajo el cursor, sobre una esfera de radio `r` alrededor de `c`. */
export function sunUnder(ray: Ray, c: Vec3, r: number): { sunAzimuth: number; sunElevation: number } {
  const w = sub(ray.origin, c)
  const b = dot(w, ray.dir)
  const disc = b * b - (dot(w, w) - r * r)
  // Fuera de la esfera, el punto de su contorno más cercano al rayo.
  const p = disc >= 0 ? add(w, ray.dir, -b - Math.sqrt(disc)) : add(w, ray.dir, -b)
  // El lado de atrás también vale: si adelante queda bajo el horizonte, se toma el otro cruce.
  const q = p[2] < 0 && disc >= 0 ? add(w, ray.dir, -b + Math.sqrt(disc)) : p
  const d = unit(q)
  const az = Math.atan2(d[0], d[1]) / RAD
  return { sunAzimuth: Math.round((az + 360) % 360), sunElevation: Math.round(Math.min(90, Math.max(2, Math.asin(Math.max(-1, Math.min(1, d[2]))) / RAD))) }
}

/** Lente del viewport al mirar a través de una cámara: su campo visual con aire alrededor, en un panel de otra proporción. */
export function lensFor(c: Pick<SceneCamera, 'position' | 'target' | 'focalLength' | 'straightVerticals'>, image: number, pane: number, air = 1.08): { fov: number; level: boolean } {
  const t = Math.tan((verticalFov(c.focalLength, image) * RAD) / 2)
  const d = sub(c.target, c.position)
  return { fov: (2 * Math.atan(t * air * Math.max(1, image / pane))) / RAD, level: c.straightVerticals && Math.hypot(d[0], d[1]) > 0.35 * len(d) }
}

/** Rectángulo de la imagen dentro de un panel, en píxeles, con la lente de `lensFor`. */
export function gate(image: number, w: number, h: number, air = 1.08): { x: number; y: number; w: number; h: number } {
  const gh = h / (air * Math.max(1, image / (w / h)))
  const gw = gh * image
  return { x: (w - gw) / 2, y: (h - gh) / 2, w: gw, h: gh }
}

export interface SceneBox {
  min: Vec3
  max: Vec3
}

/** Altura de una cámara o una lámpara recién puesta sobre un piso a `floor`: a la vista de una persona, o según el tamaño de lo dibujado. */
export function riseOf(kind: 'camera' | RenderLight['kind'], box: SceneBox, floor: number, mm: number): number {
  const h = Math.max(1e-6, box.max[2] - box.min[2])
  if (kind === 'camera') return h * mm > 2200 ? floor + 1600 / mm : floor + 0.6 * h
  const span = Math.max(h, 0.4 * Math.hypot(box.max[0] - box.min[0], box.max[1] - box.min[1]))
  // Bajo techo, una lámpara queda bajo el techo; un mueble se ilumina desde arriba.
  return h * mm > 2200 ? floor + 2200 / mm : Math.max(floor, box.max[2]) + 0.35 * span
}

/** Todo lo que un arrastre puede mover. */
export type HandleRole = 'body' | 'target' | 'height' | 'targetHeight' | 'focus' | 'size' | 'angle' | 'sun' | 'map'

type Movable = Pick<RenderSetup, 'cameras' | 'lights'>

/** Aplica el arrastre de un manejador de una cámara. Mover el cuerpo no cambia a dónde apunta. */
export function dragCamera(c: SceneCamera, role: HandleRole, to: Vec3): Partial<SceneCamera> {
  if (role === 'body' || role === 'height') return { position: to }
  if (role === 'target' || role === 'targetHeight') return { target: to, ...(c.focus ? { focus: undefined } : {}) }
  return role === 'focus' ? { focus: to } : {}
}

export function dragLight(l: RenderLight, role: HandleRole, to: Vec3, mm: number): Partial<RenderLight> {
  if (role === 'body' || role === 'height') return { position: to }
  if (role === 'target' || role === 'targetHeight') return { target: to }
  if (role === 'size') return { size: panelSize(l, to, mm) }
  return role === 'angle' ? { angle: coneAngle(l, to) } : {}
}

export const found = <T extends { id: string }>(list: readonly T[], id: string | undefined): T | undefined => list.find((x) => x.id === id)
export type { Movable }
