import type { DocumentModel } from '../core/document/DocumentModel'
import type { EdgeRef, Entity, SolidProps } from '../core/document/types'
import type { Vec3 } from '../core/math'
import { selectableEntities } from '../core/commands/selectionSets'
import { fitArc } from '../core/editing/solid'
import { edgeLength, edgeMidpoint, faceNormals, nearestEdge, solidTopology, type Topology, type TopoEdge } from '../core/editing/topology'
import { getParam, nodeAt, paramError, solidNodes, splitParamPath } from '../core/editing/solidParams'
import { solidThreads } from '../core/thread/geometry'
import { box3, n, p3 } from './describe'

/**
 * Geometría paramétrica para el agente: `describe_object` de un sólido como su historial (una línea por
 * nodo, con la ruta que usa `set_params`), `pick_edges` con referencias estables y la validación de `set_params`. Se
 * describe por parámetros, nunca por vértices: es lo que baja los tokens de un turno de edición.
 */

type Solid = Extract<Entity, { type: 'SOLID3D' }>

/** Nodos que se listan como mucho (un árbol más grande se corta con un aviso). */
export const MAX_NODES = 60
/** Ítems de un perfil que se listan; más largo, se resume (cantidad y caja). */
const MAX_PROFILE = 24

const vecEq = (a: Vec3 | undefined, b: Vec3): boolean => !a || a.every((x, k) => Math.abs(x - b[k]) < 1e-9)
const Z: Vec3 = [0, 0, 1]
/** `key=x,y,z` sólo si no es el valor por defecto (los ejes +Z no se escriben). */
const optVec = (key: string, v: Vec3 | undefined, dflt: Vec3): string[] => (vecEq(v, dflt) ? [] : [`${key}=${p3(v as Vec3)}`])
const deg = (rad: number): string => n((rad * 180) / Math.PI)

/** Caja de una lista de puntos, en texto. */
function boxText(pts: number[][]): string {
  const dims = pts[0]?.length ?? 0
  const lo = Array.from({ length: dims }, (_, k) => Math.min(...pts.map((q) => q[k])))
  const hi = Array.from({ length: dims }, (_, k) => Math.max(...pts.map((q) => q[k])))
  return `${lo.map(n).join(',')}..${hi.map(n).join(',')}`
}

/**
 * Perfil de una extrusión: sus vértices y, en vez de los puntos de cada arco teselado, `arc rR`. En un plano de z fija
 * van x,y y la z una vez. Largo: cantidad de puntos y caja.
 */
export function profileText(pts: Vec3[], arcs: Array<[number, number]> = []): string {
  if (!pts.length) return 'profile=empty'
  const flat = pts.every((q) => Math.abs(q[2] - pts[0][2]) < 1e-9)
  const P = (q: Vec3): string => (flat ? `${n(q[0])},${n(q[1])}` : p3(q))
  const ends = new Map(arcs.map(([i, j]) => [i, j]))
  const items: string[] = []
  for (let i = 0; i < pts.length; ) {
    items.push(P(pts[i]))
    const j = ends.get(i)
    if (j === undefined || j <= i + 1) {
      i++
      continue
    }
    const a = fitArc([...pts.slice(i, j), pts[j % pts.length]], false)
    items.push(a ? `arc r${n(a.radius)}` : 'arc')
    i = j
  }
  const z = flat ? ` at z=${n(pts[0][2])}` : ''
  if (items.length > MAX_PROFILE) return `profile=${pts.length} points${arcs.length ? `, ${arcs.length} arcs` : ''}, box ${boxText(flat ? pts.map((q) => [q[0], q[1]]) : pts)}${z}`
  return `profile=${items.join(' ')}${z}`
}

/** Perfil de pares (radio/altura de REVOLVE, x/y de SWEEP): los pares o, si es largo, cantidad y rango. */
function pairsText(key: string, pairs: Array<[number, number]>): string {
  if (pairs.length > MAX_PROFILE) return `${key}=${pairs.length} points, range ${boxText(pairs)}`
  return `${key}=${pairs.map(([a, b]) => `${n(a)},${n(b)}`).join(' ')}`
}

