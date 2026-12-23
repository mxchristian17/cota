import type { MapProjection } from '../../core/materials/types'
import { softenEdges } from './edges'
import { simplify } from './simplify'
import type { RawShape, Shape } from './types'
import { pieceUv } from './uv'
import { weldRows } from './weld'

export interface ShapeOptions {
  /** Ancho del filo redondeado, en metros (0 = aristas perfectas). */
  edge: number
  projection: MapProjection
  /** Cuánto puede correrse la superficie al sacarle triángulos, en metros (0 = tal cual). */
  error?: number
  /** Triángulos que puede tener la forma con los filos: si no alcanza, queda sin ellos. */
  limit?: number
}

/**
 * De triángulos sueltos (en metros, desde la esquina de la pieza) a la forma que usa el motor: filos, coordenadas de
 * textura y vértices compartidos. No sabe dónde está la pieza: las iguales usan la misma.
 */
export function makeShape(raw: RawShape, o: ShapeOptions): Shape {
  const less = simplify(raw.position, raw.normal, o.error ?? 0)
  const g = softenEdges(less.position, less.normal, o.edge, o.limit)
  const { uv, tangent } = pieceUv(g.position, g.normal, o.projection)
  const [p, n] = [g.position, g.normal]
  const { ids, first, count } = weldRows(p.length / 3, 12, (r, c) => {
    if (c < 3) return p[3 * r + c] * 1e6
    if (c < 6) return n[3 * r + c - 3] * 1e4
    if (c < 8) return uv[2 * r + c - 6] * 1e5
    return tangent[4 * r + c - 8] * 1e3
  })
  const pick = (src: Float32Array, k: number): Float32Array => {
    const out = new Float32Array(count * k)
    for (let i = 0; i < count; i++) for (let j = 0; j < k; j++) out[i * k + j] = src[first[i] * k + j]
    return out
  }
  return { position: pick(p, 3), normal: pick(n, 3), uv: pick(uv, 2), tangent: pick(tangent, 4), index: ids }
}

export const shapeBuffers = (s: Shape): ArrayBuffer[] => [s.position, s.normal, s.uv, s.tangent, s.index].map((a) => a.buffer as ArrayBuffer)
