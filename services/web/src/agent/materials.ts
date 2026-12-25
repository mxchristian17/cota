import type { DocumentModel } from '../core/document/DocumentModel'
import type { Entity } from '../core/document/types'
import { facesThat, picksOf, type FaceFilter } from '../core/editing/faceLooks'
import { solidTopology } from '../core/editing/topology'
import { parseColor } from '../core/commands/impl/layertools'
import { addMaterial, assignMaterial, isRendered, ownMaterial, putMap, unusedMaterials, type PaintTarget } from '../core/materials/assign'
import { addLibrary, patchLibrary, removeLibrary, saveToLibrary, type SavedMaterial } from '../core/materials/libraries'
import { LIBRARY_FAMILIES, libraryItem, MATERIAL_LIBRARY, type LibraryFamily, type LibraryItem } from '../core/materials/library'
import { assignMapping, describeMapping, mappable, mappingTarget } from '../core/materials/mapAssign'
import { alignMapping, AUTO, COPIES, frameOf, isPlaced, MAPPING_KINDS, moveMapping, sizedAxes, sizeMapping, withKind, type Mapping, type MappingKind } from '../core/materials/mapping'
import { cleanParam, freeName, setParam } from '../core/materials/material'
import { FINISHES, MAP_PROJECTIONS, MAP_SLOTS, MATERIAL_DEFAULTS, PARAM_RANGE, PROCEDURAL_KINDS, type MapSlot, type MaterialDef, type MaterialParam, type TextureRef } from '../core/materials/types'
import type { RenderEditKind } from '../store/render'
import { data } from './describe'
import { materialLine, named } from './scene'
import { Report } from './sceneReport'
import type { AgentHost, ToolResult } from './tools'

/** Materiales para el agente: buscar en la biblioteca, crear, editar, asignar y guardar en bibliotecas propias. */

type MapArg = string | { proc?: string; seed?: number; image?: string } | null
interface Look {
  params?: Record<string, unknown>
  maps?: Record<string, MapArg>
}
export interface MaterialArgs {
  search?: { text?: string; family?: string; group?: string }
  create?: Array<Look & { name: string; from?: string }>
  edit?: Array<Look & { id: string; name?: string }>
  assign?: Array<{ material?: string | null; ids?: string[]; layers?: string[]; all?: boolean; faces?: string[] }>
  map?: MapEdit[]
  libraries?: Array<{ name: string; save?: string[]; group?: string; rename?: string; remove?: boolean }>
  purge?: boolean
}

/** Cómo se apoya la textura en unos objetos o en sus caras. */
export interface MapEdit {
  ids?: string[]
  all?: boolean
  faces?: string[]
  type?: string
  facing?: string
  center?: number[]
  size?: number[]
  repeats?: number[] | null
  offset?: number[]
  rotation?: number
  mirror?: boolean[]
  flatEnds?: boolean
  reset?: boolean
}

/** ¿La llamada sólo mira la biblioteca? */
export const onlySearches = (a: MaterialArgs): boolean => Object.keys(a).every((k) => k === 'search')

type AnyMaterial = MaterialDef | LibraryItem | SavedMaterial

/** Un material por id o nombre: del dibujo, de una biblioteca propia o de la de fábrica. */
function find(doc: DocumentModel, key: string): AnyMaterial | undefined {
  const k = key.trim().toLowerCase()
  return named(doc.materials, key) ?? doc.libraries.flatMap((l) => l.materials).find((m) => m.name.toLowerCase() === k) ?? libraryItem(key)
}
const missing = (key: string): string => `there is no material ${data(key, 60)} in the drawing or the libraries (use search)`

const family = (m: LibraryItem): string => `${m.category} / ${m.group}`