const length = (path: Vec3[]): number => path.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - path[i][0], q[1] - path[i][1], q[2] - path[i][2]), 0)

/** Normal de una cara en texto: `+Z` si va por un eje, si no sus componentes; `curved` si la cara no es plana. */
export function normalText(v: Vec3 | null): string {
  if (!v) return 'curved'
  const k = v.findIndex((x) => Math.abs(x) > 0.9999)
  return k >= 0 ? `${v[k] > 0 ? '+' : '-'}${'XYZ'[k]}` : v.map(n).join(',')
}

/** Radio y centro de una arista circular (si su malla lo es). */
function circleOf(e: TopoEdge): { radius: number; center: Vec3 } | null {
  return e.kind === 'circle' ? fitArc(e.pts, true, (v) => v, true) : null
}

/** Una arista de un empalme o chaflán: tipo y punto de referencia; `lost` si ya no toca ninguna arista del sólido. */
function refText(topo: Topology | null, ref: EdgeRef): string {
  if (!topo) return `@${p3(ref.at)}`
  const hit = nearestEdge(topo, ref.at, Math.max(topo.diag * 1e-3, 1e-6))
  return `${hit ? topo.edges[hit.edge].kind : 'lost'}@${p3(ref.at)}`
}

/** Sólido importado (exacto): caja y caras, nunca vértices. */
function brepText(e: Solid): string {
  const [lo, hi] = box3(e)
  const topo = solidTopology(e.props)
  if (!topo || !topo.faceCount) return `imported box=${p3(lo)}..${p3(hi)} (faces not evaluated yet)`
  const normals = faceNormals(topo)
  const planar = normals.filter(Boolean).length
  const byAxis = new Map<string, number>()
  for (const v of normals) if (v) byAxis.set(normalText(v), (byAxis.get(normalText(v)) ?? 0) + 1)
  const axes = [...byAxis].filter(([k]) => k.length === 2).map(([k, c]) => `${k}:${c}`)
  return `imported box=${p3(lo)}..${p3(hi)} faces=${topo.faceCount} (${planar} planar${axes.length ? ` [${axes.join(' ')}]` : ''}, ${topo.faceCount - planar} curved) edges=${topo.edges.length}`
}

/** Parámetros de un nodo, en la forma `clave=valor` que usa `set_params` (los vectores como x,y,z). */
function nodeParams(p: SolidProps, e: Solid): string[] {
  switch (p.op) {
    case 'BOX':
      return [`origin=${p3(p.origin)}`, `width=${n(p.width)}`, `depth=${n(p.depth)}`, `height=${n(p.height)}`, ...(p.basis ? [`axes=${p3(p.basis.x)};${p3(p.basis.y)}`] : [])]
    case 'CYLINDER':
      return [`base=${p3(p.base)}`, `radius=${n(p.radius)}`, `height=${n(p.height)}`, ...optVec('axis', p.axis, Z)]
    case 'CONE':
      return [`base=${p3(p.base)}`, `radius=${n(p.radius)}`, ...(p.radiusTop ? [`radiusTop=${n(p.radiusTop)}`] : []), `height=${n(p.height)}`, ...optVec('axis', p.axis, Z)]
    case 'SPHERE':
      return [`center=${p3(p.center)}`, `radius=${n(p.radius)}`]
    case 'PRISM':
      return [`center=${p3(p.center)}`, `radius=${n(p.radius)}`, `sides=${p.sides}`, `height=${n(p.height)}`, ...(p.rotation ? [`rotation=${deg(p.rotation)}`] : [])]
    case 'TORUS':
      return [`center=${p3(p.center)}`, `radius=${n(p.radius)}`, `tube=${n(p.tube)}`, ...optVec('axis', p.axis, Z)]
    case 'EXTRUDE':
      return [`height=${n(p.height)}`, ...optVec('axis', p.axis, Z), profileText(p.profile, p.arcs)]
    case 'REVOLVE':
      return [`base=${p3(p.base)}`, ...optVec('axis', p.axis, Z), `angle=${deg(p.angle ?? 2 * Math.PI)}`, pairsText('profile(r,h)', p.profile)]
    case 'SWEEP':
      return [pairsText('profile', p.profile), `path=${p.path.length} points length ${n(length(p.path))} from ${p3(p.path[0])} to ${p3(p.path[p.path.length - 1])}${p.smooth ? ' (spline)' : ''}`]
    case 'LOFT':
      return [`sections=${p.sections.length} of ${p.sections[0]?.length ?? 0} points`, `box=${boxText(p.sections.flat())}`]
    case 'SHELL':
      return [`thickness=${n(p.thickness)}`]
    case 'FILLETEDGE':
    case 'CHAMFEREDGE': {
      const topo = solidTopology(p.solid)
      const size = p.op === 'FILLETEDGE' ? [`radius=${n(p.radius)}`] : [`d1=${n(p.d1)}`, `d2=${n(p.d2)}`]
      return [...size, `edges=${p.edges.map((r) => refText(topo, r)).join(' ')}`]
    }
    case 'BREP':
      return [brepText(e)]
    default:
      return []
  }
}

