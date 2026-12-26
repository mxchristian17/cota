import type { PartRecipe, SolidProps, SolidThread } from '../document/types'
import { insertOperation } from '../editing/solidHistory'
import { vadd, vcross, vnorm, vscale } from '../geom/vec3'
import type { Vec3 } from '../math'
import { threadInfo } from '../thread/tables'
import { partFamily } from './library'
import type { Seat } from './seat'
import { coarse } from './shapes'
import { CLEARANCE, counterboreDepth, COUNTERBORE, COUNTERSUNK, WASHER, type Metric } from './tables'

/** El agujero de un tornillo donde la cara no lo tiene: de paso o roscado, con el lugar para su cabeza. */
export type HoleKind = 'None' | 'Through' | 'Tapped'

export interface HolePlan {
  /** Sólido del dibujo que se agujerea, lo que se le resta y la rosca que queda. */
  solid: string
  tools: SolidProps[]
  thread?: SolidThread
  /** El agujero ya hecho, para apoyar la pieza, y la pieza que va: en una rosca, con su largo. */
  seat: Seat
  recipe: PartRecipe
}

const SEGMENTS = 48
const side = (n: Vec3): Vec3 => vnorm(vcross(n, Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]))

/** ¿Qué clases de agujero puede llevar? Una tuerca o una arandela, ninguna; lo que no tiene cabeza va siempre roscado. */
export function holeKinds(r: PartRecipe): HoleKind[] {
  const f = partFamily(r.family)
  if (f?.fits !== 'hole') return ['None']
  return f.flush ? ['None', 'Tapped'] : ['None', 'Through', 'Tapped']
}

/** El agujero para esa pieza en una cara, o null si ahí no se puede. `match`: el largo de un tornillo que va en una rosca sale del agujero. */
export function holeFor(recipe: PartRecipe, face: Seat, mm: number, kind: HoleKind, match: boolean): HolePlan | null {
  const f = partFamily(recipe.family)
  if (kind === 'None' || !holeKinds(recipe).includes(kind) || face.kind !== 'face' || !face.solid || !face.depth) return null
  const d = Number(recipe.size.slice(1)) as Metric
  const t = coarse(d)
  const wall = face.depth * mm
  const down = vscale(face.n, -1)
  /** Un punto a `z` mm por debajo de la cara. */
  const at = (z: number): Vec3 => vadd(face.at, vscale(down, z / mm))
  // La herramienta pasa de las dos caras: justo al ras, la resta puede dejar una película.
  const over = 0.1 * d
  const bore = (radius: number, from: number, to: number): SolidProps => ({ op: 'CYLINDER', base: at(from), radius: radius / mm, height: (to - from) / mm, segments: SEGMENTS, axis: down })
  const sunk = f!.sunk ? COUNTERSUNK[d]!.dk / 2 : 0
  const cone = (r: number): SolidProps[] => (sunk ? [{ op: 'CONE', base: at(-over), radius: (sunk + over) / mm, radiusTop: r / mm, height: (sunk + over - r) / mm, segments: SEGMENTS, axis: down }] : [])

  if (kind === 'Through') {
    const r = CLEARANCE[d][1] / 2
    const deep = counterboreDepth(d)
    // Si no queda pared bajo la cabeza, apoya en la cara.
    const box = f!.id === 'ISO4762' && wall - deep >= 0.25 * d ? COUNTERBORE[d] : 0
    return {
      solid: face.solid,
      tools: [bore(r, -over, wall + over), ...cone(r), ...(box ? [bore(box / 2, -over, deep)] : [])],
      seat: { kind: 'hole', at: at(box ? deep : 0), n: face.n, d: (2 * r) / mm, depth: (wall - (box ? deep : 0)) / mm, blind: false, ...(box ? { recess: box / mm } : {}) },
      recipe,
    }
  }
  const all = f!.lengths!(recipe.size)
  const under = f!.sunk || f!.flush ? 0 : WASHER[d].h
  const own = recipe.length ?? all[0]
  const length = match && !f!.flush ? (all.find((l) => l >= under + 1.5 * d + sunk - (sunk ? d / 2 : 0) - 1e-6) ?? own) : own
  // Tres pasos más que el tornillo: la salida del macho. Si con eso casi atraviesa, atraviesa.
  const need = length + 3 * t.pitch
  const blind = need + t.pitch < wall
  const depth = blind ? need : wall
  const r = t.D1 / 2
  const top = sunk ? sunk - r : 0
  const end = blind ? depth - 2 * t.pitch : wall
  if (end - top < t.pitch) return null
  const thread: SolidThread = { a: at(top), b: at(end), rim: vadd(at(top), vscale(side(face.n), r / mm)), info: threadInfo(t, true) }
  return {
    solid: face.solid,
    tools: [bore(r, -over, blind ? depth : wall + over), ...cone(r)],
    thread,
    seat: { kind: 'hole', at: face.at, n: face.n, d: t.D1 / mm, thread: `M${d}`, depth: depth / mm, blind, tapped: top / mm },
    recipe: { ...recipe, length },
  }
}

/** El sólido con el agujero hecho: una operación más de su historial. */
export function drill(props: SolidProps, plan: HolePlan): SolidProps {
  return insertOperation(structuredClone(props), (below) => ({ op: 'SUBTRACT', operands: [below, ...plan.tools], ...(plan.thread ? { threads: [plan.thread] } : {}) }))
}
