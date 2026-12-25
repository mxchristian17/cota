import { fromVec3, type Vec3 } from '../math'
import type { CircleProps, Entity, HatchLoop, LineProps, LoftProps, PolylineProps, SolidProps, SplineProps, SweepProps } from '../document/types'
import { angleBulge } from '../geom/polyline'
import { vadd, vcross, vdist, vdot, vnorm, vscale, vsub } from '../geom/vec3'
import { extractLoops } from '../region/loops'
import { loopPolyline, regionParts } from '../region/region'
import { orthonormal, WORLD_UCS, type Ucs } from '../ucs'
import { profileNormal, profileOf } from './extrude'
import { alongDirection, alongPath, build, loopItem, pathOf, regionItem, ringOf, solidFor, type Extrudable } from './extrudeBuild'
import { revolveAngle, revolveFrame, revolveParts, revolvePoint } from './revolve'
import { rigidDir, rigidFromUcs, rigidPoint, rigidToUcs, transformEntity, transformSolid } from './rigid'
import { boxCorners, sweepStartRef } from './solid'
import { isWhole } from './solidActive'
import { findArcs, loftShape, ringShape } from './solidShape'

/**
 * El boceto de una operación: sus contornos, su recorrido y su eje como objetos 2D en su plano (`sketchOf`), y la operación rehecha con lo que quedó dibujado (`applySketch`). Se
 * saca de los puntos que guarda el sólido, así cualquier extrusión, barrido, revolución o loft lo tiene, también los de dibujos viejos.
 */

export type SketchShape =
  | { type: 'POLYLINE'; props: PolylineProps }
  | { type: 'CIRCLE'; props: CircleProps }
  | { type: 'LINE'; props: LineProps }
  | { type: 'SPLINE'; props: SplineProps }

export interface SolidSketch {
  /** Plano del boceto; null si los contornos están en planos distintos (un loft). */
  plane: Ucs | null
  shapes: SketchShape[]
  /** Todo el boceto está en ese plano (en un barrido, el recorrido sale de él). */
  flat: boolean
}

/** `used`: los objetos que forman el boceto (los demás son auxiliares y quedan en el dibujo). */
export type SketchResult = { node: SolidProps; used: string[] } | { error: string }

const NONE = 'No closed profile found: draw one closed shape, or lines and arcs that meet end to end, in the plane of the sketch.'
const VANISH = 'The taper angle is too large for that profile: it would vanish before the top.'

/** Hojas de una operación con varios contornos, la del primer contorno adelante. */
const leaves = (p: SolidProps): SolidProps[] => ('operands' in p ? p.operands.flatMap(leaves) : [p])

/** Plano con Z = `z` y la X lo más cerca posible de `x`. */
function planeAt(origin: Vec3, x: Vec3, z: Vec3): Ucs {
  return orthonormal(fromVec3(origin), x, vcross(z, x)) ?? { ...WORLD_UCS, origin: fromVec3(origin) }
}

const isUp = (n: Vec3): boolean => n[2] > 1 - 1e-12
const onPlane = (n: Vec3): { normal?: Vec3 } => (isUp(n) ? {} : { normal: n })

/** Un contorno como objeto: un círculo, o una polilínea con sus arcos. */
function ringShapeOf(ring: Vec3[], n: Vec3): SketchShape {
  const s = ringShape(ring)
  if (s?.kind === 'circle') return { type: 'CIRCLE', props: { center: s.center, radius: s.radius, normal: n } }
  const arcs = findArcs(ring)
  const m = ring.length
  const at = (i: number): Vec3 => ring[i % m]
  const vertices: Vec3[] = []
  const bulges: number[] = []
  for (let i = 0; i < m; ) {
    const arc = arcs.find(([a, b]) => a === i && b - a > 1)
    vertices.push([...at(i)] as Vec3)
    if (!arc) {
      bulges.push(0)
      i++
      continue
    }
    const [u, v] = [vsub(at(i + 1), at(i)), vsub(at(i + 2), at(i + 1))]
    bulges.push(angleBulge((arc[1] - arc[0]) * Math.atan2(vdot(vcross(u, v), n), vdot(u, v))))
    i = arc[1]
  }
  return { type: 'POLYLINE', props: { vertices, closed: true, ...(bulges.some((b) => b !== 0) ? { bulges } : {}), ...onPlane(n) } }
}