/** Línea de un nodo: ruta (nada en la raíz), operación y parámetros. */
function nodeLine(e: Solid, path: string, node: SolidProps, depth: number): string {
  const head = path === '' ? node.op : `${path} ${node.op}`
  return `${'  '.repeat(depth)}${[head, ...nodeParams(node, e)].join(' ')}`
}

/**
 * `describe_object` de un sólido: encabezado (id, capa, caja) y su historial, un nodo por línea con su ruta. Las roscas
 * al final. Un árbol de más de `MAX_NODES` nodos se corta.
 */
export function describeSolid(e: Solid, layer: string): string {
  const [lo, hi] = box3(e)
  const nodes = solidNodes(e.props, MAX_NODES + 1)
  const lines = [`${e.id} SOLID3D layer ${layer} box ${p3(lo)}..${p3(hi)}`]
  for (const { path, node, depth } of nodes.slice(0, MAX_NODES)) lines.push(nodeLine(e, path, node, depth))
  if (nodes.length > MAX_NODES) lines.push(`… more nodes not shown (${solidNodes(e.props).length} in all)`)
  const th = solidThreads(e.props).map((t) => `${t.info.designation}${t.info.internal ? ' (hole)' : ''}`)
  if (th.length) lines.push(`threads ${th.join(', ')}`)
  return lines.join('\n')
}

/** Filtro de `pick_edges`. */
export interface EdgeFilter {
  kind?: 'line' | 'circle' | 'curve'
  /** Una de las caras de la arista es plana con esta normal hacia afuera (`+Z`, `-X`…). */
  face?: string
  convex?: boolean
  /** Arista recta paralela a un eje del mundo. */
  along?: 'X' | 'Y' | 'Z'
  /** Radio de una arista circular (±1 %). */
  radius?: number
  /** El punto de referencia cae en esta caja. */
  box?: { min: Vec3; max: Vec3 }
  limit?: number
}

const inBox = (p: Vec3, b: { min: Vec3; max: Vec3 }): boolean => p.every((x, k) => x >= Math.min(b.min[k], b.max[k]) - 1e-6 && x <= Math.max(b.min[k], b.max[k]) + 1e-6)

/** Dirección de una arista recta (unitaria). */
function lineDir(e: TopoEdge): Vec3 {
  const [a, b] = [e.pts[0], e.pts[e.pts.length - 1]]
  const d: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
  const l = Math.hypot(...d) || 1
  return [d[0] / l, d[1] / l, d[2] / l]
}

function matches(topo: Topology, e: TopoEdge, ref: Vec3, f: EdgeFilter): boolean {
  if (f.kind && e.kind !== f.kind) return false
  if (f.convex !== undefined && e.convex !== f.convex) return false
  const fn = faceNormals(topo)
  if (f.face && !e.faces.some((k) => normalText(fn[k]) === f.face!.toUpperCase())) return false
  if (f.along && (e.kind !== 'line' || Math.abs(lineDir(e)['XYZ'.indexOf(f.along.toUpperCase())]) < 0.9999)) return false
  if (f.radius !== undefined) {
    const c = circleOf(e)
    if (!c || Math.abs(c.radius - f.radius) > Math.max(0.01 * f.radius, 1e-6)) return false
  }
  return !f.box || inBox(ref, f.box)
}

