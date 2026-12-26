import type { FaceLook, SolidProps } from '../document/types'
import { hasLooks, solidInputs } from './solidActive'
import { boxMap, pointTriangleDistance, faceNormals, solidTopology, type Topology } from './topology'
import { fitCylinder, fitRound, rhoOf, type RoundFit } from '../geom/round'
import { vadd, vcross, vdist, vdot, vnorm, vscale, vsub } from '../geom/vec3'
import { AUTO, movedMapping, type Mapping, type Round } from '../materials/mapping'
import type { Vec3 } from '../math'

/**
 * Material y mapeo por cara. Se guardan en el sólido, en el nodo que era la raíz cuando se pintó, con dos puntos: uno sobre la
 * cara y otro afuera. Como las roscas, viaja con cualquier transformación. Lo que se haga después encima (cortes, empalmes)
 * deja al nodo con sus caras: las del resultado toman el material de la cara de la que salen.
 */

/** Lo que se aparta una cara curva de sus triángulos, en partes del tamaño de la pieza. */
const LOOSE = 3e-3
/** Dos normales son la misma cara: los triángulos de una curva se desvían un poco. */
const FACING = 0.9

/** Una cara tocada: un punto de ella y hacia dónde mira. */
export interface FacePick {
  at: Vec3
  n: Vec3
}

/** Las caras de una topología, para buscar por posición. */
interface Finder {
  topo: Topology
  /** Triángulos con su caja. */
  boxes: Float64Array
}
const finders = new WeakMap<Topology, Finder>()
function finderOf(topo: Topology): Finder {
  const have = finders.get(topo)
  if (have) return have
  const boxes = new Float64Array(6 * topo.tris.length)
  topo.tris.forEach((t, i) => {
    for (let a = 0; a < 3; a++) {
      const v = t.map((k) => topo.verts[k][a])
      boxes[6 * i + a] = Math.min(...v)
      boxes[6 * i + 3 + a] = Math.max(...v)
    }
  })
  const made = { topo, boxes }
  finders.set(topo, made)
  return made
}

/** La cara más cercana a un punto que mira hacia `n`; −1 si ninguna está a menos de `tol`. */
export function faceAt(topo: Topology, p: Vec3, n: Vec3, tol = topo.diag * LOOSE): number {
  const { boxes } = finderOf(topo)
  let [best, dist] = [-1, tol]
  for (let i = 0; i < topo.tris.length; i++) {
    const b = 6 * i
    const far = Math.max(boxes[b] - p[0], p[0] - boxes[b + 3], boxes[b + 1] - p[1], p[1] - boxes[b + 4], boxes[b + 2] - p[2], p[2] - boxes[b + 5])
    if (far > dist || vdot(topo.normals[i], n) < FACING) continue
    const [A, B, C] = topo.tris[i].map((k) => topo.verts[k])
    const d = pointTriangleDistance(p, A, B, C)
    if (d < dist || best < 0) [best, dist] = [topo.triFace[i], d]
  }
  return best
}

/** Qué hay pintado en un punto que mira hacia `n`. Sólo recorre las caras pintadas, que suelen ser pocas. */
export function paintedAt<T>(topo: Topology, looks: ReadonlyMap<number, T>): (p: Vec3, n: Vec3) => T | undefined {
  const mine = topo.tris.flatMap((_, i) => (looks.has(topo.triFace[i]) ? [i] : []))
  const [close, loose] = [topo.diag * 1e-5, topo.diag * LOOSE]
  return (p, n) => {
    let [best, dist] = [-1, loose]
    for (const i of mine) {
      if (vdot(topo.normals[i], n) < FACING) continue
      const [A, B, C] = topo.tris[i].map((k) => topo.verts[k])
      const d = pointTriangleDistance(p, A, B, C)
      if (d < dist) [best, dist] = [topo.triFace[i], d]
      if (dist < close) return looks.get(best)
    }
    // Cerca pero no encima: en una curva es lo normal; al lado de otra cara, puede ser de la otra.
    return best < 0 ? undefined : looks.get(faceAt(topo, p, n))
  }
}

const outward = (l: Pick<FaceLook, 'at' | 'out'>): Vec3 => vnorm(vsub(l.out, l.at))