export function searchText(doc: DocumentModel, q: NonNullable<MaterialArgs['search']>): string {
  const has = (s: string | undefined, part: string | undefined): boolean => !part?.trim() || (s ?? '').toLowerCase().includes(part.trim().toLowerCase())
  const words = (q.text ?? '').toLowerCase().split(/\s+/).filter(Boolean)
  const hits = MATERIAL_LIBRARY.filter((m) => has(m.category, q.family) && has(m.group, q.group) && words.every((w) => `${m.name} ${family(m)}`.toLowerCase().includes(w)))
  const groups = new Map<string, string[]>()
  for (const m of hits) groups.set(family(m), [...(groups.get(family(m)) ?? []), m.name])
  const own = doc.libraries.flatMap((l) => l.materials.filter((m) => (!q.family || has(l.name, q.family)) && has(m.group, q.group) && words.every((w) => m.name.toLowerCase().includes(w))).map((m) => `${data(m.name, 60)} (own library ${data(l.name, 60)})`))
  if (!hits.length && !own.length) return `No material matches. Families: ${(Object.keys(LIBRARY_FAMILIES) as LibraryFamily[]).map((f) => `${f} (${LIBRARY_FAMILIES[f].join(', ')})`).join('; ')}.`
  const few = hits.length <= 4 ? hits.map((m) => `  ${materialLine(m)}`) : []
  return [`${hits.length + own.length} material(s); assign them by name:`, ...[...groups].map(([g, names]) => `${g}: ${names.join(', ')}`), ...few, ...own].join('\n')
}

/** Un valor listo para el material, o por qué no sirve. */
function paramValue(key: string, v: unknown): { value: unknown } | string {
  if (!Object.hasOwn(MATERIAL_DEFAULTS, key)) return `${key} is not a material parameter (use ${Object.keys(MATERIAL_DEFAULTS).join(', ')})`
  const k = key as MaterialParam
  const def = MATERIAL_DEFAULTS[k]
  const options = k === 'mapProjection' ? MAP_PROJECTIONS : k === 'finish' ? FINISHES : null
  const isColor = typeof def === 'string' && !options
  const value = cleanParam(k, isColor ? parseColor(String(v)) : v)
  if (value !== undefined && (typeof v !== 'number' || value === v)) return { value }
  if (options) return `${key} must be one of ${options.join(', ')}`
  if (typeof def === 'boolean') return `${key} must be true or false`
  return isColor ? `${key} must be a color like #8a5a33` : `${key} must be a number from ${PARAM_RANGE[k]?.join(' to ')}`
}

/** Una textura lista, null para quitarla, o por qué no sirve. */
function textureOf(doc: DocumentModel, v: MapArg): TextureRef | null | string {
  if (v === null) return null
  const t = typeof v === 'string' ? { proc: v } : v
  if (t.image !== undefined) return doc.texture(String(t.image)) ? { image: String(t.image) } : `there is no image ${data(String(t.image), 60)} in the drawing (only the user can load one, in the material editor)`
  const proc = PROCEDURAL_KINDS.find((k) => k === t.proc)
  if (!proc) return `the texture must be one of ${PROCEDURAL_KINDS.join(', ')}, or {image: key}`
  return typeof t.seed === 'number' ? { proc, seed: t.seed } : { proc }
}

/** Cambia el aspecto de un material en el lugar. Primero las texturas: lo que se pide a mano manda sobre lo que ellas traen. */
function applyLook(doc: DocumentModel, m: MaterialDef, look: Look, r: Report): void {
  for (const [slot, v] of Object.entries(look.maps ?? {})) {
    if (!MAP_SLOTS.includes(slot as MapSlot)) r.no(`${m.id}: ${slot} takes no texture (use ${MAP_SLOTS.join(', ')})`)
    else {
      const tex = textureOf(doc, v)
      if (typeof tex === 'string') r.no(`${m.id} ${slot}: ${tex}`)
      else putMap(m, slot as MapSlot, tex)
    }
  }
  for (const [key, v] of Object.entries(look.params ?? {})) {
    const got = paramValue(key, v)
    if (typeof got === 'string') r.no(`${m.id}: ${got}`)
    else setParam(m, key as MaterialParam, got.value)
  }
}

const replace = (doc: DocumentModel, m: MaterialDef): void => doc.setMaterials(doc.materials.map((x) => (x.id === m.id ? m : x)))

function create(doc: DocumentModel, c: NonNullable<MaterialArgs['create']>[number], r: Report): void {
  const base = c.from === undefined ? undefined : find(doc, c.from)
  if (c.from !== undefined && !base) return r.no(missing(c.from))
  const { id: _id, ...look } = structuredClone((base ?? {}) as Partial<MaterialDef>)
  void _id
  const m = structuredClone(addMaterial(doc, { ...look, name: c.name }))
  applyLook(doc, m, c, r)
  replace(doc, m)
  r.ok(`Created ${materialLine(m)}`)
}