/** ` along X` si una arista recta va por un eje del mundo. */
function alongText(e: TopoEdge): string {
  const d = normalText(lineDir(e))
  return d.length === 2 ? ` along ${d.slice(1)}` : ''
}

/** Una arista para el agente: referencia, tipo, medida y caras. */
function edgeLine(topo: Topology, e: TopoEdge, ref: Vec3): string {
  const fn = faceNormals(topo)
  const c = circleOf(e)
  const what = c ? `circle r${n(c.radius)} center ${p3(c.center)}` : `${e.kind} len ${n(edgeLength(e))}${e.kind === 'line' ? alongText(e) : ''}`
  return `${p3(ref)} ${what} faces ${normalText(fn[e.faces[0]])}|${normalText(fn[e.faces[1]])}${e.convex ? '' : ' concave'}`
}

const PICK_LIMIT = 30

/**
 * `pick_edges`: aristas de un sólido que cumplen el filtro, cada una con su referencia estable (el punto medio, el
 * mismo que guarda FILLETEDGE/CHAMFEREDGE y que se teclea al elegir la arista). Los índices de la malla cambian en cada
 * evaluación; el punto, no.
 */
export function pickEdges(doc: DocumentModel, id: string, f: EdgeFilter = {}): { text: string; isError?: boolean } {
  const e = doc.getEntity(id)
  if (!e) return { text: `${id}: not found.`, isError: true }
  if (e.type !== 'SOLID3D') return { text: `${id} is a ${e.type}, not a 3D solid.`, isError: true }
  const topo = solidTopology(e.props)
  if (!topo || !topo.edges.length) return { text: `${id}: its edges are not available yet (the solid is still being evaluated). Try again.`, isError: true }
  const found = topo.edges.map((edge) => ({ edge, ref: edgeMidpoint(edge) })).filter(({ edge, ref }) => matches(topo, edge, ref, f))
  const limit = Math.max(1, Math.min(200, Math.round(f.limit ?? PICK_LIMIT)))
  const head = `${found.length} of ${topo.edges.length} edges match${found.length > limit ? ` (first ${limit} shown)` : ''}. Each line starts with the edge's reference point (world coordinates): type it at FILLETEDGE/CHAMFEREDGE "Select an edge".`
  return { text: [head, ...found.slice(0, limit).map(({ edge, ref }) => edgeLine(topo, edge, ref))].join('\n') }
}

/** Lote de comandos que corre `set_params` (lo que se aprueba, se previsualiza y queda en TRACEBACK). */
export const paramScript = (id: string, path: string, value: number): string => `SOLIDPARAM ${id} ${path.trim()} ${value}`

/** Por qué no se puede correr `set_params` con estos argumentos; null si se puede. */
export function paramProblem(doc: DocumentModel, id: string, path: string, value: unknown): string | null {
  const e = doc.getEntity(id)
  if (!e) return `${id}: not found.`
  if (e.type !== 'SOLID3D') return `${id} is a ${e.type}, not a 3D solid: set_params only changes solids (use run_commands for the rest).`
  if (!selectableEntities(doc).some((x) => x.id === id)) return `${id} is on a locked layer or hidden: it cannot be changed.`
  if (!/^[\w.]+$/.test(path.trim())) return `"${path}" is not a parameter path (like "0.1.radius").`
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'value must be a finite number.'
  return paramError(e.props, path, value)
}

/** Lo que devuelve `set_params`: el valor anterior y el nuevo, y el nodo cambiado tal como queda. */
export function paramResult(e: Solid, path: string, before: number | null): string {
  const { node } = splitParamPath(path)
  const now = nodeAt(e.props, node)
  const after = getParam(e.props, path)
  const head = `${path.trim()}: ${before === null ? '?' : n(before)} → ${after === null ? '?' : n(after)}.`
  return now ? `${head}\nNow: ${nodeLine(e, node, now, 0)}` : head
}