interface FaceSample extends FacePick {
  area: number
}
const samples = new WeakMap<Topology, FaceSample[]>()
/** Un punto de cada cara, con su normal: el centro de su triángulo más grande. */
export function facePoints(topo: Topology): FacePick[] {
  return sampled(topo).map(({ at, n }) => ({ at, n }))
}
function sampled(topo: Topology): FaceSample[] {
  const have = samples.get(topo)
  if (have) return have
  const big = new Float64Array(topo.faceCount)
  const out: FaceSample[] = Array.from({ length: topo.faceCount }, () => ({ at: [0, 0, 0], n: [0, 0, 1], area: 0 }))
  topo.tris.forEach((t, i) => {
    const [A, B, C] = t.map((k) => topo.verts[k])
    const s = Math.hypot(...vcross(vsub(B, A), vsub(C, A)))
    const f = topo.triFace[i]
    out[f].area += s / 2
    if (s <= big[f]) return
    big[f] = s
    out[f] = { at: vscale(vadd(vadd(A, B), C), 1 / 3), n: topo.normals[i], area: out[f].area }
  })
  samples.set(topo, out)
  return out
}

/** Qué distingue a una cara de otra de la misma pieza. */
interface FaceKind {
  flat: boolean
  /** Si es redonda, el menor y el mayor de sus radios; negativos si mira hacia el eje (un agujero). */
  radii: [number, number] | null
  fit?: RoundFit
  area: number
}
function kindsOf(topo: Topology): FaceKind[] {
  const flat = faceNormals(topo)
  /** Vértices de cada cara curva, cada uno con las normales de sus facetas. */
  const rows = Array.from({ length: topo.faceCount }, () => new Map<number, Vec3[]>())
  topo.tris.forEach((t, i) => {
    const f = topo.triFace[i]
    if (flat[f]) return
    for (const v of t) {
      const seen = rows[f].get(v) ?? []
      if (!seen.some((n) => vdot(n, topo.normals[i]) > 1 - 1e-6)) seen.push(topo.normals[i])
      rows[f].set(v, seen)
    }
  })
  return sampled(topo).map(({ area }, f): FaceKind => {
    if (flat[f]) return { flat: true, radii: null, area }
    const p = [...rows[f].keys()].map((v) => topo.verts[v])
    const facets = [...rows[f].values()]
    // El promedio de sus facetas es la normal de la superficie en ese punto.
    const n = facets.map((ns) => vnorm(ns.reduce(vadd, [0, 0, 0])))
    const fit = fitCylinder(p, facets.flat()) ?? fitRound(p, n)
    if (!fit) return { flat: false, radii: null, area }
    const rho = p.map((q) => (fit.sphere ? vdist(q, fit.at) : rhoOf(q, fit.at, fit.axis)))
    const out = p.reduce((s, q, i) => s + vdot(vsub(q, fit.at), n[i]) - vdot(vsub(q, fit.at), fit.axis) * vdot(fit.axis, n[i]), 0)
    const way = out < 0 ? -1 : 1
    return { flat: false, radii: [way * Math.min(...rho), way * Math.max(...rho)], fit, area }
  })
}
const near = (a: number, b: number): boolean => Math.abs(a - b) <= 1e-2 * Math.max(Math.abs(a), Math.abs(b))

/** Alrededor de qué giran unas caras: lo que diga la redonda más grande. Sin caras, la pieza entera, si es sobre todo redonda. */
export function roundOf(topo: Topology, faces?: ReadonlySet<number>): Round | undefined {
  const all = kindsOf(topo).filter((_, f) => !faces || faces.has(f))
  const [big] = all.filter((k) => k.fit).sort((a, b) => b.area - a.area)
  if (!big || (!faces && big.area < 0.3 * all.reduce((s, k) => s + k.area, 0))) return undefined
  return { at: big.fit!.at, axis: big.fit!.axis, sphere: big.fit!.sphere, radius: Math.abs(big.radii![1]) }
}