function edit(doc: DocumentModel, e: NonNullable<MaterialArgs['edit']>[number], r: Report): void {
  const m = structuredClone(named(doc.materials, e.id))
  if (!m) return r.no(`there is no material ${data(e.id, 60)} in the drawing (a library material has to be assigned or created first)`)
  const was = JSON.stringify(m)
  if (e.name?.trim() && e.name.trim() !== m.name) m.name = freeName(e.name, doc.materials.filter((x) => x.id !== m.id).map((x) => x.name))
  applyLook(doc, m, e, r)
  if (JSON.stringify(m) === was) return r.ok(`${m.id} stays as it was.`)
  replace(doc, m)
  r.ok(`Changed ${materialLine(m)}`)
}

const FACES = ['flat', 'round', 'holes', '+X', '-X', '+Y', '-Y', '+Z', '-Z'] as const
function faceFilter(s: string): FaceFilter | null {
  const t = s.trim()
  const known = FACES.find((f) => f.toLowerCase() === t.toLowerCase())
  if (known) return known
  const p = t.split(/[\s,]+/).map(Number)
  return p.length === 3 && p.every(Number.isFinite) ? (p as [number, number, number]) : null
}

/** Las caras de unos objetos que cumplen alguno de los filtros; sin filtros, los objetos enteros. */
function narrowed(ents: readonly Entity[], faces: string[] | undefined, r: Report): PaintTarget[] {
  if (!faces?.length) return [...ents]
  const want = faces.flatMap((s) => {
    const f = faceFilter(s)
    if (!f) r.no(`faces takes ${FACES.join(', ')} or a point "x,y,z", not ${data(s, 40)}`)
    return f ? [f] : []
  })
  if (!want.length) return []
  return ents.flatMap((entity): PaintTarget[] => {
    const topo = entity.type === 'SOLID3D' ? solidTopology(entity.props) : null
    if (entity.type !== 'SOLID3D' || !topo) return r.no(`${entity.id} has no faces to pick${entity.type === 'SOLID3D' ? ' yet (it is still being evaluated)' : ': only solids do'}`), []
    const hit = new Set(want.flatMap((f) => facesThat(topo, f)))
    return hit.size ? [{ entity, faces: picksOf(topo, hit) }] : (r.no(`${entity.id} has no face like that (it has ${topo.faceCount})`), [])
  })
}

/** Los objetos pedidos que pueden llevar material; lo que no, se dice. */
function renderedOf(doc: DocumentModel, ids: readonly string[] | undefined, all: boolean | undefined, r: Report): Entity[] {
  if (all) return doc.modelEntities.filter(isRendered)
  const listed = (ids ?? []).map((id) => [id, doc.getEntity(id)] as const)
  const lost = listed.filter(([, e]) => !e).map(([id]) => id)
  const flat = listed.filter(([, e]) => e && !isRendered(e)).map(([id]) => id)
  if (lost.length) r.no(`not found: ${lost.slice(0, 20).join(', ')}`)
  if (flat.length) r.no(`only solids, meshes, regions and blocks take a material, not ${flat.slice(0, 20).join(', ')}`)
  return listed.flatMap(([, e]) => (e && isRendered(e) ? [e] : []))
}
const AXIS = /^([+-]?)([xyz])$/i
const numbers = (v: unknown, n: number): v is number[] => Array.isArray(v) && v.length === n && v.every((x) => typeof x === 'number' && Number.isFinite(x))

