import * as THREE from 'three'
import type { DocumentModel } from '../../core/document/DocumentModel'
import type { Entity, Layer, MeshProps } from '../../core/document/types'
import { expandEntities } from '../../core/editing/block'
import { unitToMm } from '../../core/layout/scale'
import { materialIdOf } from '../../core/materials/assign'
import { paramOf } from '../../core/materials/material'
import type { RenderSetup } from '../../core/render/setup'
import { MATERIAL_DEFAULTS, type MaterialDef } from '../../core/materials/types'
import { brepDisplay } from '../../core/document/brepStore'
import { brepTriangles } from '../brepRender'
import { brepKernelMesh, solidGeometry } from '../csg'
import { smoothShading } from '../smoothShading'
import type { P3 } from './camera'
import type { RawShape, RenderBounds, RenderPart, RenderScene, Shape } from './types'
import { finalSize, type Budget } from './budget'
import { defaultCamera, engineCamera } from './camera'
import type { Preparer } from './preparer'
import { makeShape } from './shape'

/** Ángulo hasta el que se suaviza una malla importada (no trae superficies). */
const MESH_SMOOTH_DEG = 35

/** Material de lo que no tiene uno: del color de su capa, un poco satinado. */
export function layerMaterial(color: string): MaterialDef {
  // El blanco del dibujo es el color de línea por defecto, no un material: puro quemaría la imagen.
  const c = /^#[0-9a-f]{6}$/i.test(color) ? color.toLowerCase() : '#ffffff'
  return { id: `layer:${c}`, name: 'By layer', color: c === '#ffffff' ? MATERIAL_DEFAULTS.color : c }
}

/** Triángulos de una geometría: con o sin índice, sin copiarla. */
interface Source {
  pos: ArrayLike<number>
  nor: ArrayLike<number>
  index: ArrayLike<number> | null
  /** De dónde salen las posiciones: una pieza lejos del origen no pierde precisión. */
  origin: P3
}

const HERE: P3 = [0, 0, 0]

/** `keep`: el objeto que vive mientras la forma no cambie, si hay uno. */
function sourceOf(e: Entity): (Source & { keep: object | null }) | null {
  if (e.type === 'SOLID3D' && e.props.op === 'BREP') {
    // Una pieza importada sola: la malla del modelo, sin pasar por el caché de los sólidos. Con miles de piezas su copia
    // suelta pesa más que el dibujo, y un celular no la soporta.
    const [kernel, display] = [brepKernelMesh(e.props), brepDisplay(e.props.ref)]
    if (kernel || display) {
      const [[x, y, z], m] = [e.props.box[0], e.props.m]
      const origin: P3 = m ? [0, 4, 8].map((r) => m[r] * x + m[r + 1] * y + m[r + 2] * z + m[r + 3]) as P3 : [x, y, z]
      const r = brepTriangles(e.props, origin, kernel, display)
      return { pos: r.pos, nor: r.nor, index: r.idx, origin, keep: null }
    }
  }
  const solid = e.type === 'SOLID3D' ? solidGeometry(e.props) : null
  let g = solid ?? (e.type === 'MESH3D' ? meshGeometry(e.props) : null)
  const keep = solid ?? (e.type === 'MESH3D' ? e.props : null)
  if (!g?.getAttribute('position')) return null
  if (!g.getAttribute('normal')) {
    g = g.getIndex() ? g.toNonIndexed() : g.clone()
    g.computeVertexNormals()
  }
  return { pos: g.getAttribute('position').array, nor: g.getAttribute('normal').array, index: g.getIndex()?.array ?? null, origin: HERE, keep }
}

function meshGeometry(p: MeshProps): THREE.BufferGeometry {
  const out: number[] = []
  for (const f of p.faces) for (let i = 1; i + 1 < f.length; i++) for (const k of [f[0], f[i], f[i + 1]]) out.push(...p.vertices[k])
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(out), 3))
  smoothShading(g, MESH_SMOOTH_DEG)
  return g
}

