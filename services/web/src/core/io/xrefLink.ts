import { mergeMaterials, remapMaterial, type MaterialPack } from '../materials/transfer'
import type { DocumentModel } from '../document/DocumentModel'
import type { BlockDef, BrepModel, DocumentData, Entity, InsertProps, Layer, LinetypeDefData } from '../document/types'
import type { DimStyleDef } from '../dimension/style'
import { LayerService } from '../layers/LayerService'
import { registerImportedBreps } from '../document/brepStore'
import type { DxfEntitySpec, DxfImportResult } from './dxf'
import type { ImportedBrep } from './importedBrep'

/**
 * Piezas vinculadas: el contenido de la fuente de una referencia externa y lo que se hace con él en el dibujo
 * (aplicarlo al bloque que la representa, descargarla, desvincularla o insertarla como bloque común). Puro: sin
 * archivos ni interfaz (los lee `store/xrefs.ts`).
 */

/** Contenido de la fuente de una referencia: lo del espacio modelo, con `layer` = nombre de la capa de la fuente. */
export interface XrefContent extends MaterialPack {
  format: 'cota' | 'dwg' | 'dxf' | 'step'
  /** Unidades del dibujo fuente (sólo `.cota`; un DWG/DXF va a escala 1, un STEP ya llega en las del dibujo). */
  units?: string
  layers: Array<Partial<Layer> & { name: string }>
  entities: Entity[]
  blocks: Array<{ name: string; entities: Entity[] }>
  dimStyles: DimStyleDef[]
  linetypes: LinetypeDefData[]
  /** Modelos de los sólidos importados de un DWG/DXF/STEP (sin comprimir) o de un `.cota` (comprimidos). */
  breps?: Record<string, ImportedBrep>
  brepModels?: Record<string, BrepModel>
}

/** Un objeto leído de un DWG/DXF como objeto de bloque (sin ByLayer guardado, como `applyDxf`), con su capa por nombre. */
function entityOfSpec(e: DxfEntitySpec): Entity {
  const out = { id: '', type: e.type, layer: e.layerName, props: e.props } as Entity
  if (e.lineType && e.lineType !== 'BYLAYER') out.lineType = e.lineType
  if (e.ltScale !== undefined && e.ltScale !== 1) out.ltScale = e.ltScale
  if (e.color && e.color !== 'BYLAYER') out.color = e.color
  if (e.lineWeight !== undefined && e.lineWeight !== -1) out.lineWeight = e.lineWeight
  if (e.transparency) out.transparency = e.transparency
  return out
}

/** Contenido de un DWG, DXF o STEP ya leído. Sus referencias anidadas llegan vacías (no se buscan sus archivos). */
export function contentOfImport(r: DxfImportResult, format: XrefContent['format']): XrefContent {
  return {
    format,
    layers: r.layers.map((l) => ({ ...l })),
    entities: r.entities.map(entityOfSpec),
    blocks: (r.blocks ?? []).map((b) => ({ name: b.name, entities: b.xref ? [] : b.entities.map(entityOfSpec) })),
    dimStyles: r.dimStyles,
    linetypes: r.linetypes,
    ...(r.breps ? { breps: r.breps } : {}),
  }
}

/**
 * Contenido de un dibujo `.cota`: su modelo, sus bloques y sus tablas. Sus referencias adjuntas vienen con la copia que
 * guarda ese archivo; las superpuestas, vacías (no viajan a otro dibujo, como en el CAD clásico).
 */
export function contentOfDrawing(d: DocumentData): XrefContent {
  const layerName = new Map(d.layers.map((l) => [l.id, l.name]))
  const named = (e: Entity): Entity => ({ ...e, layer: layerName.get(e.layer) ?? '0' }) as Entity
  return {
    format: 'cota',
    units: d.units,
    layers: d.layers.map(({ id: _id, ...l }) => (void _id, l)),
    entities: d.entities.map(named),
    blocks: (d.blocks ?? []).map((b) => ({ name: b.name, entities: b.xref?.overlay ? [] : b.entities.map(named) })),
    dimStyles: d.dimStyles ?? [],
    linetypes: d.linetypes ?? [],
    ...(d.breps ? { brepModels: d.breps } : {}),
    ...(d.materials ? { materials: d.materials, textures: d.textures } : {}),
  }
}

/** Prefijo de las capas y bloques que trae una referencia (`NOMBRE|`). */
const depPrefix = (name: string) => `${name}|`.toLowerCase()
const isDependent = (symbol: string, name: string) => symbol.toLowerCase().startsWith(depPrefix(name))

/** Todas las listas de objetos del dibujo: el modelo, cada hoja y cada bloque (con su nombre). */
function allLists(doc: DocumentModel): Array<{ block: string | null; list: Entity[] }> {
  return [{ block: null, list: doc.modelEntities }, ...doc.layouts.map((l) => ({ block: null, list: l.entities })), ...doc.blocks.map((b) => ({ block: b.name, list: b.entities }))]
}