/** Una extrusión de cualquier tipo: su plano (Z = hacia dónde crece), sus contornos y con qué se rehace. */
interface Extrusion {
  plane: Ucs
  shapes: SketchShape[]
  height: number
  taper: number
  /** Dirección oblicua, en el mundo; ausente = perpendicular al plano. */
  slant?: Vec3
}

function extrusionOf(p: SolidProps): Extrusion | null {
  const from = (ring: Vec3[], z: Vec3, height: number, extra: Partial<Extrusion> = {}): Extrusion => ({
    plane: planeAt(ring[0], vsub(ring[1], ring[0]), z),
    shapes: [ringShapeOf(ring, z)],
    height,
    taper: 0,
    ...extra,
  })
  switch (p.op) {
    case 'EXTRUDE': {
      const n = profileNormal(p.profile)
      const axis = vnorm(p.axis ?? [0, 0, 1])
      return Math.abs(vdot(axis, n)) > 1 - 1e-6 ? from(p.profile, axis, p.height) : from(p.profile, n, 0, { slant: vscale(axis, p.height) })
    }
    case 'BOX': {
      const [b] = boxCorners(p)
      return from(b, vnorm(vcross(vsub(b[1], b[0]), vsub(b[3], b[0]))), p.height)
    }
    case 'CYLINDER':
    case 'CONE': {
      const z = vnorm(p.axis ?? [0, 0, 1])
      const x: Vec3 = Math.abs(z[2]) < 0.9 ? vcross([0, 0, 1], z) : [1, 0, 0]
      return { plane: planeAt(p.base, x, z), shapes: [{ type: 'CIRCLE', props: { center: p.base, radius: p.radius, normal: z } }], height: p.height, taper: p.op === 'CONE' ? coneTaper(p.radius, p.radiusTop ?? 0, p.height) : 0 }
    }
    case 'PRISM': {
      const x = p.basis?.x ?? [1, 0, 0]
      const y = p.basis?.y ?? [0, 1, 0]
      const n = Math.max(3, Math.floor(p.sides))
      const ring = Array.from({ length: n }, (_, i): Vec3 => {
        const a = (p.rotation ?? 0) + (i / n) * 2 * Math.PI
        return vadd(p.center, vadd(vscale(x, p.radius * Math.cos(a)), vscale(y, p.radius * Math.sin(a))))
      })
      return from(ring, vnorm(vcross(x, y)), p.height)
    }
    case 'LOFT': {
      const s = loftShape(p)
      if (s?.kind === 'taper') return from(p.sections[0], s.axis, s.height, { taper: s.deg })
      if (s?.kind !== 'direction') return null
      const n = profileNormal(p.sections[0])
      return from(p.sections[0], vdot(s.d, n) < 0 ? vscale(n, -1) : n, 0, { slant: s.d })
    }
    default: {
      if (!('operands' in p) || p.from !== 'EXTRUDE') return null
      const all = leaves(p).map(extrusionOf)
      if (all.some((x) => !x)) return null
      return { ...all[0]!, shapes: all.flatMap((x) => x!.shapes) }
    }
  }
}
const coneTaper = (r: number, top: number, h: number): number => (Math.atan2(r - top, Math.abs(h)) * 180) / Math.PI

/** Barrido: el contorno en el plano perpendicular al comienzo del recorrido, y el recorrido. */
function sweepParts(p: SolidProps): { plane: Ucs; shapes: SketchShape[]; path: SketchShape; first: SweepProps } | null {
  const all = leaves(p)
  if (!all.every((l): l is SweepProps & SolidProps => l.op === 'SWEEP')) return null
  const first = all[0] as SweepProps
  if (first.path.length < 2) return null
  const frame = (s: SweepProps): { o: Vec3; x: Vec3; y: Vec3; t: Vec3 } => {
    const t = vnorm(vsub(s.path[1], s.path[0]))
    const x = vnorm(sweepStartRef(s))
    return { o: s.path[0], x, y: vscale(vcross(t, x), s.mirror ? -1 : 1), t }
  }
  const f = frame(first)
  const shapes = all.map((l) => {
    const s = l as SweepProps
    const g = frame(s)
    return ringShapeOf(s.profile.map(([a, b]) => vadd(g.o, vadd(vscale(g.x, a), vscale(g.y, b)))), g.t)
  })
  const path: SketchShape = first.smooth
    ? { type: 'SPLINE', props: { controlPoints: first.path, degree: Math.min(3, first.path.length - 1) } }
    : first.path.length === 2
      ? { type: 'LINE', props: { start: first.path[0], end: first.path[1] } }
      : { type: 'POLYLINE', props: { vertices: first.path, closed: false } }
  return { plane: planeAt(f.o, f.x, f.t), shapes, path, first }
}