/** Un mapeo con lo que se pidió encima del que ya tenía, o por qué no se puede. */
function mapped(was: Mapping, a: MapEdit, targets: readonly PaintTarget[]): Mapping | string {
  const t = mappingTarget(targets)
  if (a.type !== undefined && !MAPPING_KINDS.includes(a.type as MappingKind)) return `type must be one of ${MAPPING_KINDS.join(', ')}`
  let m = a.type === undefined ? was : withKind(was, a.type as MappingKind, t)
  const placed = isPlaced(m.kind)
  if (!placed && (a.facing || a.center || a.size)) return `facing, center and size need a type with a place: ${MAPPING_KINDS.filter(isPlaced).join(', ')}`
  if (a.repeats === null) m = { ...m, copies: undefined, offset: undefined }
  else if (a.repeats !== undefined) {
    if (!numbers(a.repeats, 2) || a.repeats.some((n) => n < COPIES[0] || n > COPIES[1])) return `repeats are two numbers from ${COPIES.join(' to ')} (null: real size)`
    if (m.kind === 'auto') return 'auto goes at real size: give it another type to set repeats'
    m = { ...m, copies: [a.repeats[0], a.repeats[1]] }
  }
  if (a.facing !== undefined) {
    const [, sign, axis] = AXIS.exec(a.facing.trim()) ?? []
    if (!axis) return 'facing must be X, Y, Z, -X, -Y or -Z'
    const to: [number, number, number] = [0, 0, 0]
    to['xyz'.indexOf(axis.toLowerCase())] = sign === '-' ? -1 : 1
    m = alignMapping(m, to, t)
  }
  if (a.size !== undefined) {
    const axes = sizedAxes({ ...m, copies: m.copies ?? [1, 1] })
    if (!Array.isArray(a.size) || a.size.length > 3 || !a.size.every((v) => typeof v === 'number' && v > 0)) return 'size is a list of positive numbers in drawing units'
    for (const [i, axis] of axes.entries()) if (a.size[i]) m = sizeMapping(m, axis, a.size[i] / 2)
  }
  if (a.center !== undefined) {
    if (!numbers(a.center, 3)) return 'center must be a point [x, y, z]'
    const { at } = frameOf(m.box!)
    m = moveMapping(m, [a.center[0] - at[0], a.center[1] - at[1], a.center[2] - at[2]])
  }
  if (a.offset !== undefined) {
    if (!numbers(a.offset, 2)) return 'offset must be two numbers'
    m = { ...m, offset: [a.offset[0], a.offset[1]] }
  }
  if (a.rotation !== undefined) {
    if (typeof a.rotation !== 'number' || !Number.isFinite(a.rotation)) return 'rotation must be a number of degrees'
    m = { ...m, rotation: a.rotation }
  }
  if (a.mirror !== undefined) m = { ...m, flip: [!!a.mirror[0], !!a.mirror[1]] }
  if (a.flatEnds !== undefined && m.kind === 'cylinder') m = { ...m, caps: a.flatEnds }
  return JSON.parse(JSON.stringify(m)) as Mapping
}

/** Cómo se apoya la textura. Lo que no se dice queda como estaba. */
function map(doc: DocumentModel, a: MapEdit, r: Report): string[] {
  if (!a.ids?.length && !a.all) return r.no('map needs ids or all: true'), []
  const asked = narrowed(renderedOf(doc, a.ids, a.all, r), a.faces, r)
  const targets = mappable(asked)
  if (targets.length < asked.length) r.no('blocks and regions always use the automatic mapping')
  if (!targets.length) return []
  const next = a.reset ? null : mapped(describeMapping(targets).mapping ?? AUTO, a, targets)
  if (typeof next === 'string') return r.no(next), []
  const n = assignMapping(doc, targets, next)
  const { count } = describeMapping(targets)
  r.ok(`Mapping ${next ? next.kind : 'reset'} on ${count} ${a.faces?.length ? 'face(s)' : 'object(s)'}${n ? '' : ' (as it was)'}.`)
  return targets.map((t) => ('entity' in t ? t.entity.id : t.id))
}

