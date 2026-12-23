import type { Vec3 } from '../math'
import type { RenderLight, RenderSetup, SceneCamera } from './setup'

/** Cambios de la escena del render (cámaras y luces) como parches de `RenderSetup`: los usan la vista y los agentes. */
type Listed = { id: string; name: string }

/** Primer id y nombre libres: `CAM3`, `Camera 3`. */
function fresh(list: readonly Listed[], prefix: string, name: string): Listed {
  let n = list.length + 1
  while (list.some((x) => x.id === `${prefix}${n}` || x.name === `${name} ${n}`)) n++
  return { id: `${prefix}${n}`, name: `${name} ${n}` }
}

export const LIGHT_NAME: Record<RenderLight['kind'], string> = { area: 'Panel', spot: 'Spot', point: 'Bulb' }

export type NewCamera = Pick<SceneCamera, 'position' | 'target'> & Partial<SceneCamera>
export type NewLight = Pick<RenderLight, 'kind' | 'position' | 'target'> & Partial<RenderLight>

/** Una cámara lista para agregar, con id y nombre libres. */
export function newCamera(s: Pick<RenderSetup, 'cameras' | 'exposure'>, c: NewCamera): SceneCamera {
  const base = fresh(s.cameras, 'CAM', 'Camera')
  return { focalLength: 50, fStop: 0, exposure: s.exposure, straightVerticals: false, ...c, id: base.id, name: c.name?.trim() || base.name }
}
/** Agrega una cámara y la deja activa. */
export function addCamera(s: RenderSetup, c: NewCamera): Partial<RenderSetup> & { cameras: SceneCamera[]; activeCamera: string } {
  const cam = newCamera(s, c)
  return { cameras: [...s.cameras, cam], activeCamera: cam.id }
}

export function editCamera(s: RenderSetup, id: string, patch: Partial<SceneCamera>): Partial<RenderSetup> {
  return { cameras: s.cameras.map((c) => (c.id === id ? { ...c, ...patch, id } : c)) }
}

export function removeCamera(s: RenderSetup, id: string): Partial<RenderSetup> {
  const cameras = s.cameras.filter((c) => c.id !== id)
  return { cameras, activeCamera: s.activeCamera === id ? (cameras[0]?.id ?? null) : s.activeCamera }
}

/** Intensidad de una lámpara nueva: ilumina parecido esté cerca o lejos de lo que apunta. */
export function lampPower(kind: RenderLight['kind'], reachMm: number): number {
  return kind === 'area' ? 12 : Math.max(1, Math.round((reachMm / 1000) ** 2 * 3))
}

/** `mm`: milímetros por unidad del dibujo. */
export function addLight(s: RenderSetup, l: NewLight, mm: number): { lights: RenderLight[]; id: string } {
  const base = fresh(s.lights, 'RL', LIGHT_NAME[l.kind])
  const reach = Math.max(1, distance(l.position, l.target) * mm)
  const side = Math.round(Math.min(3000, Math.max(50, reach / 3)))
  const light: RenderLight = { size: l.kind === 'area' ? [side, side] : [40, 40], color: '#fff1e0', intensity: lampPower(l.kind, reach), on: true, angle: 60, softness: 0.4, ...l, id: base.id, name: l.name?.trim() || base.name }
  return { lights: [...s.lights, light], id: light.id }
}

export function editLight(s: RenderSetup, id: string, patch: Partial<RenderLight>): Partial<RenderSetup> {
  return { lights: s.lights.map((l) => (l.id === id ? { ...l, ...patch, id } : l)) }
}

export const distance = (a: Vec3, b: Vec3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

/** Copia corrida de costado, para no quedar encima de la original. */
export function duplicateLight(s: RenderSetup, id: string): { lights: RenderLight[]; id: string } | null {
  const l = s.lights.find((x) => x.id === id)
  if (!l) return null
  const step = distance(l.position, l.target) * 0.25
  const move = (p: Vec3): Vec3 => [p[0] + step, p[1], p[2]]
  const next = addLight(s, { ...l, name: undefined, position: move(l.position), target: move(l.target) }, 1)
  return next
}
