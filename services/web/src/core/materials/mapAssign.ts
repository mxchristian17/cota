import type { Entity, MeshEntity, SolidEntity, SolidProps } from '../document/types'
import { bodyMapping, faceAt, faceMappings, mapFaces, ownFaceMappings, roundOf, withoutFaceMappings } from '../editing/faceLooks'
import { solidTopology } from '../editing/topology'
import { vadd, vlen, vnorm, vsub } from '../geom/vec3'
import type { Vec3 } from '../math'
import { isFaces, type FaceTarget, type MaterialHost, type PaintTarget } from './assign'
import { AUTO, isPlain, type Mapping, type MappingTarget, type Round } from './mapping'

/** Ver y cambiar cómo se apoya la textura en lo elegido. Varias piezas o caras comparten un mismo mapeo. */

type Whole = SolidEntity | MeshEntity
const isWhole = (e: Entity): e is Whole => e.type === 'SOLID3D' || e.type === 'MESH3D'
type Mapped = FaceTarget | Whole
/** Lo elegido que puede llevar uno: un bloque o una región, no. */
export const mappable = (targets: readonly PaintTarget[]): Mapped[] => targets.filter((t): t is Mapped => isFaces(t) || isWhole(t))

const facesOf = ({ entity, faces }: FaceTarget): Set<number> => {
  const topo = solidTopology(entity.props)
  return new Set(topo ? faces.map((p) => faceAt(topo, p.at, p.n)).filter((f) => f >= 0) : [])
}

const wholeOf = (e: Whole): Mapping | undefined => (e.type === 'SOLID3D' ? bodyMapping(e.props) : e.props.mapping)

export interface MappingSelection {
  /** Objetos o caras que pueden llevar uno. */
  count: number
  /** El de todos; null si difieren. */
  mapping: Mapping | null
  /** ¿Alguno tiene uno suyo? Si no, muestra el de su pieza o el automático. */
  own: boolean
  /** Lo elegido que no puede llevar uno. */
  skipped: number
  /** Caras con uno propio en las piezas elegidas: conservan el suyo. */
  kept: number
}

export function describeMapping(targets: readonly PaintTarget[]): MappingSelection {
  const list = mappable(targets)
  const all: { mapping: Mapping; own: boolean }[] = list.flatMap((t) => {
    if (!isFaces(t)) {
      const mapping = wholeOf(t) ?? AUTO
      return [{ mapping, own: !isPlain(mapping) }]
    }
    const [shown, own] = [faceMappings(t.entity.props), ownFaceMappings(t.entity.props)]
    return [...facesOf(t)].map((f) => ({ mapping: shown.get(f) ?? AUTO, own: own.has(f) }))
  })
  const first = JSON.stringify(all[0]?.mapping)
  return {
    count: all.length,
    mapping: all.length && all.every((x) => JSON.stringify(x.mapping) === first) ? all[0].mapping : null,
    own: all.some((x) => x.own),
    skipped: targets.length - list.length,
    kept: list.reduce((n, t) => n + (!isFaces(t) && t.type === 'SOLID3D' ? ownFaceMappings(t.props).size : 0), 0),
  }
}

const propsOf = (t: Mapped): SolidProps | null => (isFaces(t) ? t.entity.props : t.type === 'SOLID3D' ? t.props : null)

/** Los puntos de lo elegido y, de sus caras, las normales. */
function outlineOf(targets: readonly PaintTarget[]): { points: Vec3[]; normals: Vec3[] } {
  const [points, normals]: [Vec3[], Vec3[]] = [[], []]
  for (const t of mappable(targets)) {
    const props = propsOf(t)
    const topo = props && solidTopology(props)
    const all = topo?.verts ?? (isFaces(t) || t.type === 'SOLID3D' ? [] : t.props.vertices)
    if (!topo || !isFaces(t)) {
      for (const p of all) points.push(p)
      continue
    }
    const faces = facesOf(t)
    const seen = new Set<number>()
    topo.tris.forEach((tri, i) => {
      if (!faces.has(topo.triFace[i])) return
      normals.push(topo.normals[i])
      for (const v of tri) seen.add(v)
    })
    for (const v of seen) points.push(all[v])
  }
  return { points, normals }
}