/** Revolución: los contornos en el plano del eje, y el eje como una línea. */
function revolveSketch(p: SolidProps): { plane: Ucs; shapes: SketchShape[]; axis: LineProps } | null {
  const all = leaves(p)
  if (!all.every((l) => l.op === 'REVOLVE')) return null
  const first = all[0] as Extract<SolidProps, { op: 'REVOLVE' }>
  const f = revolveFrame(first)
  const n = vcross(f.u, f.a)
  const shapes = all.map((l) => {
    const r = l as typeof first
    const g = revolveFrame(r)
    return ringShapeOf(r.profile.map(([a, h]) => revolvePoint(r.base, g, a, h, 0)), n)
  })
  const hs = all.flatMap((l) => (l as typeof first).profile.map(([, h]) => h))
  const [lo, hi] = [Math.min(...hs), Math.max(...hs)]
  const out = Math.max(1e-6, (hi - lo) * 0.15)
  const at = (h: number): Vec3 => vadd(first.base, vscale(f.a, h))
  return { plane: planeAt(first.base, f.u, n), shapes, axis: { start: at(lo - out), end: at(hi + out) } }
}

/** El boceto de una operación; null si no tiene (una esfera, un sólido importado, una booleana). */
export function sketchOf(p: SolidProps): SolidSketch | null {
  if ('operands' in p && !isWhole(p)) return null
  const e = extrusionOf(p)
  if (e) return { plane: e.plane, shapes: e.shapes, flat: true }
  const s = sweepParts(p)
  if (s) return { plane: s.plane, shapes: [...s.shapes, s.path], flat: false }
  const r = revolveSketch(p)
  if (r) return { plane: r.plane, shapes: [...r.shapes, { type: 'LINE', props: r.axis }], flat: true }
  if (p.op !== 'LOFT') return null
  // Secciones de un loft: tal cual, sin buscar arcos (tienen que seguir teniendo la misma cantidad de vértices).
  return { plane: null, flat: false, shapes: p.sections.map((sec) => ({ type: 'POLYLINE', props: { vertices: sec.map((v) => [...v] as Vec3), closed: true, ...onPlane(profileNormal(sec)) } })) }
}

/** Lo dibujado, llevado al plano del boceto: los contornos cerrados y los objetos abiertos que sobran. */
function readShapes(ents: Entity[], plane: Ucs): { loops: HatchLoop[]; item: Extrudable; rest: Entity[]; used: string[] } | { error: string } {
  const toLocal = rigidToUcs(plane)
  const local = ents.flatMap((e): Entity[] => {
    const t = transformEntity(e, toLocal)
    return t ? [{ ...t, id: e.id } as Entity] : []
  })
  const found = extractLoops(local)
  if (!found.length) return { error: NONE }
  const zs = found.map((f) => f.loop.vertices[0][2])
  const span = Math.max(1, ...found.flatMap((f) => f.loop.vertices.map((v) => Math.hypot(v[0], v[1]))))
  if (Math.max(...zs) - Math.min(...zs) > 1e-6 * span) return { error: 'The profiles are at different heights: draw them all in the plane of the sketch.' }
  const used = new Set(found.flatMap((f) => f.ids))
  const only = found.length === 1 ? found[0] : null
  const loops = found.map((f) => f.loop)
  const item: Extrudable | null =
    only?.source.type === 'CIRCLE' && only.ids.length === 1
      ? { id: only.source.id, circle: { center: only.source.props.center, radius: only.source.props.radius, normal: [0, 0, 1] } }
      : only
        ? loopItem('', loopPolyline(only.loop))
        : regionItem('', { loops })
  if (!item) return { error: 'The profiles cross each other or are not valid.' }
  return { loops, item, rest: local.filter((e) => !used.has(e.id)), used: [...used] }
}

/** Una caja que sigue siendo un rectángulo sigue siendo una caja. */
function asBox(p: SolidProps): SolidProps {
  if (p.op !== 'EXTRUDE' || p.profile.length !== 4 || p.height <= 0 || ringShape(p.profile)?.kind !== 'rect') return p
  const [a, b, , d] = p.profile
  let [x, y] = [vnorm(vsub(b, a)), vnorm(vsub(d, a))]
  let [width, depth] = [vdist(a, b), vdist(a, d)]
  if (vdot(vcross(x, y), p.axis ?? [0, 0, 1]) < 0) [x, y, width, depth] = [y, x, depth, width]
  const world = vdot(x, [1, 0, 0]) > 1 - 1e-12 && vdot(y, [0, 1, 0]) > 1 - 1e-12
  return { op: 'BOX', origin: a, width, depth, height: p.height, ...(world ? {} : { basis: { x, y } }) }
}