/** Una forma de nombrar caras sin verlas: hacia dónde miran, qué son o un punto sobre una. */
export type FaceFilter = 'flat' | 'round' | 'holes' | '+X' | '-X' | '+Y' | '-Y' | '+Z' | '-Z' | Vec3
export function facesThat(topo: Topology, want: FaceFilter): number[] {
  if (Array.isArray(want)) {
    const d = topo.tris.map((t) => pointTriangleDistance(want, ...(t.map((k) => topo.verts[k]) as [Vec3, Vec3, Vec3])))
    const best = d.reduce((b, v, i) => (v < d[b] ? i : b), 0)
    return d[best] <= LOOSE * topo.diag ? [topo.triFace[best]] : []
  }
  const axis = 'XYZ'.indexOf(want[1])
  if (want.length === 2) return faceNormals(topo).flatMap((n, f) => (n && n[axis] * (want[0] === '-' ? -1 : 1) > 0.9999 ? [f] : []))
  return kindsOf(topo).flatMap((k, f) => ((want === 'flat' ? k.flat : want === 'round' ? !k.flat : !!k.radii && k.radii[1] < 0) ? [f] : []))
}
/** Los puntos de unas caras, para elegirlas. */
export const picksOf = (topo: Topology, faces: Iterable<number>): FacePick[] => {
  const at = facePoints(topo)
  return [...faces].map((f) => at[f])
}

/** Las caras que se parecen a alguna de `like`: planas del mismo tamaño, o curvas con los mismos radios (los agujeros iguales). */
export function similarFaces(topo: Topology, like: Iterable<number>): number[] {
  const all = kindsOf(topo)
  const want = [...like].filter((f) => f >= 0).map((f) => all[f])
  const same = ({ flat, radii, area }: FaceKind, b: FaceKind): boolean => flat === b.flat && !radii === !b.radii && (radii ? radii.every((r, i) => near(r, b.radii![i])) : near(area, b.area))
  return all.flatMap((k, f) => (want.some((w) => same(w, k)) ? [f] : []))
}

/**
 * Lo que `own` dice de cada cara de un sólido, como se ve ahora: manda lo puesto más arriba en el historial. `whole`: lo que un
 * nodo dice de todas las suyas; una cara no lo tiene en cuenta si hay algo dicho de ella.
 */
function resolved<T>(root: SolidProps, own: (l: FaceLook) => T | undefined, whole?: (n: SolidProps) => T | undefined): Map<number, T> {
  const out = new Map<number, T>()
  const topo = hasLooks(root) && solidTopology(root)
  if (!topo) return out
  const visit = (node: SolidProps, tool: boolean, pass: 'own' | 'whole'): void => {
    const all = pass === 'whole' ? whole!(node) : undefined
    if (all !== undefined || (pass === 'own' && node.looks?.length)) paint(node, tool, all)
    solidInputs(node).forEach((c, i) => visit(c, tool || ('operands' in node && node.op === 'SUBTRACT' && i > 0), pass))
  }
  const paint = (node: SolidProps, tool: boolean, all: T | undefined): void => {
    if (out.size === topo.faceCount) return
    const mine = node === root ? topo : solidTopology(node)
    if (!mine) return
    const looks = new Map<number, T>()
    if (all !== undefined) for (let f = 0; f < mine.faceCount; f++) looks.set(f, all)
    else for (const l of node.looks!) {
      const v = own(l)
      const f = v === undefined ? -1 : faceAt(mine, l.at, outward(l))
      if (f >= 0) looks.set(f, v!)
    }
    if (mine === topo) {
      for (const [f, m] of looks) if (!out.has(f)) out.set(f, m)
      return
    }
    const look = paintedAt(mine, looks)
    // Lo que se cortó con una herramienta muestra la cara de la herramienta, del revés.
    facePoints(topo).forEach(({ at, n }, f) => {
      if (out.has(f)) return
      const m = look(at, tool ? vscale(n, -1) : n)
      if (m !== undefined) out.set(f, m)
    })
  }
  visit(root, false, 'own')
  if (whole) visit(root, false, 'whole')
  return out
}

/** El material de cada cara pintada de un sólido: por número de cara de su topología. */
export function faceMaterials(root: SolidProps): Map<number, string> {
  const out = resolved(root, (l) => l.material)
  for (const [f, m] of out) if (!m) out.delete(f)
  return out
}
/** El mapeo de cada cara que tiene uno, suyo o de la pieza de la que sale. */
export const faceMappings = (root: SolidProps): Map<number, Mapping> => resolved(root, (l) => l.mapping, (n) => n.mapping)
/** Sólo el de las caras que tienen uno suyo. */
export const ownFaceMappings = (root: SolidProps): Map<number, Mapping> => resolved(root, (l) => l.mapping)

/** Los ids de los materiales de las caras de un sólido, estén a la vista o no. */
export function lookIds(p: SolidProps): Set<string> {
  const out = new Set<string>()
  const visit = (n: SolidProps): void => {
    for (const l of n.looks ?? []) if (l.material) out.add(l.material)
    solidInputs(n).forEach(visit)
  }
  visit(p)
  return out
}