/** Los puntos de lo elegido, hacia dónde miran sus caras y, si es redondo, alrededor de qué: para ubicar el mapeo. */
export function mappingTarget(targets: readonly PaintTarget[]): MappingTarget {
  const { points, normals } = outlineOf(targets)
  let round: Round | undefined
  for (const t of mappable(targets)) {
    const props = propsOf(t)
    const topo = props && solidTopology(props)
    if (topo) round ??= roundOf(topo, isFaces(t) ? facesOf(t) : undefined)
  }
  const sum = normals.reduce(vadd, [0, 0, 0])
  // Un plano sólo tiene un hacia dónde si las caras miran más o menos para el mismo lado.
  const normal = normals.length && vlen(sum) > 0.5 * normals.length ? vnorm(sum) : undefined
  return { points, ...(normal ? { normal } : {}), ...(round ? { round } : {}) }
}

/** Lo más grande que mide lo elegido: hasta dónde tiene sentido estirar un mapeo. */
export function reachOf(targets: readonly PaintTarget[]): number {
  const { points } = outlineOf(targets)
  if (!points.length) return 1
  const lo: Vec3 = [...points[0]]
  const hi: Vec3 = [...points[0]]
  for (const p of points) for (let k = 0; k < 3; k++) {
    lo[k] = Math.min(lo[k], p[k])
    hi[k] = Math.max(hi[k], p[k])
  }
  return vlen(vsub(hi, lo)) || 1
}

/** Pone un mapeo en todo lo elegido (null: una cara, como su pieza; una pieza, el automático). Devuelve cuántos objetos cambiaron. */
export function assignMapping(host: Pick<MaterialHost, 'touch'>, targets: readonly PaintTarget[], mapping: Mapping | null): number {
  let n = 0
  for (const t of mappable(targets)) {
    if (isFaces(t)) {
      const props = mapFaces(t.entity.props, t.faces, mapping)
      if (props !== t.entity.props) n++
      t.entity.props = props
      continue
    }
    const { mapping: _was, ...rest } = t.props
    void _was
    // El automático es no tener ninguno, salvo que lo traiga el cuerpo del que salió: ahí hay que taparlo.
    const under = t.type === 'SOLID3D' && !!bodyMapping(rest as SolidProps)
    const next = mapping && !isPlain(mapping) ? mapping : under ? AUTO : undefined
    if (JSON.stringify(t.props.mapping) === JSON.stringify(next)) continue
    t.props = (next ? { ...rest, mapping: next } : rest) as never
    n++
  }
  if (n) host.touch()
  return n
}

/** Las caras de unas piezas dejan de tener un mapeo propio. Devuelve cuántas piezas cambiaron. */
export function clearFaceMappings(host: Pick<MaterialHost, 'touch'>, targets: readonly PaintTarget[]): number {
  let n = 0
  for (const t of mappable(targets)) {
    if (isFaces(t) || t.type !== 'SOLID3D') continue
    const bare = withoutFaceMappings(t.props)
    if (bare === t.props) continue
    t.props = bare
    n++
  }
  if (n) host.touch()
  return n
}

/** El mapeo de una pieza en un punto de ella, para copiarlo a otra; null si va en automático. */
export function mappingAt(e: Entity, at: Vec3, n: Vec3): Mapping | null {
  if (e.type === 'MESH3D') return e.props.mapping ?? null
  if (e.type !== 'SOLID3D') return null
  const topo = solidTopology(e.props)
  const m = topo && faceMappings(e.props).get(faceAt(topo, at, n))
  return m && !isPlain(m) ? m : null
}
