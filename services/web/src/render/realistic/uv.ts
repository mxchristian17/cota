import type { MapProjection } from '../../core/materials/types'

/**
 * Coordenadas de textura de una pieza que no las trae (los sólidos de Cota). Van en metros, así una textura de 600 mm
 * mide 600 mm en cualquier pieza. La veta (U) corre a lo largo de la pieza, como en una tabla.
 */
export interface UvResult {
  uv: Float32Array
  tangent: Float32Array
}

type Axis = 0 | 1 | 2

/** Ejes de la pieza ordenados por su largo, de mayor a menor. */
function axesByLength(pos: Float32Array): { order: Axis[]; min: number[]; max: number[] } {
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < pos.length; i++) {
    const k = i % 3
    if (pos[i] < min[k]) min[k] = pos[i]
    if (pos[i] > max[k]) max[k] = pos[i]
  }
  const order = ([0, 1, 2] as Axis[]).sort((a, b) => max[b] - min[b] - (max[a] - min[a]) || a - b)
  return { order, min, max }
}

/**
 * ¿La pieza es de revolución alrededor de un eje? Lo es si, en casi toda su área lateral, la normal apunta hacia el eje
 * (o desde él) y la pieza es redonda vista por la punta.
 */
export function revolutionAxis(pos: Float32Array, nor: Float32Array): Axis | null {
  const { min, max } = axesByLength(pos)
  const size = [0, 1, 2].map((k) => max[k] - min[k])
  for (const axis of [1, 2, 0] as Axis[]) {
    const p = ((axis + 1) % 3) as Axis
    const q = ((axis + 2) % 3) as Axis
    if (Math.abs(size[p] - size[q]) > 0.02 * Math.max(size[p], size[q])) continue
    const cp = (min[p] + max[p]) / 2
    const cq = (min[q] + max[q]) / 2
    let side = 0
    let radial = 0
    for (let t = 0; t < pos.length; t += 9) {
      const area = triArea(pos, t)
      const np = nor[t + p] + nor[t + 3 + p] + nor[t + 6 + p]
      const nq = nor[t + q] + nor[t + 3 + q] + nor[t + 6 + q]
      const flat = Math.hypot(np, nq) / 3
      if (flat < 0.2) continue
      const dp = (pos[t + p] + pos[t + 3 + p] + pos[t + 6 + p]) / 3 - cp
      const dq = (pos[t + q] + pos[t + 3 + q] + pos[t + 6 + q]) / 3 - cq
      side += area
      const l = Math.hypot(dp, dq) * Math.hypot(np, nq)
      if (l > 0 && Math.abs((dp * np + dq * nq) / l) > 0.985) radial += area
    }
    if (side > 0 && radial > 0.95 * side) return axis
  }
  return null
}

function triArea(p: Float32Array, o: number): number {
  const ux = p[o + 3] - p[o], uy = p[o + 4] - p[o + 1], uz = p[o + 5] - p[o + 2]
  const vx = p[o + 6] - p[o], vy = p[o + 7] - p[o + 1], vz = p[o + 8] - p[o + 2]
  return Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2
}

export function pieceUv(pos: Float32Array, nor: Float32Array, projection: MapProjection): UvResult {
  let kind = projection
  let axis: Axis = 1
  if (kind === 'auto' || kind === 'cylinder') {
    const found = revolutionAxis(pos, nor)
    if (kind === 'auto') kind = found === null ? 'box' : 'cylinder'
    axis = found ?? axesByLength(pos).order[0]
  }
  const uv = new Float32Array((pos.length / 3) * 2)
  if (kind === 'cylinder' || kind === 'sphere') roundUv(pos, nor, uv, axis, kind === 'sphere')
  else boxUv(pos, uv, kind === 'planar')
  return { uv, tangent: tangents(pos, nor, uv) }
}

/** Ejes de una proyección de caja: del más largo al más corto, y dónde empieza cada uno. */
export const boxAxes = (pos: Float32Array): { order: number[]; min: number[] } => axesByLength(pos)

/** Un triángulo sobre el plano de su cara dominante (o el eje `n`), con U a lo largo del eje más largo. */
export function boxTriangle(pos: Float32Array, t: number, uv: Float32Array, w: number, { order, min }: { order: number[]; min: number[] }, n: number = dominant(pos, t)): void {
  const [a, b] = order.filter((k) => k !== n)
  for (let k = 0; k < 3; k++) {
    uv[w + 2 * k] = pos[t + 3 * k + a] - min[a]
    uv[w + 2 * k + 1] = pos[t + 3 * k + b] - min[b]
  }
}

