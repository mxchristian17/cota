import * as THREE from 'three'
import type { DocumentModel } from '../../core/document/DocumentModel'
import type { Entity, Layer, MeshProps } from '../../core/document/types'
import { expandEntities } from '../../core/editing/block'
import { unitToMm } from '../../core/layout/scale'
import { materialIdOf } from '../../core/materials/assign'
import { paramOf } from '../../core/materials/material'
import type { RenderSetup } from '../../core/render/setup'
import { MATERIAL_DEFAULTS, type MaterialDef } from '../../core/materials/types'
import { solidGeometry } from '../csg'
import { smoothShading } from '../smoothShading'
import type { P3 } from './camera'
import type { RawShape, RenderBounds, RenderPart, RenderScene, Shape } from './types'
import type { Budget } from './budget'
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

/** Triángulos sueltos (posición y normal) de un objeto, en coordenadas del dibujo; null si no es un volumen. */
function trianglesOf(e: Entity): { pos: ArrayLike<number>; nor: ArrayLike<number> } | null {
  if (e.type === 'SOLID3D') return loose(solidGeometry(e.props))
  if (e.type === 'MESH3D') return loose(meshGeometry(e.props))
  return null
}

function loose(g: THREE.BufferGeometry): { pos: ArrayLike<number>; nor: ArrayLike<number> } | null {
  if (!g.getAttribute('position')) return null
  const flat = g.getIndex() ? g.toNonIndexed() : g
  if (!flat.getAttribute('normal')) flat.computeVertexNormals()
  return { pos: flat.getAttribute('position').array, nor: flat.getAttribute('normal').array }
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

interface RawPart {
  id: string
  material: MaterialDef
  raw: RawShape
  /** Igual clave = igual forma. */
  key: string
  /** Esquina mínima en el dibujo, y tamaño en metros. */
  corner: P3
  size: P3
}

/** Las geometrías de los sólidos se comparten y no cambian: lo ya convertido sirve hasta que se vayan. */
const converted = new WeakMap<object, Map<number, Omit<RawPart, 'id' | 'material'>>>()

/** Triángulos de una pieza en metros, con Y hacia arriba y desde su esquina: así las piezas iguales dan lo mismo. */
function localShape(pos: ArrayLike<number>, nor: ArrayLike<number>, k: number): Omit<RawPart, 'id' | 'material'> {
  const lo: P3 = [Infinity, Infinity, Infinity]
  const hi: P3 = [-Infinity, -Infinity, -Infinity]
  const n = pos.length
  for (let i = 0; i < n; i++) {
    const a = i % 3
    if (pos[i] < lo[a]) lo[a] = pos[i]
    if (pos[i] > hi[a]) hi[a] = pos[i]
  }
  const position = new Float32Array(n)
  const normal = new Float32Array(n)
  let [h1, h2] = [2166136261, n]
  // El dibujo tiene Z hacia arriba; los motores, Y.
  for (let i = 0; i < n; i += 3) {
    position[i] = (pos[i] - lo[0]) * k
    position[i + 1] = (pos[i + 2] - lo[2]) * k
    position[i + 2] = (hi[1] - pos[i + 1]) * k
    const l = Math.hypot(nor[i], nor[i + 1], nor[i + 2]) || 1
    normal[i] = nor[i] / l
    normal[i + 1] = nor[i + 2] / l
    normal[i + 2] = -nor[i + 1] / l
    for (let c = 0; c < 3; c++) {
      const v = Math.round(position[i + c] * 1e5)
      h1 = Math.imul(h1 ^ v, 16777619)
      h2 = Math.imul(h2 + v, 2654435761) ^ (h2 >>> 13)
    }
  }
  return { raw: { position, normal }, key: `${n}|${h1 >>> 0}|${h2 >>> 0}`, corner: [lo[0], hi[1], lo[2]], size: [(hi[0] - lo[0]) * k, (hi[2] - lo[2]) * k, (hi[1] - lo[1]) * k] }
}

function rawPart(e: Entity, material: MaterialDef, k: number): RawPart | null {
  const source = e.type === 'SOLID3D' ? solidGeometry(e.props) : null
  const have = source && converted.get(source)?.get(k)
  if (have) return { id: e.id, material, ...have }
  const t = source ? loose(source) : trianglesOf(e)
  if (!t?.pos.length) return null
  const made = localShape(t.pos, t.nor, k)
  if (source) converted.set(source, new Map([[k, made]]))
  return { id: e.id, material, ...made }
}

interface Layout {
  bounds: RenderBounds
  origin: P3
  /** Lugar de cada pieza en la escena. */
  offsets: P3[]
}

/** Centro en planta y base en el piso: cerca del origen no se pierde precisión y la pieza se apoya sola. */
function arrange(parts: readonly RawPart[], k: number): Layout {
  if (!parts.length) return { bounds: { min: [-0.5, 0, -0.5], max: [0.5, 1, 0.5] }, origin: [0, 0, 0], offsets: [] }
  const lo: P3 = [Infinity, Infinity, Infinity]
  const hi: P3 = [-Infinity, -Infinity, -Infinity]
  for (const p of parts) {
    const far: P3 = [p.corner[0] + p.size[0] / k, p.corner[1] - p.size[2] / k, p.corner[2] + p.size[1] / k]
    for (let a = 0; a < 3; a++) {
      lo[a] = Math.min(lo[a], p.corner[a], far[a])
      hi[a] = Math.max(hi[a], p.corner[a], far[a])
    }
  }
  const origin: P3 = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, lo[2]]
  const half: P3 = [((hi[0] - lo[0]) / 2) * k, (hi[2] - lo[2]) * k, ((hi[1] - lo[1]) / 2) * k]
  return {
    origin,
    bounds: { min: [-half[0], 0, -half[2]], max: half },
    offsets: parts.map((p) => [(p.corner[0] - origin[0]) * k, (p.corner[2] - origin[2]) * k, -(p.corner[1] - origin[1]) * k]),
  }
}

