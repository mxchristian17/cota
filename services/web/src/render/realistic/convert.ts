import * as THREE from 'three'
import type { DocumentModel } from '../../core/document/DocumentModel'
import type { Entity, Layer, MeshProps } from '../../core/document/types'
import { expandEntities } from '../../core/editing/block'
import { unitToMm } from '../../core/layout/scale'
import { materialIdOf } from '../../core/materials/assign'
import { paramOf } from '../../core/materials/material'
import { MATERIAL_DEFAULTS, type MaterialDef } from '../../core/materials/types'
import { solidGeometry } from '../csg'
import { smoothShading } from '../smoothShading'
import type { RenderBounds, RenderPart, RenderScene } from './types'
import { softenEdges } from './edges'
import { pieceUv } from './uv'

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

/** El dibujo listo para un motor de render (las imágenes de los materiales se cargan aparte: `loadImages`). `edgeWidth` en mm. */
export function buildScene(doc: DocumentModel, edgeWidth = 0): RenderScene {
  const solids = visibleSolids(doc)
  const byId = new Map(doc.materials.map((m) => [m.id, m]))
  const k = unitToMm(doc.units) / 1000
  const raw = solids.flatMap((e) => {
    const t = trianglesOf(e)
    return t && t.pos.length ? [{ e, ...t }] : []
  })
  // Centro en planta y base en el piso: cerca del origen no se pierde precisión y la pieza se apoya sola.
  const lo = [Infinity, Infinity, Infinity]
  const hi = [-Infinity, -Infinity, -Infinity]
  for (const r of raw) for (let i = 0; i < r.pos.length; i++) {
    const a = i % 3
    if (r.pos[i] < lo[a]) lo[a] = r.pos[i]
    if (r.pos[i] > hi[a]) hi[a] = r.pos[i]
  }
  const origin: [number, number, number] = raw.length ? [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, lo[2]] : [0, 0, 0]
  const materials = new Map<string, MaterialDef>()
  const parts = raw.map(({ e, pos, nor }): RenderPart => {
    const m = pickMaterial(e, doc.layers, byId)
    materials.set(m.id, m)
    const n = pos.length
    const position = new Float32Array(n)
    const normal = new Float32Array(n)
    // El dibujo tiene Z hacia arriba; los motores, Y.
    for (let i = 0; i < n; i += 3) {
      position[i] = (pos[i] - origin[0]) * k
      position[i + 1] = (pos[i + 2] - origin[2]) * k
      position[i + 2] = -(pos[i + 1] - origin[1]) * k
      const l = Math.hypot(nor[i], nor[i + 1], nor[i + 2]) || 1
      normal[i] = nor[i] / l
      normal[i + 1] = nor[i + 2] / l
      normal[i + 2] = -nor[i + 1] / l
    }
    const g = softenEdges(position, normal, edgeWidth / 1000)
    return { id: e.id, material: m.id, plain: position, ...g, ...pieceUv(g.position, g.normal, paramOf(m, 'mapProjection')) }
  })
  return { parts, materials, images: new Map(), bounds: boundsOf(parts), metersPerUnit: k, origin }
}

function boundsOf(parts: readonly RenderPart[]): RenderBounds {
  const min: [number, number, number] = [Infinity, Infinity, Infinity]
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity]
  for (const p of parts) for (let i = 0; i < p.position.length; i++) {
    const a = i % 3
    if (p.position[i] < min[a]) min[a] = p.position[i]
    if (p.position[i] > max[a]) max[a] = p.position[i]
  }
  return parts.length ? { min, max } : { min: [-0.5, 0, -0.5], max: [0.5, 1, 0.5] }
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