function boxUv(pos: Float32Array, uv: Float32Array, planar: boolean): void {
  const box = axesByLength(pos)
  for (let t = 0, w = 0; t < pos.length; t += 9, w += 6) boxTriangle(pos, t, uv, w, box, planar ? box.order[2] : undefined)
}

function dominant(p: Float32Array, o: number): Axis {
  const ux = p[o + 3] - p[o], uy = p[o + 4] - p[o + 1], uz = p[o + 5] - p[o + 2]
  const vx = p[o + 6] - p[o], vy = p[o + 7] - p[o + 1], vz = p[o + 8] - p[o + 2]
  const n = [Math.abs(uy * vz - uz * vy), Math.abs(uz * vx - ux * vz), Math.abs(ux * vy - uy * vx)]
  return n[0] > n[1] && n[0] > n[2] ? 0 : n[1] >= n[2] ? 1 : 2
}

/** Cilindro o esfera alrededor de `axis`: U a lo largo del eje (la veta de una pata torneada) y V por el contorno. */
function roundUv(pos: Float32Array, nor: Float32Array, uv: Float32Array, axis: Axis, sphere: boolean): void {
  const { min, max } = axesByLength(pos)
  const p = ((axis + 1) % 3) as Axis
  const q = ((axis + 2) % 3) as Axis
  const c = [0, 1, 2].map((k) => (min[k] + max[k]) / 2)
  const radius = Math.max(max[p] - min[p], max[q] - min[q]) / 2 || 1
  const ang = [0, 0, 0]
  for (let t = 0, w = 0; t < pos.length; t += 9, w += 6) {
    const cap = !sphere && Math.abs(nor[t + axis] + nor[t + 3 + axis] + nor[t + 6 + axis]) / 3 > 0.9
    for (let k = 0; k < 3; k++) {
      const o = t + 3 * k
      const dp = pos[o + p] - c[p]
      const dq = pos[o + q] - c[q]
      if (cap) {
        uv[w + 2 * k] = dp
        uv[w + 2 * k + 1] = dq
        continue
      }
      ang[k] = Math.atan2(dq, dp)
      const h = pos[o + axis] - c[axis]
      uv[w + 2 * k] = sphere ? Math.atan2(h, Math.hypot(dp, dq)) * radius : h
    }
    if (cap) continue
    // Un triángulo que cruza el corte de ±180° no puede volver por todo el contorno.
    for (let k = 1; k < 3; k++) ang[k] += 2 * Math.PI * Math.round((ang[0] - ang[k]) / (2 * Math.PI))
    for (let k = 0; k < 3; k++) uv[w + 2 * k + 1] = ang[k] * radius
  }
}

/** Tangente de cada vértice (hacia donde crece U), perpendicular a su normal: la usan el relieve y el cepillado. */
export function tangents(pos: Float32Array, nor: Float32Array, uv: Float32Array): Float32Array {
  const out = new Float32Array((pos.length / 3) * 4)
  for (let t = 0, w = 0; t < pos.length; t += 9, w += 6) {
    const e = (k: number): [number, number, number] => [pos[t + 3 * k] - pos[t], pos[t + 3 * k + 1] - pos[t + 1], pos[t + 3 * k + 2] - pos[t + 2]]
    const e1 = e(1)
    const e2 = e(2)
    const u1 = uv[w + 2] - uv[w], v1 = uv[w + 3] - uv[w + 1]
    const u2 = uv[w + 4] - uv[w], v2 = uv[w + 5] - uv[w + 1]
    const det = u1 * v2 - u2 * v1
    const s = det < 0 ? -1 : 1
    const tx = [0, 1, 2].map((i) => (e1[i] * v2 - e2[i] * v1) * s)
    for (let k = 0; k < 3; k++) {
      const n = t + 3 * k
      const [nx, ny, nz] = [nor[n], nor[n + 1], nor[n + 2]]
      const d = tx[0] * nx + tx[1] * ny + tx[2] * nz
      let x = tx[0] - d * nx, y = tx[1] - d * ny, z = tx[2] - d * nz
      let l = Math.hypot(x, y, z)
      if (!(l > 1e-20)) {
        // Triángulo sin área en la textura: cualquier dirección perpendicular a la normal.
        ;[x, y, z] = Math.abs(nx) < 0.9 ? [0, nz, -ny] : [-nz, 0, nx]
        l = Math.hypot(x, y, z) || 1
      }
      const o = (n / 3) * 4
      out[o] = x / l
      out[o + 1] = y / l
      out[o + 2] = z / l
      out[o + 3] = s
    }
  }
  return out
}