/** Los volúmenes visibles del modelo, con los bloques expandidos y el material que le toca a cada uno. */
export function visibleSolids(doc: DocumentModel): Entity[] {
  const off = new Set(doc.layers.filter((l) => !l.visible || l.frozen).map((l) => l.id))
  return expandEntities([...doc.modelEntities], doc.blocks, { skipLayers: off }).filter((e) => (e.type === 'SOLID3D' || e.type === 'MESH3D') && !off.has(e.layer))
}

function pickMaterial(e: Entity, layers: readonly Layer[], byId: ReadonlyMap<string, MaterialDef>): MaterialDef {
  const own = byId.get(materialIdOf(e, layers) ?? '')
  if (own) return own
  return layerMaterial(e.color?.startsWith('#') ? e.color : (layers.find((l) => l.id === e.layer)?.color ?? '#ffffff'))
}

/** Lo que hace falta saber de una forma antes de convertirla. */
interface Measure {
  /** Igual clave = igual forma. */
  key: string
  triangles: number
  /** Esquina mínima en el dibujo, y tamaño en metros. */
  corner: P3
  size: P3
}

interface RawPart extends Measure {
  id: string
  material: MaterialDef
  /** Sus triángulos sueltos, recién cuando se van a usar: en un dibujo grande, todos juntos no entran en un celular. */
  raw(): RawShape
}

/** Las geometrías de los sólidos se comparten y no cambian: lo ya medido sirve hasta que se vayan. */
const measured = new WeakMap<object, Map<number, Measure>>()

function measure({ pos, index, origin: o }: Source, k: number): Measure {
  const lo: P3 = [Infinity, Infinity, Infinity]
  const hi: P3 = [-Infinity, -Infinity, -Infinity]
  const n = index ? index.length : pos.length / 3
  for (let i = 0; i < n; i++) {
    const v = 3 * (index ? index[i] : i)
    for (let a = 0; a < 3; a++) {
      if (pos[v + a] < lo[a]) lo[a] = pos[v + a]
      if (pos[v + a] > hi[a]) hi[a] = pos[v + a]
    }
  }
  let [h1, h2] = [2166136261, n]
  for (let i = 0; i < n; i++) {
    const v = 3 * (index ? index[i] : i)
    for (let a = 0; a < 3; a++) {
      const q = Math.round((pos[v + a] - lo[a]) * k * 1e5)
      h1 = Math.imul(h1 ^ q, 16777619)
      h2 = Math.imul(h2 + q, 2654435761) ^ (h2 >>> 13)
    }
  }
  return { key: `${n}|${h1 >>> 0}|${h2 >>> 0}`, triangles: n / 3, corner: [o[0] + lo[0], o[1] + hi[1], o[2] + lo[2]], size: [(hi[0] - lo[0]) * k, (hi[2] - lo[2]) * k, (hi[1] - lo[1]) * k] }
}

/** Triángulos de una pieza en metros, con Y hacia arriba y desde su esquina: así las piezas iguales dan lo mismo. */
function localShape({ pos, nor, index, origin }: Source, m: Measure, k: number): RawShape {
  const [cx, cy, cz] = m.corner.map((v, a) => v - origin[a])
  const n = index ? index.length : pos.length / 3
  const position = new Float32Array(3 * n)
  const normal = new Float32Array(3 * n)
  // El dibujo tiene Z hacia arriba; los motores, Y.
  for (let i = 0; i < n; i++) {
    const v = 3 * (index ? index[i] : i)
    position[3 * i] = (pos[v] - cx) * k
    position[3 * i + 1] = (pos[v + 2] - cz) * k
    position[3 * i + 2] = (cy - pos[v + 1]) * k
    const l = Math.hypot(nor[v], nor[v + 1], nor[v + 2]) || 1
    normal[3 * i] = nor[v] / l
    normal[3 * i + 1] = nor[v + 2] / l
    normal[3 * i + 2] = -nor[v + 1] / l
  }
  return { position, normal }
}