/** Rehace lo dicho de unas caras. Lo de más abajo en el historial queda como está: si se apaga una operación, vuelve. */
function relook(root: SolidProps, topo: Topology, faces: ReadonlySet<number>, change: (f: number, was: Partial<FaceLook>) => Pick<FaceLook, 'material' | 'mapping'>): { kept: FaceLook[]; made: Map<number, FaceLook> } {
  const at = facePoints(topo)
  const mine = new Map<number, FaceLook>()
  const kept: FaceLook[] = []
  for (const l of root.looks ?? []) {
    const f = faceAt(topo, l.at, outward(l))
    if (!faces.has(f)) kept.push(l)
    else if (!mine.has(f)) mine.set(f, l)
  }
  const made = new Map([...faces].map((f) => {
    const { material, mapping } = change(f, mine.get(f) ?? {})
    return [f, { at: at[f].at, out: vadd(at[f].at, at[f].n), material, ...(mapping ? { mapping } : {}) }]
  }))
  return { kept, made }
}
const facesAt = (topo: Topology, picks: readonly FacePick[]): Set<number> => new Set(picks.map((p) => faceAt(topo, p.at, p.n)).filter((f) => f >= 0))

/** Pinta unas caras (`null`: vuelven al material de la pieza). Devuelve el árbol nuevo; el mismo si no cambió nada. */
export function paintFaces(root: SolidProps, picks: readonly FacePick[], material: string | null): SolidProps {
  const topo = solidTopology(root)
  if (!topo) return root
  const faces = facesAt(topo, picks)
  const now = faceMaterials(root)
  if (![...faces].some((f) => (now.get(f) ?? null) !== material)) return root
  const { kept, made } = relook(root, topo, faces, (_, was) => ({ material: material ?? '', mapping: was.mapping }))
  if (material) return tidy({ ...root, looks: [...kept, ...made.values()] })
  // Sin nada pintado abajo, la cara ya es la de la pieza.
  const below = faceMaterials(tidy({ ...root, looks: kept }))
  return tidy({ ...root, looks: [...kept, ...[...made].flatMap(([f, l]) => (l.mapping || below.has(f) ? [l] : []))] })
}

/** Pone el mapeo de unas caras (`null`: como en la pieza). Devuelve el árbol nuevo; el mismo si no cambió nada. */
export function mapFaces(root: SolidProps, picks: readonly FacePick[], mapping: Mapping | null): SolidProps {
  const topo = solidTopology(root)
  if (!topo) return root
  const faces = facesAt(topo, picks)
  const now = ownFaceMappings(root)
  if (![...faces].some((f) => JSON.stringify(now.get(f) ?? null) !== JSON.stringify(mapping))) return root
  const paint = faceMaterials(root)
  const { kept, made } = relook(root, topo, faces, (f, was) => ({ material: was.material ?? paint.get(f) ?? '', ...(mapping ? { mapping } : {}) }))
  if (mapping) return tidy({ ...root, looks: [...kept, ...made.values()] })
  const bare = tidy({ ...root, looks: kept })
  const [under, below] = [faceMaterials(bare), ownFaceMappings(bare)]
  return tidy({
    ...root,
    // Si más abajo hay otro mapeo, se tapa con el automático.
    looks: [...kept, ...[...made].flatMap(([f, l]) => (below.has(f) ? [{ ...l, mapping: root.mapping ?? AUTO }] : (under.get(f) ?? '') !== l.material ? [l] : []))],
  })
}

/** El árbol con la lista de cada nodo pasada por `keep`; el mismo objeto si nada cambió. */
function relist(p: SolidProps, keep: (l: FaceLook) => FaceLook[]): SolidProps {
  const looks = p.looks?.flatMap(keep)
  const own = looks && (looks.length !== p.looks!.length || looks.some((l, i) => l !== p.looks![i]))
  const next = own ? tidy({ ...p, looks }) : p
  if ('operands' in next) {
    const operands = next.operands.map((o) => relist(o, keep))
    return operands.some((o, i) => o !== next.operands[i]) ? ({ ...next, operands } as SolidProps) : next
  }
  if (!('solid' in next) || !next.solid) return next
  const solid = relist(next.solid, keep)
  return solid === next.solid ? next : ({ ...next, solid } as SolidProps)
}
/** El árbol sin materiales por cara; el mapeo queda. */
export const withoutFaceMaterials = (p: SolidProps): SolidProps => relist(p, (l) => (!l.material ? [l] : l.mapping ? [{ ...l, material: '' }] : []))
/** El árbol sin mapeos por cara; los materiales quedan. */
export const withoutFaceMappings = (p: SolidProps): SolidProps =>
  relist(p, (l) => {
    if (!l.mapping) return [l]
    const { mapping: _was, ...rest } = l
    void _was
    return l.material ? [rest] : []
  })
