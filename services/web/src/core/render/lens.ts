import type { AnimFrame } from '../animation/timeline'
import type { Vec3 } from '../math'
import type { ViewState } from '../view'
import type { RenderSetup, SceneCamera } from './setup'

/** Pasar de cámaras de la escena a vistas del visor y al revés. En unidades del dibujo, con Z hacia arriba. */
const RAD = Math.PI / 180

/** Campo visual vertical (grados) de una focal de 35 mm: el lado largo de la imagen mide 36 mm. */
export function verticalFov(focal: number, aspect: number): number {
  const h = aspect >= 1 ? 36 / aspect : 36
  return (2 * Math.atan(h / 2 / focal)) / RAD
}

/** Focal con la que una cámara ve el mismo alto que una vista de campo visual `fov` (grados, vertical). */
export function focalFor(fov: number, aspect: number): number {
  const h = aspect >= 1 ? 36 / aspect : 36
  return Math.min(400, Math.max(8, h / 2 / Math.tan((fov * RAD) / 2)))
}

/** Vista del visor que mira como una cámara de la escena. */
export function viewOfCamera(c: Pick<SceneCamera, 'position' | 'target'>): ViewState & { mode: 'persp' } {
  const d = [0, 1, 2].map((i) => c.position[i] - c.target[i])
  const radius = Math.hypot(...d) || 1e-3
  return { target: c.target, az: Math.atan2(d[1], d[0]), el: Math.asin(Math.max(-1, Math.min(1, d[2] / radius))), radius, mode: 'persp' }
}
/** Y al revés: desde dónde mira el visor. */
export function eyeOfView(v: Pick<ViewState, 'target' | 'az' | 'el' | 'radius'>): Vec3 {
  const flat = Math.cos(v.el) * v.radius
  return [v.target[0] + flat * Math.cos(v.az), v.target[1] + flat * Math.sin(v.az), v.target[2] + Math.sin(v.el) * v.radius]
}

/** Cámara que ve lo mismo que una vista. En paralela, con una lente de 50 mm a la distancia que da el mismo alto. */
export function cameraFromView(v: { target: Vec3; back: Vec3; distance: number; height: number; fov: number | null }, aspect: number): Pick<SceneCamera, 'position' | 'target' | 'focalLength'> {
  const at = (d: number): Vec3 => [v.target[0] + v.back[0] * d, v.target[1] + v.back[1] * d, v.target[2] + v.back[2] * d]
  if (v.fov !== null) return { target: v.target, position: at(v.distance), focalLength: Math.round(focalFor(v.fov, aspect) * 10) / 10 }
  const focalLength = 50
  return { target: v.target, position: at(v.height / 2 / Math.tan((verticalFov(focalLength, aspect) * RAD) / 2)), focalLength }
}
/** Lo mismo desde una vista guardada. */
export function cameraOfView(v: ViewState, aspect: number): Pick<SceneCamera, 'position' | 'target' | 'focalLength'> {
  const back = eyeOfView({ ...v, target: [0, 0, 0], radius: 1 })
  return cameraFromView({ target: v.target, back, distance: v.radius, height: v.radius, fov: v.mode === 'persp' ? 50 : null }, aspect)
}

/**
 * Dónde se para una cámara para que una caja entre justo en el cuadro, mirándola desde un rumbo (0 = +Y, 90 = +X) y una
 * altura en grados: apunta al centro y deja un poco de aire.
 */
export function fitCamera(box: { min: Vec3; max: Vec3 }, azimuth: number, elevation: number, focal: number, aspect: number): Pick<SceneCamera, 'position' | 'target'> {
  const [az, el] = [azimuth * RAD, Math.min(89, Math.max(-89, elevation)) * RAD]
  const target = [0, 1, 2].map((i) => (box.min[i] + box.max[i]) / 2) as Vec3
  const back: Vec3 = [Math.sin(az) * Math.cos(el), Math.cos(az) * Math.cos(el), Math.sin(el)]
  const right: Vec3 = [-Math.cos(az), Math.sin(az), 0]
  const up: Vec3 = [-Math.sin(az) * Math.sin(el), -Math.cos(az) * Math.sin(el), Math.cos(el)]
  const v = Math.tan((verticalFov(focal, aspect) * RAD) / 2)
  let far = 0
  for (let i = 0; i < 8; i++) {
    const p = [0, 1, 2].map((k) => (i & (1 << k) ? box.max[k] : box.min[k]) - target[k])
    const on = (d: Vec3): number => p[0] * d[0] + p[1] * d[1] + p[2] * d[2]
    far = Math.max(far, on(back) + (1.08 * Math.max(Math.abs(on(right)) / aspect, Math.abs(on(up)))) / v)
  }
  const at = far || 1
  return { target, position: [target[0] + back[0] * at, target[1] + back[1] * at, target[2] + back[2] * at] }
}

/** Cómo mira y expone la cámara en un cuadro. */
export type Shot = Omit<SceneCamera, 'id' | 'name'>

/** La cámara de un cuadro: el recorrido, las vistas o la de partida, con la órbita alrededor de lo que mira. */
export function shotOf(f: Pick<AnimFrame, 'shot' | 'view' | 'orbit'>, start: Shot, aspect: number): Shot {
  let s = f.shot ?? start
  if (!f.shot && f.view) {
    const { focus, ...rest } = start
    void focus
    s = { ...rest, ...cameraOfView(f.view, aspect) }
  }
  if (!f.orbit) return s
  const [c, n] = [Math.cos(f.orbit), Math.sin(f.orbit)]
  const turn = (p: Vec3): Vec3 => {
    const [x, y] = [p[0] - s.target[0], p[1] - s.target[1]]
    return [s.target[0] + x * c - y * n, s.target[1] + x * n + y * c, p[2]]
  }
  return { ...s, position: turn(s.position), ...(s.focus ? { focus: turn(s.focus) } : {}) }
}

/** La cámara con que se renderiza el dibujo; null si todavía no hay ninguna. */
export const startShot = ({ camera, fStop, exposure, straightVerticals }: RenderSetup): Shot | null => (camera ? { ...camera, fStop, exposure, straightVerticals } : null)

/** La escena como está en un cuadro: con su cámara y su sol. */
export function setupAt(s: RenderSetup, f: AnimFrame): RenderSetup {
  const sun = f.sun ? { sunAzimuth: f.sun.azimuth, sunElevation: f.sun.elevation } : {}
  const start = f.shot ?? startShot(s)
  if (!start) return { ...s, ...sun }
  const { position, target, focalLength, focus, fStop, exposure, straightVerticals } = shotOf(f, start, s.width / s.height)
  return { ...s, camera: { position, target, focalLength, ...(focus ? { focus } : {}) }, fStop, exposure, straightVerticals, ...sun }
}