/** Rehace la operación `p` con lo que hay dibujado en `ents` (los objetos que se sacaron, ya editados, y los nuevos). */
export function applySketch(p: SolidProps, ents: Entity[]): SketchResult {
  const back = (plane: Ucs, made: SolidProps | null, used: string[], error: string): SketchResult => {
    const node = made && transformSolid(made, rigidFromUcs(plane))
    return node ? { node, used } : { error }
  }
  const e = extrusionOf(p)
  if (e) {
    const got = readShapes(ents, e.plane)
    if ('error' in got) return got
    const { circle } = got.item
    if (circle && (p.op === 'CYLINDER' || p.op === 'CONE')) {
      const placed = transformSolid({ op: 'CYLINDER', base: circle.center, radius: circle.radius, height: 1, segments: 3 }, rigidFromUcs(e.plane)) as Extract<SolidProps, { op: 'CYLINDER' }>
      return { node: { ...p, base: placed.base, radius: circle.radius }, used: got.used }
    }
    const slant = e.slant && rigidDir(rigidToUcs(e.plane), e.slant)
    const made = build(got.item, (x, hole) => (slant ? alongDirection(ringOf(x), slant) : solidFor(x, e.height, hole ? -e.taper : e.taper, [0, 0, 1])))
    const r = back(e.plane, made, got.used, VANISH)
    return 'node' in r && p.op === 'BOX' ? { ...r, node: asBox(r.node) } : r
  }
  const s = sweepParts(p)
  if (s) {
    const got = readShapes(ents, s.plane)
    if ('error' in got) return got
    const drawn = got.rest.find((x) => pathOf(x))
    const path = (drawn && pathOf(drawn)) ?? { points: s.first.path.map((v) => rigidPoint(rigidToUcs(s.plane), v)), smooth: !!s.first.smooth }
    const made = build(got.item, (x) => alongPath(ringOf(x), path.points, path.smooth))
    return back(s.plane, made, drawn ? [...got.used, drawn.id] : got.used, 'The path lies in the plane of the profile: the profile cannot be swept along it.')
  }
  const r = revolveSketch(p)
  if (r) {
    const got = readShapes(ents, r.plane)
    if ('error' in got) return got
    const toLocal = rigidToUcs(r.plane)
    const axis = got.rest.find((x): x is Extract<Entity, { type: 'LINE' }> => x.type === 'LINE')
    const was: [Vec3, Vec3] = [rigidPoint(toLocal, r.axis.start), rigidPoint(toLocal, r.axis.end)]
    let [a, b] = axis ? [axis.props.start, axis.props.end] : was
    if (vdot(vsub(b, a), vsub(was[1], was[0])) < 0) [a, b] = [b, a]
    const ring = (pl: PolylineProps): Vec3[] => ringOf(loopItem('', pl) as Extrudable)
    const parts = regionParts({ loops: got.loops }).map((g) => ({ outer: ring(g.outer), holes: g.holes.map(ring) }))
    const first = leaves(p)[0] as Extract<SolidProps, { op: 'REVOLVE' }>
    const made = revolveParts(parts, a, b, revolveAngle(first), 0, first.segments)
    return 'error' in made ? made : back(r.plane, made.props, axis ? [...got.used, axis.id] : got.used, NONE)
  }
  if (p.op !== 'LOFT') return { error: 'This operation has no sketch.' }
  return applySections(p, ents)
}

/** Un loft con sus secciones editadas, en el orden en que están. */
function applySections(p: LoftProps, ents: Entity[]): SketchResult {
  const closed = ents.filter((e) => profileOf(e))
  const sections = closed.map((e) => profileOf(e) as Vec3[])
  if (sections.length < 2) return { error: 'A loft needs at least two closed sections.' }
  const counts = sections.map((x) => x.length)
  if (new Set(counts).size > 1) return { error: `Every section of a loft needs the same number of vertices (now ${counts.join(', ')}).` }
  return { node: { ...p, sections }, used: closed.map((e) => e.id) }
}

/** ¿La operación tiene un boceto para editar? */
export const hasSketch = (p: SolidProps): boolean => sketchOf(p) !== null
