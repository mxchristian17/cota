import type { MapProjection } from '../../core/materials/types'
import { softenEdges } from './edges'
import { faceUv, type FacedTriangles, type Lay } from './faceUv'
import { mappedUv } from './mapping'
import { simplify } from './simplify'
import { surfacesOf } from './surfaces'
import type { RawShape, Shape } from './types'
import { pieceUv, type UvResult } from './uv'
import { weldRows } from './weld'

export interface ShapeOptions {
  /** Ancho del filo redondeado, en metros (0 = aristas perfectas). */
  edge: number
  projection: MapProjection
  /** Sólo las caras de este material: con los filos hechos sobre la pieza entera no se nota dónde cambia. */
  only?: number
  /** Ancho de la textura en metros, si el material tiene dirección. */
  tile?: number
  /** Lo que mide la textura, en metros, si algún mapeo la reparte en copias. */
  unit?: readonly [number, number]
  /** Hacia dónde corren sus marcas; sin esto, a lo largo de la pieza y en anillos en las puntas. */
  lay?: Lay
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
  // Las caras se reconocen en la pieza original: simplificada y con los filos redondeados, ya no son exactas.
  const surfaces = raw.face && (o.projection === 'auto' || raw.maps) ? surfacesOf(raw) : null
  const soft = facesOf(softenEdges(simplify(raw, o.error ?? 0), o.edge, o.limit), raw.look, o.only)
  const { position: p, normal: n, uv, tangent } = laidOut(soft, surfaces, raw.maps, o)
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

type Laid = Pick<RawShape, 'position' | 'normal'> & UvResult

/** Las coordenadas de textura: las caras con un mapeo elegido, por él; las demás, según su forma o como dice el material. */
function laidOut(s: RawShape, surfaces: ReturnType<typeof surfacesOf> | null, maps: RawShape['maps'], o: ShapeOptions): Laid {
  const rest = (q: RawShape): Laid => (surfaces && q.face && o.projection === 'auto' ? faceUv({ ...q, face: q.face }, surfaces, o.tile, o.lay) : { ...q, ...pieceUv(q.position, q.normal, o.projection) })
  if (!s.face || !maps || !surfaces) return rest(s)
  // Una terminación ya sabe por dónde corre en cada cara: el automático no la cambia.
  const mapped = (t: number): boolean => maps.of[s.face![t]] > 0 && ((o.lay ?? 'grain') === 'grain' || maps.list[maps.of[s.face![t]] - 1].kind !== 'auto')
  const chosen = keep(s, mapped)
  if (!chosen.face.length) return rest(s)
  const own = mappedUv(chosen, surfaces, maps, { tile: o.tile ?? 0, lay: o.lay ?? 'grain', unit: o.unit ?? [1, 1] })
  if (chosen.face.length === s.face.length) return own
  const other = rest(keep(s, (t) => !mapped(t)))
  const both = (k: keyof Laid): Float32Array => {
    const out = new Float32Array(own[k].length + other[k].length)
    out.set(own[k])
    out.set(other[k], own[k].length)
    return out
  }
  return { position: both('position'), normal: both('normal'), uv: both('uv'), tangent: both('tangent') }
}

/** Los triángulos de las caras que llevan ese material. */
const facesOf = (s: RawShape, look: Uint8Array | undefined, only: number | undefined): RawShape => (!s.face || !look || only === undefined ? s : keep(s, (t) => look[s.face![t]] === only))

function keep(s: RawShape, wanted: (triangle: number) => boolean): FacedTriangles {
  const mine = [...s.face!.keys()].filter(wanted)
  const out: FacedTriangles = { position: new Float32Array(9 * mine.length), normal: new Float32Array(9 * mine.length), face: Uint32Array.from(mine, (t) => s.face![t]) }
  mine.forEach((t, i) => {
    out.position.set(s.position.subarray(9 * t, 9 * t + 9), 9 * i)
    out.normal.set(s.normal.subarray(9 * t, 9 * t + 9), 9 * i)
  })
  return out
}

export const shapeBuffers = (s: Shape): ArrayBuffer[] => [s.position, s.normal, s.uv, s.tangent, s.index].map((a) => a.buffer as ArrayBuffer)