function rawPart(e: Entity, material: MaterialDef, k: number): RawPart | null {
  const known = e.type === 'MESH3D' ? measured.get(e.props)?.get(k) : undefined
  const source = known ? null : sourceOf(e)
  if (!known && !source?.pos.length) return null
  const m = known ?? (source!.keep && measured.get(source!.keep)?.get(k)) ?? measure(source!, k)
  if (source?.keep) measured.set(source.keep, new Map([[k, m]]))
  // La geometría se vuelve a pedir: guardarla acá sería tener el modelo entero dos veces.
  return { ...m, id: e.id, material, raw: () => localShape(sourceOf(e)!, m, k) }
}

interface Layout {
  bounds: RenderBounds
  origin: P3
  /** Lugar de cada pieza en la escena. */
  offsets: P3[]
}

/** Lo que ocupa la escena, en el dibujo. */
export interface SceneSpace {
  min: P3
  max: P3
}

function spaceOf(parts: readonly RawPart[], k: number): SceneSpace {
  const lo: P3 = [Infinity, Infinity, Infinity]
  const hi: P3 = [-Infinity, -Infinity, -Infinity]
  for (const p of parts) {
    const far: P3 = [p.corner[0] + p.size[0] / k, p.corner[1] - p.size[2] / k, p.corner[2] + p.size[1] / k]
    for (let a = 0; a < 3; a++) {
      lo[a] = Math.min(lo[a], p.corner[a], far[a])
      hi[a] = Math.max(hi[a], p.corner[a], far[a])
    }
  }
  return { min: lo, max: hi }
}

/** Lo que ocupa el dibujo como está ahora; null si no hay nada para renderizar. */
export function sceneSpace(doc: DocumentModel): SceneSpace | null {
  const k = unitToMm(doc.units) / 1000
  const parts = visibleSolids(doc).flatMap((e) => rawPart(e, layerMaterial('#ffffff'), k) ?? [])
  return parts.length ? spaceOf(parts, k) : null
}

/** Centro en planta y base en el piso: cerca del origen no se pierde precisión y la pieza se apoya sola. `space`: lugar fijo, para que en una animación no se corran el piso ni la luz. */
function arrange(parts: readonly RawPart[], k: number, space?: SceneSpace): Layout {
  if (!parts.length && !space) return { bounds: { min: [-0.5, 0, -0.5], max: [0.5, 1, 0.5] }, origin: [0, 0, 0], offsets: [] }
  const { min: lo, max: hi } = space ?? spaceOf(parts, k)
  const origin: P3 = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, lo[2]]
  const half: P3 = [((hi[0] - lo[0]) / 2) * k, (hi[2] - lo[2]) * k, ((hi[1] - lo[1]) / 2) * k]
  return {
    origin,
    bounds: { min: [-half[0], 0, -half[2]], max: half },
    offsets: parts.map((p) => [(p.corner[0] - origin[0]) * k, (p.corner[2] - origin[2]) * k, -(p.corner[1] - origin[1]) * k]),
  }
}

const assemble = (doc: DocumentModel, raws: readonly RawPart[], l: Layout, k: number, shapes: readonly Shape[]): RenderScene => ({
  parts: raws.map((r, i) => ({ id: r.id, material: r.material.id, shape: shapes[i], offset: l.offsets[i], size: r.size })),
  materials: new Map(raws.map((r) => [r.material.id, doc.materials.find((m) => m.id === r.material.id) ?? r.material])),
  images: new Map(),
  bounds: l.bounds,
  metersPerUnit: k,
  origin: l.origin,
})

/** El dibujo listo para un motor, de una vez y con todos los filos (para pruebas y escenas chicas). `edgeWidth` en mm. */
export function buildScene(doc: DocumentModel, edgeWidth = 0): RenderScene {
  const byId = new Map(doc.materials.map((m) => [m.id, m]))
  const k = unitToMm(doc.units) / 1000
  const raws = visibleSolids(doc).flatMap((e) => rawPart(e, pickMaterial(e, doc.layers, byId), k) ?? [])
  return assemble(doc, raws, arrange(raws, k), k, raws.map((r) => makeShape(r.raw(), { edge: edgeWidth / 1000, projection: paramOf(r.material, 'mapProjection') })))
}

