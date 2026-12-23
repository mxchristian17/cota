import type { DocumentModel } from '../core/document/DocumentModel'
import type { Entity } from '../core/document/types'
import { parseColor } from '../core/commands/impl/layertools'
import { addMaterial, assignMaterial, isRendered, ownMaterial, putMap, unusedMaterials } from '../core/materials/assign'
import { addLibrary, patchLibrary, removeLibrary, saveToLibrary, type SavedMaterial } from '../core/materials/libraries'
import { LIBRARY_FAMILIES, libraryItem, MATERIAL_LIBRARY, type LibraryFamily, type LibraryItem } from '../core/materials/library'
import { cleanParam, freeName, setParam } from '../core/materials/material'
import { MAP_PROJECTIONS, MAP_SLOTS, MATERIAL_DEFAULTS, PARAM_RANGE, PROCEDURAL_KINDS, type MapSlot, type MaterialDef, type MaterialParam, type TextureRef } from '../core/materials/types'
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
  assign?: Array<{ material?: string | null; ids?: string[]; layers?: string[]; all?: boolean }>
  libraries?: Array<{ name: string; save?: string[]; group?: string; rename?: string; remove?: boolean }>
  purge?: boolean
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
  const isColor = typeof def === 'string' && k !== 'mapProjection'
  const value = cleanParam(k, isColor ? parseColor(String(v)) : v)
  if (value !== undefined && (typeof v !== 'number' || value === v)) return { value }
  if (k === 'mapProjection') return `${key} must be one of ${MAP_PROJECTIONS.join(', ')}`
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

/** Asigna a objetos, a capas o a todo; con null, vuelven al material de la capa o al color. Devuelve los objetos tocados. */
function assign(doc: DocumentModel, a: NonNullable<MaterialArgs['assign']>[number], r: Report): string[] {
  if (a.material === undefined) return r.no('assign needs material (null takes it off)'), []
  if (!a.ids?.length && !a.layers?.length && !a.all) return r.no('assign needs ids, layers or all: true'), []
  const found = a.material === null ? null : find(doc, a.material)
  if (found === undefined) return r.no(missing(a.material!)), []
  const listed = (a.ids ?? []).map((id) => [id, doc.getEntity(id)] as const)
  const lost = listed.filter(([, e]) => !e).map(([id]) => id)
  const flat = listed.filter(([, e]) => e && !isRendered(e)).map(([id]) => id)
  if (lost.length) r.no(`not found: ${lost.slice(0, 20).join(', ')}`)
  if (flat.length) r.no(`only solids, meshes, regions and blocks take a material, not ${flat.slice(0, 20).join(', ')}`)
  const layers = (a.layers ?? []).flatMap((name) => {
    const l = doc.layers.find((x) => x.name.toLowerCase() === name.toLowerCase())
    if (!l) r.no(`there is no layer ${data(name, 60)}`)
    return l ?? []
  })
  const ents: Entity[] = a.all ? doc.modelEntities.filter(isRendered) : listed.flatMap(([, e]) => (e && isRendered(e) ? [e] : []))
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
  if (onlySearches(a)) return { text: found || 'Say what to do: search, create, edit, assign or libraries.', ...(found ? {} : { isError: true }) }
  const r = new Report()
  const touched = new Set<string>()
  let changed = false
  // Guardar en una biblioteca no cambia la imagen; los valores de un material, sin rearmar las piezas.
  const pieces = a.create?.length || a.assign?.length || a.edit?.some((e) => e.params?.mapProjection !== undefined)
  const kind: RenderEditKind = pieces ? 'scene' : a.edit?.length ? 'material' : 'look'
  host.editRender!('Materials', kind, (doc) => {
    const from = doc.revision
    for (const c of a.create ?? []) create(doc, c, r)
    for (const e of a.edit ?? []) edit(doc, e, r)
    for (const x of a.assign ?? []) for (const id of assign(doc, x, r)) touched.add(id)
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
