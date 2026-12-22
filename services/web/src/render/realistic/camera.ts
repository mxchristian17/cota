import type { RenderCamera, RenderSetup } from '../../core/render/setup'
import { toDrawing, toRender } from './convert'
import type { EngineCamera, RenderBounds, RenderScene } from './types'

export type P3 = [number, number, number]
const RAD = Math.PI / 180
const sub = (a: readonly number[], b: readonly number[]): P3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]

/** Campo visual vertical (grados) de una focal de 35 mm: el lado largo de la imagen mide 36 mm. */
export function verticalFov(focal: number, aspect: number): number {
  const h = aspect >= 1 ? 36 / aspect : 36
  return (2 * Math.atan(h / 2 / focal)) / RAD
}

/** Vista esférica alrededor de un punto, en el espacio del render (Y arriba). Azimut 0 = de frente. */
export interface Orbit {
  target: P3
  az: number
  el: number
  dist: number
}

export function orbitOf(position: readonly number[], target: readonly number[]): Orbit {
  const d = sub(position, target)
  const dist = Math.hypot(...d) || 1e-3
  return { target: [target[0], target[1], target[2]], az: Math.atan2(d[0], d[2]), el: Math.asin(Math.max(-1, Math.min(1, d[1] / dist))), dist }
}

export const orbitPosition = (o: Orbit): P3 => [
  o.target[0] + o.dist * Math.sin(o.az) * Math.cos(o.el),
  o.target[1] + o.dist * Math.sin(o.el),
  o.target[2] + o.dist * Math.cos(o.az) * Math.cos(o.el),
]

/** Distancia a la que entra todo, vista desde `az`/`el`: con las ocho esquinas, no con una esfera. */
export function fitOrbit(b: RenderBounds, az: number, el: number, fov: number, aspect: number, margin = 1.12): Orbit {
  const target: P3 = [0, 1, 2].map((i) => (b.min[i] + b.max[i]) / 2) as P3
  const dir: P3 = [Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)]
  const right: P3 = [Math.cos(az), 0, -Math.sin(az)]
  const up: P3 = [-Math.sin(az) * Math.sin(el), Math.cos(el), -Math.cos(az) * Math.sin(el)]
  const dot = (a: P3, c: P3): number => a[0] * c[0] + a[1] * c[1] + a[2] * c[2]
  const ty = Math.tan((fov * RAD) / 2)
  let dist = 0.01
  for (let i = 0; i < 8; i++) {
    const c = sub([i & 1 ? b.max[0] : b.min[0], i & 2 ? b.max[1] : b.min[1], i & 4 ? b.max[2] : b.min[2]], target)
    dist = Math.max(dist, dot(c, dir) + (margin * Math.max(Math.abs(dot(c, up)) / ty, Math.abs(dot(c, right)) / (ty * aspect))))
  }
  return { target, az, el, dist }
}

/** Cámara de arranque de un dibujo: tres cuartos, un poco desde arriba, con toda la escena en cuadro. */
export function defaultCamera(s: Pick<RenderScene, 'bounds' | 'origin' | 'metersPerUnit'>, aspect: number, focalLength = 60, az = -0.6, el = 0.26): RenderCamera {
  const o = fitOrbit(s.bounds, az, el, verticalFov(focalLength, aspect), aspect)
  return { position: toDrawing(s, orbitPosition(o)), target: toDrawing(s, o.target), focalLength }
}

/** La cámara guardada en el dibujo, como la pide el motor. */
export function engineCamera(c: RenderCamera, setup: RenderSetup, s: Pick<RenderScene, 'origin' | 'metersPerUnit'>, aspect: number): EngineCamera {
  const position = toRender(s, c.position)
  let target = toRender(s, c.target)
  const fov = verticalFov(c.focalLength, aspect)
  const d = sub(target, position)
  const len = Math.hypot(...d) || 1
  let focus = len
  if (c.focus) {
    const f = sub(toRender(s, c.focus), position)
    focus = (f[0] * d[0] + f[1] * d[1] + f[2] * d[2]) / len
  }
  let shiftY = 0
  const flat = Math.hypot(d[0], d[2])
  // Verticales derechas: la cámara mira a nivel y la lente se corre, como una lente descentrable de arquitectura.
  if (setup.straightVerticals && flat > 0.35 * len) {
    shiftY = d[1] / flat / (2 * Math.tan((fov * RAD) / 2))
    target = [target[0], position[1], target[2]]
    focus *= flat / len
  }
  return { position, target, fov, fStop: setup.fStop, focus: Math.max(0.01, focus), shiftY }
}
