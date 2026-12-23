import type { RenderSetup } from '../../core/render/setup'
import type { EngineCamera, RenderBounds, Shape } from './types'

/**
 * El telón: piso, curva y pared en una sola superficie lisa, detrás de la escena vista desde la cámara. Termina apenas
 * fuera de cuadro, como el papel de un estudio real: si siguiera, todo lo pulido reflejaría una planicie blanca en vez
 * del estudio, y la pared taparía el contraluz.
 */
export interface Backdrop {
  /** Rumbo de la cámara, de a 15°. */
  heading: number
  /** Hasta dónde llega hacia la cámara, medio ancho adelante y atrás, y alto de la pared; en metros. */
  front: number
  near: number
  far: number
  top: number
}

const RAD = Math.PI / 180
/** Lo que sobra alrededor del cuadro, y escalones en que se redondea: mover un poco la cámara no rearma nada. */
const MARGIN = 1.1
const STEP = 1.2
/** Con la cámara muy lejos o a ras del piso, hasta acá. */
const MOST = 9
/** Dónde empieza la curva y su radio, en tamaños de la escena: con uno chico se nota el quiebre. */
const BACK = 1.5
const CURVE = 1.3

const sizeOf = (b: RenderBounds): number => Math.max(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2], 0.05)

export function backdropHeading(camera: EngineCamera): number {
  const a = Math.atan2(camera.position[0] - camera.target[0], camera.position[2] - camera.target[2])
  return (Math.round(a / RAD / 15) * 15 + 360) % 360
}

/** Hacia atrás = en contra de la cámara; de costado, perpendicular. */
const axes = (heading: number): { b: [number, number]; s: [number, number] } => {
  const h = heading * RAD
  return { b: [-Math.sin(h), -Math.cos(h)], s: [Math.cos(h), -Math.sin(h)] }
}

/** Lo que tiene que medir el telón para tapar todo el cuadro. */
function needed(b: RenderBounds, camera: EngineCamera, aspect: number, heading: number, margin: number): Backdrop {
  const size = sizeOf(b)
  const ax = axes(heading)
  const [hx, hz] = [(b.max[0] - b.min[0]) / 2, (b.max[2] - b.min[2]) / 2]
  const [cx, cz] = [b.min[0] + hx, b.min[2] + hz]
  const wall = size * (BACK + CURVE)
  const out: Backdrop = {
    heading,
    front: Math.abs(ax.b[0]) * hx + Math.abs(ax.b[1]) * hz + size * 0.15,
    near: Math.abs(ax.s[0]) * hx + Math.abs(ax.s[1]) * hz + size * 0.25,
    far: 0,
    top: size * CURVE,
  }
  const [p, t] = [camera.position, camera.target]
  const f = [t[0] - p[0], t[1] - p[1], t[2] - p[2]]
  const len = Math.hypot(...f) || 1
  for (let i = 0; i < 3; i++) f[i] /= len
  const flat = Math.hypot(f[0], f[2])
  const right = flat > 1e-6 ? [-f[2] / flat, 0, f[0] / flat] : [1, 0, 0]
  const up = [right[1] * f[2] - right[2] * f[1], right[2] * f[0] - right[0] * f[2], right[0] * f[1] - right[1] * f[0]]
  const tan = Math.tan((camera.fov * RAD) / 2)
  const dot = (q: [number, number], x: number, z: number): number => q[0] * x + q[1] * z
  const [pd, ps, py] = [dot(ax.b, p[0] - cx, p[2] - cz), dot(ax.s, p[0] - cx, p[2] - cz), p[1] - b.min[1]]
  const seen: Array<[number, number]> = []
  const N = 8
  for (let k = 0; k < N * 4; k++) {
    // Un punto del borde del cuadro.
    const e = (k % N) / N * 2 - 1
    const [u, v] = [[e, -1], [1, e], [-e, 1], [-1, -e]][Math.floor(k / N)]
    const x = u * tan * aspect
    const y = (v + 2 * camera.shiftY) * tan
    const r = [0, 1, 2].map((i) => f[i] + right[i] * x + up[i] * y)
    const [rd, rs] = [dot(ax.b, r[0], r[2]), dot(ax.s, r[0], r[2])]
    const down = r[1] < 0 ? py / -r[1] : Infinity
    const back = rd > 0 ? (wall - pd) / rd : Infinity
    const at = Math.min(down, back)
    if (!Number.isFinite(at) || at < 0) return { heading, front: size * MOST, near: size * MOST, far: size * MOST, top: size * 7 }
    const d = pd + rd * at
    seen.push([d, Math.abs(ps + rs * at) * margin])
    if (at === down) out.front = Math.max(out.front, -d * margin)
    else out.top = Math.max(out.top, (py + r[1] * at) * margin)
  }
  const along = (d: number): number => (d + out.front) / (wall + out.front)
  for (const [d, w] of seen) if (along(d) < 0.3) out.near = Math.max(out.near, w)
  out.far = out.near
  for (const [d, w] of seen) {
    const k = along(d)
    if (k >= 0.3) out.far = Math.max(out.far, (w - out.near * (1 - k)) / k)
  }
  return { ...out, front: Math.min(out.front, size * MOST), near: Math.min(out.near, size * MOST), far: Math.min(out.far, size * MOST), top: Math.min(out.top, size * 7) }
}