/** ¿Algún objeto fuera de la familia `name` (el bloque y sus dependientes) inserta el bloque `block`? */
function usedOutside(doc: DocumentModel, block: string, name: string): boolean {
  return allLists(doc).some(({ block: owner, list }) => !(owner && (owner === name || isDependent(owner, name))) && list.some((e) => e.type === 'INSERT' && e.props.name === block))
}

/** Referencias externas del dibujo (bloques con vínculo), en el orden de la tabla. */
export const xrefBlocks = (doc: DocumentModel): BlockDef[] => doc.blocks.filter((b) => !!b.xref)

/** Inserciones de un bloque en todo el dibujo (modelo, hojas y dentro de otros bloques). */
export function xrefInsertCount(doc: DocumentModel, name: string): number {
  let n = 0
  for (const { list } of allLists(doc)) for (const e of list) if (e.type === 'INSERT' && e.props.name === name) n++
  return n
}

/**
 * Pone el contenido de la fuente en el bloque `name` (que ya existe con su vínculo), como el CAD clásico: capas
 * `NOMBRE|capa` (la 0 es la 0; las que ya existen quedan como están en el dibujo), bloques `NOMBRE|bloque` (los que la
 * fuente ya no tiene se borran si nadie más los usa), objetos con ids nuevos, y los estilos de cota, tipos de línea y
 * modelos de sólidos que falten. Las inserciones no se tocan. Devuelve cuántos objetos quedaron en el bloque.
 */
export function applyXrefContent(doc: DocumentModel, name: string, c: XrefContent): number {
  const def = doc.getBlock(name)
  if (!def) return 0
  registerImportedBreps(c.breps)
  doc.addBrepModels(c.brepModels)
  const mats = mergeMaterials(doc, c)
  for (const t of c.linetypes) if (!doc.linetype(t.name)) doc.loadLinetype(t.name, t, true)
  for (const st of c.dimStyles) if (!doc.dimStyleDef(st.name)) doc.saveDimStyle(st)
  const svc = new LayerService(doc)
  const idByName = new Map(doc.layers.map((l) => [l.name.toLowerCase(), l.id]))
  const spec = new Map(c.layers.map((l) => [l.name.toLowerCase(), l]))
  const layerId = (src: string): string => {
    if (src === '0') return doc.firstLayerId
    const n = `${name}|${src}`
    const hit = idByName.get(n.toLowerCase())
    if (hit) return hit
    const { name: _n, id: _id, ...found } = spec.get(src.toLowerCase()) ?? { name: src }
    void _n
    void _id
    const opts = remapMaterial({ ...found } as Partial<Layer>, mats)
    const l = svc.create(n, { color: '#ffffff', lineWeight: 0.25, lineType: 'CONTINUOUS', ...opts })
    idByName.set(n.toLowerCase(), l.id)
    return l.id
  }
  // Las capas de la fuente, aunque no las use ningún objeto (como al abrirla sola).
  for (const l of c.layers) layerId(l.name)
  const nested = new Map(c.blocks.map((b) => [b.name, `${name}|${b.name}`]))
  const moved = (e: Entity): Entity => {
    const out = remapMaterial({ ...e, id: doc.nextEntityId(), layer: layerId(e.layer) } as Entity, mats)
    if (out.type === 'INSERT' && nested.has(out.props.name)) out.props = { ...out.props, name: nested.get(out.props.name)! } as InsertProps
    if (out.lineType && out.lineType !== 'BYBLOCK' && out.lineType !== 'BYLAYER') doc.loadLinetype(out.lineType)
    if (out.type === 'DIMENSION' && c.format !== 'cota' && doc.dimStyleDef(out.props.styleName ?? '')) doc.restyleDimension(out.props, out.props.styleName, out.props.overrides)
    return out
  }
  const keep = new Set(nested.values())
  for (const b of doc.blocks.filter((x) => isDependent(x.name, name) && !keep.has(x.name))) if (!usedOutside(doc, b.name, name)) doc.removeBlock(b.name)
  for (const b of c.blocks) doc.setBlock({ name: nested.get(b.name)!, entities: b.entities.map(moved) })
  const entities = c.entities.map(moved)
  doc.setBlock({ ...def, entities })
  doc.touch()
  return entities.length
}

/** XREF ▸ Unload: la referencia queda sin contenido (no se dibuja ni viaja su copia) hasta Reload. */
export function unloadXref(doc: DocumentModel, name: string): boolean {
  const def = doc.getBlock(name)
  if (!def?.xref || def.xref.unloaded) return false
  doc.setBlock({ ...def, entities: [], xref: { ...def.xref, unloaded: true } })
  return true
}

/** Borra las capas `NOMBRE|…` que ya no usa ningún objeto (ni son la actual). */
function dropDependentLayers(doc: DocumentModel, name: string): void {
  const used = new Set<string>()
  for (const { list } of allLists(doc)) for (const e of list) used.add(e.layer)
  const keep = (l: Layer) => !isDependent(l.name, name) || used.has(l.id) || l.id === doc.currentLayer
  const left = doc.layers.filter(keep)
  if (left.length === doc.layers.length) return
  doc.layers.splice(0, doc.layers.length, ...left)
  doc.touch()
}