/** Asigna a objetos, a capas o a todo; con null, vuelven al material de la capa o al color. Devuelve los objetos tocados. */
function assign(doc: DocumentModel, a: NonNullable<MaterialArgs['assign']>[number], r: Report): string[] {
  if (a.material === undefined) return r.no('assign needs material (null takes it off)'), []
  if (!a.ids?.length && !a.layers?.length && !a.all) return r.no('assign needs ids, layers or all: true'), []
  const found = a.material === null ? null : find(doc, a.material)
  if (found === undefined) return r.no(missing(a.material!)), []
  if (a.faces?.length && a.layers?.length) return r.no('faces go with ids or all, not with layers'), []
  const ents = renderedOf(doc, a.ids, a.all, r)
  if (a.faces?.length) {
    const targets = narrowed(ents, a.faces, r)
    if (!targets.length) return []
    const m = found && ownMaterial(doc, found)
    assignMaterial(doc, targets, m?.id ?? null)
    const n = targets.reduce((s, t) => s + ('entity' in t ? t.faces.length : 0), 0)
    r.ok(m ? `${m.id} ${data(m.name, 60)} is on ${n} face(s) of ${targets.length} object(s).` : `${n} face(s) back to the material of their object.`)
    return targets.map((t) => ('entity' in t ? t.entity.id : t.id))
  }
  const layers = (a.layers ?? []).flatMap((name) => {
    const l = doc.layers.find((x) => x.name.toLowerCase() === name.toLowerCase())
    if (!l) r.no(`there is no layer ${data(name, 60)}`)
    return l ?? []
  })
  if (!ents.length && !layers.length) return []
  const m = found && ownMaterial(doc, found)
  const before = ents.filter((e) => (e.material ?? null) !== (m?.id ?? null)).map((e) => e.id)
  assignMaterial(doc, ents, m?.id ?? null)
  for (const l of layers) {
    if (l.material === m?.id) continue
    if (m) l.material = m.id
    else delete l.material
    doc.touch()
  }
  const where = [ents.length ? `${ents.length} object(s)` : '', ...layers.map((l) => `layer ${data(l.name, 60)}`)].filter(Boolean).join(' and ')
  r.ok(m ? `${m.id} ${data(m.name, 60)} is on ${where}.` : `Material taken off ${where}.`)
  const own = layers.length ? doc.modelEntities.filter((e) => e.material && layers.some((l) => l.id === e.layer)).length : 0
  if (own && m) r.ok(`${own} object(s) on those layers keep their own material, which goes before the layer's.`)
  return before
}

function library(doc: DocumentModel, l: NonNullable<MaterialArgs['libraries']>[number], r: Report): void {
  let lib = named(doc.libraries, l.name)
  if (l.remove) {
    if (!lib) return r.no(`there is no own library ${data(l.name, 60)}`)
    removeLibrary(doc, lib.id)
    return r.ok(`Removed library ${data(lib.name, 60)} (the drawing keeps the materials it uses).`)
  }
  lib ??= addLibrary(doc, l.name)
  for (const key of l.save ?? []) {
    const m = find(doc, key)
    if (m) saveToLibrary(doc, lib.id, m, l.group)
    else r.no(missing(key))
  }
  if (l.rename?.trim()) patchLibrary(doc, lib.id, { name: freeName(l.rename, doc.libraries.filter((x) => x.id !== lib.id).map((x) => x.name)) })
  const now = doc.libraries.find((x) => x.id === lib.id)!
  r.ok(`Library ${data(now.name, 60)}: ${now.materials.map((m) => data(m.name, 60)).join(', ') || 'empty'}.`)
}

/** `edit_materials`: buscar no toca el dibujo; lo demás es un solo paso de deshacer. */
export function editMaterials(host: AgentHost, a: MaterialArgs): ToolResult {
  const found = a.search ? searchText(host.doc, a.search) : ''
  if (onlySearches(a)) return { text: found || 'Say what to do: search, create, edit, assign, map or libraries.', ...(found ? {} : { isError: true }) }
  const r = new Report()
  const touched = new Set<string>()
  let changed = false
  // Guardar en una biblioteca no cambia la imagen; los valores de un material, sin rearmar las piezas.
  const pieces = a.create?.length || a.assign?.length || a.map?.length
  const kind: RenderEditKind = pieces ? 'scene' : a.edit?.length ? 'material' : 'look'
  host.editRender!('Materials', kind, (doc) => {
    const from = doc.revision
    for (const c of a.create ?? []) create(doc, c, r)
    for (const e of a.edit ?? []) edit(doc, e, r)
    for (const x of a.assign ?? []) for (const id of assign(doc, x, r)) touched.add(id)
    for (const x of a.map ?? []) for (const id of map(doc, x, r)) touched.add(id)
    for (const l of a.libraries ?? []) library(doc, l, r)
    if (a.purge) {
      const unused = unusedMaterials(doc)
      if (unused.length) doc.setMaterials(doc.materials.filter((m) => !unused.includes(m)))
      r.ok(`Removed ${unused.length} unused material(s).`)
    }
    changed = doc.revision !== from
  })
  const out = r.result(changed)
  return { ...out, text: found ? `${found}\n${out.text}` : out.text, touched: [...touched] }
}