export interface PrepareOptions {
  budget: Budget
  preparer: Preparer
  /** De 0 a 1. */
  progress(done: number): void
  /** ¿Ya no hace falta? (cambió el dibujo o se cerró la vista) */
  stale(): boolean
  /** Seguir aunque la escena sea demasiado grande para el equipo. */
  force: boolean
  /** La escena de un cuadro de una animación, en vez de la del dibujo, y el lugar que ocupa en todos. */
  setup?: RenderSetup
  space?: SceneSpace
  /** ¿El motor guarda una sola vez las piezas iguales? */
  shared?: boolean
}

/** Demasiados triángulos para este equipo: se avisa antes de empezar. */
export class SceneTooBig extends Error {
  constructor(readonly triangles: number) {
    super('scene too big')
  }
}

/** Un filo que ocupa menos que esto en la imagen no se ve. */
const MIN_EDGE_PX = 0.45
/** Cuánto puede correrse una superficie en la imagen al sacarle triángulos: nada que se llegue a ver. */
const ERROR_PX = 0.33
/** Si no entra en el equipo, hasta cuántas veces eso: en una pantalla de celular sigue siendo cosa de un píxel. */
const COARSEST = 4
/** Parte del dibujo que alcanza para estimar el total. */
const ENOUGH = 0.15
/** Piezas en camino a la vez: más no apura al worker y ocupa memoria. */
const IN_FLIGHT = 8
/** Tiempo seguido que se ocupa el hilo de la página, en ms. */
const SLICE_MS = 12
const breathe = (): Promise<void> => new Promise((r) => setTimeout(r, 0))

type Placed = Pick<RenderPart, 'offset' | 'size'>
type Frame = Pick<RenderScene, 'origin' | 'metersPerUnit' | 'bounds'>

/** Lo que mide un píxel de la imagen final sobre cada pieza, en metros. */
function pixelOn(parts: readonly Placed[], at: Frame, s: RenderSetup, budget: Budget): number[] {
  const aspect = s.width / s.height
  const cam = engineCamera(s.camera ?? defaultCamera(at, aspect), s, at, aspect)
  const high = Math.max(720, finalSize(s.width, s.height, budget)[1])
  const k = (2 * Math.tan((cam.fov * Math.PI) / 360)) / high
  return parts.map((p) => k * Math.max(1e-3, Math.hypot(...[0, 1, 2].map((a) => Math.max(p.offset[a] - cam.position[a], 0, cam.position[a] - p.offset[a] - p.size[a])))))
}

/** Cuánto se puede simplificar una pieza, en escalones: así un cambio chico de cámara no la rehace. */
const errorFor = (pixel: number, size: readonly number[], coarse: number): number => 2 ** Math.floor(Math.log2(Math.min(ERROR_PX * coarse * pixel, Math.hypot(...size) / 40 || 1)))

/** ¿Desde esta cámara hacen falta filos o detalle que la escena no tiene? */
export function needsDetail(scene: RenderScene, s: RenderSetup, budget: Budget): boolean {
  const d = scene.detail
  if (!d) return false
  return pixelOn(scene.parts, scene, s, budget).some(
    (px, i) => errorFor(px, scene.parts[i].size, d.coarse) * 2 < d.error[i] || (s.edgeWidth > 0 && s.edgeWidth / 1000 / px >= MIN_EDGE_PX && !d.soft.has(i) && !d.skipped.has(i)),
  )
}

/**
 * El dibujo listo para un motor, sin trabar la página: lo pesado va al worker, de a pocas piezas, y las iguales se
 * convierten una vez. Cada pieza lleva los triángulos que se notan desde la cámara, y filos redondeados si se ven.
 * null si dejó de hacer falta.
 */