/**
 * XREF ▸ Detach: borra todas las inserciones de la referencia (modelo, hojas y dentro de otros bloques), su definición,
 * sus bloques dependientes que nadie más usa y sus capas sin uso. Las uniones de esas piezas quedan en los datos: el
 * dibujo las descarta mientras falten sus componentes y vuelven al deshacer.
 */
export function detachXref(doc: DocumentModel, name: string): number {
  if (!doc.getBlock(name)?.xref) return 0
  let removed = 0
  for (const id of [...doc.modelEntities, ...doc.layouts.flatMap((l) => l.entities)].filter((e) => e.type === 'INSERT' && e.props.name === name).map((e) => e.id)) {
    doc.removeEntity(id)
    removed++
  }
  for (const b of doc.blocks) {
    if (b.name === name || isDependent(b.name, name)) continue
    const left = b.entities.filter((e) => !(e.type === 'INSERT' && e.props.name === name))
    if (left.length !== b.entities.length) {
      removed += b.entities.length - left.length
      doc.setBlock({ ...b, entities: left })
    }
  }
  doc.removeBlock(name)
  for (const b of doc.blocks.filter((x) => isDependent(x.name, name))) if (!usedOutside(doc, b.name, name)) doc.removeBlock(b.name)
  dropDependentLayers(doc, name)
  doc.touch()
  return removed
}

/** Primer `NOMBRE$n$simbolo` libre (Bind del CAD clásico), sin distinguir mayúsculas. */
function boundName(name: string, symbol: string, taken: (n: string) => boolean): string {
  for (let i = 0; ; i++) {
    const n = `${name}$${i}$${symbol}`
    if (!taken(n)) return n
  }
}

/**
 * XREF ▸ Bind: la referencia pasa a ser un bloque común del dibujo (sin vínculo). Con `insert` (tipo Insert), sus capas
 * y bloques dependientes toman los nombres de la fuente (se fusionan con los que ya existen); si no (tipo Bind),
 * `NOMBRE$0$capa` y `NOMBRE$0$bloque`. Las inserciones (y las uniones de sus piezas) quedan como estaban.
 */
export function bindXref(doc: DocumentModel, name: string, opts: { insert?: boolean } = {}): boolean {
  const def = doc.getBlock(name)
  if (!def?.xref) return false
  const pre = depPrefix(name)
  // Capas: renombrar o, con Insert y una capa del mismo nombre, pasar sus objetos a esa capa.
  const layerMap = new Map<string, string>()
  for (const l of [...doc.layers]) {
    if (!l.name.toLowerCase().startsWith(pre)) continue
    const symbol = l.name.slice(pre.length)
    const taken = (n: string) => doc.layers.some((x) => x !== l && x.name.toLowerCase() === n.toLowerCase())
    if (opts.insert) {
      const same = doc.layers.find((x) => x !== l && x.name.toLowerCase() === symbol.toLowerCase())
      if (same) layerMap.set(l.id, same.id)
      else l.name = symbol
    } else l.name = boundName(name, symbol, taken)
  }
  if (layerMap.size) {
    for (const { list } of allLists(doc)) for (const e of list) if (layerMap.has(e.layer)) e.layer = layerMap.get(e.layer)!
    const gone = new Set(layerMap.keys())
    const left = doc.layers.filter((l) => !gone.has(l.id) || l.id === doc.currentLayer)
    doc.layers.splice(0, doc.layers.length, ...left)
  }
  // Bloques dependientes: renombrados; con Insert y un bloque del mismo nombre, se usa el que ya existe.
  const blockMap = new Map<string, string>()
  const own = doc.blocks.filter((b) => b.name.toLowerCase().startsWith(pre))
  const existing = (n: string) => doc.blocks.find((b) => !own.includes(b) && b.name.toLowerCase() === n.toLowerCase())
  const takenBlock = (n: string) => doc.blocks.some((b) => b.name.toLowerCase() === n.toLowerCase()) || [...blockMap.values()].some((v) => v.toLowerCase() === n.toLowerCase())
  for (const b of own) {
    const symbol = b.name.slice(pre.length)
    const same = opts.insert ? existing(symbol) : undefined
    blockMap.set(b.name, same ? same.name : opts.insert ? symbol : boundName(name, symbol, takenBlock))
  }
  for (const b of own) {
    doc.removeBlock(b.name)
    const to = blockMap.get(b.name)!
    if (!doc.getBlock(to)) doc.setBlock({ ...b, name: to })
  }
  if (blockMap.size) for (const { list } of allLists(doc)) for (const e of list) if (e.type === 'INSERT' && blockMap.has(e.props.name)) e.props = { ...e.props, name: blockMap.get(e.props.name)! }
  const bound = doc.getBlock(name)!
  const { xref: _x, ...rest } = bound
  void _x
  doc.setBlock(rest)
  doc.touch()
  return true
}