/** El mapeo de la pieza entera: el suyo o el del cuerpo del que salió. */
export function bodyMapping(p: SolidProps): Mapping | undefined {
  if (p.mapping) return p.mapping
  const [body] = solidInputs(p)
  return body && bodyMapping(body)
}

/** Un nodo sin caras pintadas no lleva la lista. */
function tidy(p: SolidProps): SolidProps {
  if (p.looks && !p.looks.length) delete p.looks
  return p
}

/** Cambia (en el lugar) los materiales de las caras de un árbol; uno sin lugar en `to` se quita. */
export function remapLooks(p: SolidProps, to: (id: string) => string | undefined): void {
  if (p.looks) {
    const kept = p.looks.flatMap((l) => {
      const material = l.material && to(l.material)
      return material !== undefined ? [{ ...l, material }] : l.mapping ? [{ ...l, material: '' }] : []
    })
    if (kept.length) p.looks = kept
    else delete p.looks
  }
  for (const c of solidInputs(p)) remapLooks(c, to)
}

/**
 * Las caras pintadas de un nodo que cambió de medidas, sobre el nodo nuevo: la cara con la misma forma y orientación más cerca de
 * donde estaba. `moved`: lo que cambió adentro, para seguir a un agujero que se corrió. Una que ya no está se conserva: si el
 * cambio se deshace, vuelve.
 */
export function followLooks(was: SolidProps, now: SolidProps, moved?: { was: SolidProps; now: SolidProps }): void {
  if (!now.looks?.length && !now.mapping) return
  const [from, to] = [solidTopology(was), solidTopology(now)]
  if (!from || !to || from === to) return
  // El lugar de la textura se estira con la pieza.
  if (now.mapping) now.mapping = movedMapping(now.mapping, boxMap(from, to))
  if (!now.looks?.length) return
  const [inFrom, inTo] = moved ? [solidTopology(moved.was), solidTopology(moved.now)] : [null, null]
  now.looks = now.looks.map((l) => {
    const n = outward(l)
    const old = faceAt(from, l.at, n)
    if (old < 0) return l
    const inside = inFrom && inTo && (faceAt(inFrom, l.at, n) >= 0 || faceAt(inFrom, l.at, vscale(n, -1)) >= 0)
    const follow = inside ? boxMap(inFrom, inTo) : boxMap(from, to)
    const guesses = inside ? [follow(l.at)] : [l.at, follow(l.at)]
    const flat = faceNormals(from)[old]
    for (const p of guesses) {
      const hit = nearestLike(to, p, n, !!flat, p === l.at ? to.diag * LOOSE : Infinity)
      if (hit) return { ...l, ...hit, ...(l.mapping ? { mapping: movedMapping(l.mapping, follow) } : {}) }
    }
    return l
  })
}

/** El punto más cercano de una cara con la misma forma (plana o curva) y orientación. */
function nearestLike(topo: Topology, p: Vec3, n: Vec3, flat: boolean, tol: number): Pick<FaceLook, 'at' | 'out'> | null {
  const normals = faceNormals(topo)
  let [best, dist] = [-1, tol]
  for (let i = 0; i < topo.tris.length; i++) {
    if (!!normals[topo.triFace[i]] !== flat || vdot(topo.normals[i], n) < FACING) continue
    const [A, B, C] = topo.tris[i].map((k) => topo.verts[k])
    const d = pointTriangleDistance(p, A, B, C)
    if (d < dist) [best, dist] = [i, d]
  }
  if (best < 0) return null
  const [A, B, C] = topo.tris[best].map((k) => topo.verts[k])
  // Adentro del triángulo: sobre el borde, la cara de al lado está igual de cerca.
  const c = vscale(vadd(vadd(A, B), C), 1 / 3)
  return { at: c, out: vadd(c, topo.normals[best]) }
}