export async function prepareScene(doc: DocumentModel, o: PrepareOptions): Promise<RenderScene | null> {
  const setup = o.setup ?? doc.renderSetup
  const byId = new Map(doc.materials.map((m) => [m.id, m]))
  const k = unitToMm(doc.units) / 1000
  const solids = visibleSolids(doc)
  const raws: RawPart[] = []
  let t = performance.now()
  for (let i = 0; i < solids.length; i++) {
    const r = rawPart(solids[i], pickMaterial(solids[i], doc.layers, byId), k)
    if (r) raws.push(r)
    if (performance.now() - t < SLICE_MS) continue
    o.progress((0.3 * i) / solids.length)
    await breathe()
    if (o.stale()) return null
    t = performance.now()
  }
  const layout = arrange(raws, k, o.space)
  const frame: Frame = { ...layout, metersPerUnit: k }
  const pixels = pixelOn(raws.map((r, i) => ({ offset: layout.offsets[i], size: r.size })), frame, setup, o.budget)
  const edge = setup.edgeWidth / 1000

  const source = raws.reduce((n, r) => n + r.triangles, 0)
  for (let coarse = 1; ; coarse *= 2) {
    const error = raws.map((r, i) => errorFor(pixels[i], r.size, coarse))
    const soft = new Set(edge > 0 ? raws.flatMap((_, i) => (edge / pixels[i] >= MIN_EDGE_PX ? [i] : [])) : [])
    const last = coarse >= COARSEST || o.force
    const count = (s: Shape): number => s.index.length / 3
    const shapes = new Array<Shape>(raws.length)
    const seen = new Set<Shape>()
    let [done, total, read] = [0, 0, 0]
    const room = o.budget.triangles + o.budget.softTriangles
    /** ¿No va a entrar? Con una parte ya convertida se sabe sin terminar. */
    const over = (): boolean => !last && (total > room || (read > ENOUGH * source && (total * source) / read > 1.3 * room))
    const make = async (i: number): Promise<void> => {
      const r = raws[i]
      const s = (shapes[i] = await o.preparer.shape(r.key, r.raw, { edge: soft.has(i) ? edge : 0, projection: paramOf(r.material, 'mapProjection'), error: error[i], limit: 5 * r.triangles + 1000 }))
      if (!o.shared || !seen.has(s)) total += count(s)
      seen.add(s)
      read += r.triangles
      o.progress(Math.min(0.9, 0.3 + (0.6 * ++done) / raws.length))
    }
    /** De a pocas, y sin seguir si ya no hace falta o ya se sabe que no entra. */
    const makeAll = async (list: Iterable<number>): Promise<void> => {
      const next = list[Symbol.iterator]()
      const lane = async (): Promise<void> => {
        for (let n = next.next(); !n.done && !over() && !o.stale(); n = next.next()) await make(n.value)
      }
      await Promise.all(Array.from({ length: IN_FLIGHT }, lane))
    }
    await makeAll(raws.keys())
    if (o.stale()) return null
    if (over()) continue
    // Los filos ceden lugar primero, empezando por los que menos se ven.
    const skipped = new Set<number>()
    let spare = o.budget.softTriangles - [...soft].reduce((n, i) => n + count(shapes[i]), 0)
    for (const i of [...soft].sort((a, b) => pixels[b] - pixels[a] || b - a)) {
      if (spare >= 0) break
      spare += count(shapes[i])
      soft.delete(i)
      skipped.add(i)
    }
    await makeAll(skipped)
    if (o.stale()) return null
    total = (o.shared ? [...new Set(shapes)] : shapes).reduce((n, s) => n + count(s), 0)
    if (total > o.budget.triangles && !o.force) {
      if (!last) continue
      throw new SceneTooBig(total)
    }
    o.preparer.keepShapes(new Set(shapes))
    return { ...assemble(doc, raws, layout, k, shapes), detail: { error, soft, skipped, coarse } }
  }
}

/** Un punto del dibujo en el espacio del render, y al revés. */
export const toRender = (s: Pick<RenderScene, 'origin' | 'metersPerUnit'>, p: readonly number[]): [number, number, number] => [
  (p[0] - s.origin[0]) * s.metersPerUnit,
  (p[2] - s.origin[2]) * s.metersPerUnit,
  -(p[1] - s.origin[1]) * s.metersPerUnit,
]
export const toDrawing = (s: Pick<RenderScene, 'origin' | 'metersPerUnit'>, p: readonly number[]): [number, number, number] => [
  p[0] / s.metersPerUnit + s.origin[0],
  -p[2] / s.metersPerUnit + s.origin[1],
  p[1] / s.metersPerUnit + s.origin[2],
]