const assemble = (doc: DocumentModel, raws: readonly RawPart[], l: Layout, k: number, shapes: readonly Shape[]): RenderScene => ({
  parts: raws.map((r, i) => ({ id: r.id, material: r.material.id, raw: r.raw, shape: shapes[i], offset: l.offsets[i], size: r.size })),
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
  return assemble(doc, raws, arrange(raws, k), k, raws.map((r) => makeShape(r.raw.position, r.raw.normal, { edge: edgeWidth / 1000, projection: paramOf(r.material, 'mapProjection') })))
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
}

/** Demasiados triángulos para este equipo: se avisa antes de empezar. */
export class SceneTooBig extends Error {
  constructor(readonly triangles: number) {
    super('scene too big')
  }
}

/** Un filo que ocupa menos que esto en la imagen no se ve. */
const MIN_EDGE_PX = 0.45
/** Tiempo seguido que se ocupa el hilo de la página, en ms. */
const SLICE_MS = 12
const breathe = (): Promise<void> => new Promise((r) => setTimeout(r, 0))

/**
 * El dibujo listo para un motor, sin trabar la página: lo pesado va al worker y las piezas iguales se convierten una vez.
 * Los filos se redondean donde se ven, empezando por los más grandes en la imagen. null si dejó de hacer falta.
 */
export async function prepareScene(doc: DocumentModel, o: PrepareOptions): Promise<RenderScene | null> {
  const setup = doc.renderSetup
  const byId = new Map(doc.materials.map((m) => [m.id, m]))
  const k = unitToMm(doc.units) / 1000
  const solids = visibleSolids(doc)
  const raws: RawPart[] = []
  const sameRaw = new Map<string, RawShape>()
  let t = performance.now()
  for (let i = 0; i < solids.length; i++) {
    const r = rawPart(solids[i], pickMaterial(solids[i], doc.layers, byId), k)
    if (r) {
      const same = sameRaw.get(r.key)
      if (same) r.raw = same
      else sameRaw.set(r.key, r.raw)
      raws.push(r)
    }
    if (performance.now() - t < SLICE_MS) continue
    o.progress((0.5 * i) / solids.length)
    await breathe()
    if (o.stale()) return null
    t = performance.now()
  }
  const layout = arrange(raws, k)
  const total = raws.reduce((n, r) => n + r.raw.position.length / 9, 0)
  if (total > o.budget.triangles && !o.force) throw new SceneTooBig(total)

  const soft = softParts(raws.map((r, i) => ({ ...r, offset: layout.offsets[i] })), { ...layout, metersPerUnit: k }, setup, o.budget.softTriangles)
  let done = 0
  const shapes = await Promise.all(
    raws.map(async (r, i) => {
      const n = r.raw.position.length / 9
      const s = await o.preparer.shape(r.key, r.raw, { edge: soft.has(i) ? setup.edgeWidth / 1000 : 0, projection: paramOf(r.material, 'mapProjection'), limit: 5 * n + 1000 })
      o.progress(0.5 + (0.4 * ++done) / raws.length)
      return s
    }),
  )
  if (o.stale()) return null
  o.preparer.keepShapes(new Set(shapes))
  return { ...assemble(doc, raws, layout, k, shapes), soft }
}

/** Piezas cuyos filos se ven en la imagen final y entran en el presupuesto, de la más a la vista a la menos. */
export function softParts(parts: ReadonlyArray<Pick<RenderPart, 'offset' | 'size' | 'raw'>>, at: Pick<RenderScene, 'origin' | 'metersPerUnit' | 'bounds'>, s: RenderSetup, budget: number): Set<number> {
  const out = new Set<number>()
  if (!(s.edgeWidth > 0) || !parts.length) return out
  const tris = (p: Pick<RenderPart, 'raw'>): number => p.raw.position.length / 9
  let spare = budget - parts.reduce((n, p) => n + tris(p), 0)
  const aspect = s.width / s.height
  const cam = engineCamera(s.camera ?? defaultCamera(at, aspect), s, at, aspect)
  const scale = ((s.edgeWidth / 1000) * Math.max(s.height, 1080)) / (2 * Math.tan((cam.fov * Math.PI) / 360))
  const seen = parts.map((p, i) => {
    const d = [0, 1, 2].map((a) => Math.max(p.offset[a] - cam.position[a], 0, cam.position[a] - p.offset[a] - p.size[a]))
    return { i, px: scale / Math.max(Math.hypot(...d), 1e-3), cost: 3 * tris(p) }
  })
  for (const p of seen.sort((a, b) => b.px - a.px || a.i - b.i)) {
    if (p.px < MIN_EDGE_PX) break
    if (p.cost > spare) continue
    spare -= p.cost
    out.add(p.i)
  }
  return out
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