/** El telón justo para esta cámara, redondeado para arriba. */
export function backdropFor(b: RenderBounds, camera: EngineCamera, aspect: number): Backdrop {
  const size = sizeOf(b)
  const n = needed(b, camera, aspect, backdropHeading(camera), MARGIN)
  const up = (v: number): number => size * STEP ** Math.ceil(Math.log(v / size) / Math.log(STEP) - 1e-6)
  return { heading: n.heading, front: up(n.front), near: up(n.near), far: up(n.far), top: up(n.top) }
}

/** ¿El telón puesto tapa el cuadro de esta cámara? */
export function backdropCovers(have: Backdrop, b: RenderBounds, camera: EngineCamera, aspect: number): boolean {
  const turn = Math.abs(((backdropHeading(camera) - have.heading + 540) % 360) - 180)
  if (turn > 40) return false
  const need = needed(b, camera, aspect, have.heading, 1)
  return need.front <= have.front && need.near <= have.near && need.far <= have.far && need.top <= have.top
}

export const sameBackdrop = (a: Backdrop | null, b: Backdrop | null): boolean => JSON.stringify(a) === JSON.stringify(b)

/** `floor`: un piso parejo casi infinito, para exteriores. */
export function backdropGeometry(setup: Pick<RenderSetup, 'backdrop' | 'width' | 'height'>, b: RenderBounds, camera: EngineCamera): Shape {
  const size = sizeOf(b)
  const cx = (b.min[0] + b.max[0]) / 2
  const cz = (b.min[2] + b.max[2]) / 2
  // Apenas debajo de lo apoyado: dos caras en el mismo plano se mezclan.
  const y0 = b.min[1] - size * 2e-4
  const drop = setup.backdrop === 'floor' ? null : backdropFor(b, camera, setup.width / setup.height)
  // Perfil: distancia hacia atrás, altura, normal y medio ancho.
  const prof: Array<[number, number, number, number, number]> = []
  if (!drop) for (const d of [-60, 60]) prof.push([size * d, 0, 0, 1, size * 60])
  else {
    const [back, r] = [size * BACK, size * CURVE]
    const wide = (d: number): number => drop.near + ((drop.far - drop.near) * (d + drop.front)) / (back + r + drop.front)
    prof.push([-drop.front, 0, 0, 1, drop.near])
    const N = 48
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * (Math.PI / 2)
      const d = back + r * Math.sin(a)
      prof.push([d, r * (1 - Math.cos(a)), -Math.sin(a), Math.cos(a), wide(d)])
    }
    if (drop.top > r * 1.001) prof.push([back + r, drop.top, -1, 0, drop.far])
  }
  const { b: [bx, bz], s: [sx, sz] } = axes(drop?.heading ?? 0)
  const tris = (prof.length - 1) * 2
  const position = new Float32Array(tris * 9)
  const normal = new Float32Array(tris * 9)
  const uv = new Float32Array(tris * 6)
  const tangent = new Float32Array(tris * 12)
  let v = 0
  const put = (i: number, side: number): void => {
    const [d, y, nd, ny, half] = prof[i]
    position.set([cx + bx * d + sx * side * half, y0 + y, cz + bz * d + sz * side * half], v * 3)
    normal.set([bx * nd, ny, bz * nd], v * 3)
    uv.set([side * half, d + y], v * 2)
    tangent.set([sx, 0, sz, 1], v * 4)
    v++
  }
  for (let i = 0; i + 1 < prof.length; i++) for (const [k, s] of [[i, -1], [i, 1], [i + 1, 1], [i, -1], [i + 1, 1], [i + 1, -1]] as const) put(k, s)
  return { position, normal, uv, tangent, index: Uint32Array.from({ length: tris * 3 }, (_, i) => i) }
}
