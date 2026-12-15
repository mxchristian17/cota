import type { Entity } from '../document/types'
import { LINEWEIGHTS, lineweightLabel } from '../document/objectProps'
import { isViewLayerName } from '../layers/visibility'
import { BYBLOCK, BYLAYER, linetypeLabel } from '../linetype/linetypes'
import { applyField, entityFields, typeLabel, type PropField } from './props'

/**
 * Grilla de la paleta de Propiedades como la del CAD clásico: selector de tipo con cantidades, categorías
 * (General, Geometry, Text, Pattern, Attributes, Misc), `*VARIES*` cuando los valores difieren, filas de sólo
 * lectura y edición en bloque. Sin React: la UI sólo dibuja lo que esto arma.
 *
 * Regla: una fila editable **siempre** cambia algo. Lo que no se dibuja (tipo de línea en un texto), lo derivado
 * (largo, área) y lo de una capa bloqueada sale de sólo lectura; un valor inválido no cambia nada.
 */

export const VARIES = '*VARIES*'
export const ALL = 'ALL'

export type GridCat = 'General' | 'Geometry' | 'Text' | 'Pattern' | 'Attributes' | 'Misc'
export const GRID_CATS: GridCat[] = ['General', 'Geometry', 'Text', 'Pattern', 'Attributes', 'Misc']

export interface GridOption {
  value: string
  label: string
}

export interface GridRow {
  key: string
  label: string
  cat: GridCat
  /** `common`: propiedad general del objeto (color, capa…); `field`: campo del tipo (`entityFields`). */
  scope: 'common' | 'field'
  kind: 'number' | 'text' | 'enum' | 'bool' | 'color' | 'action'
  /** `null` = los objetos difieren (`*VARIES*`). */
  value: number | string | boolean | null
  readOnly: boolean
  options?: GridOption[]
  button?: string
  command?: string
}

export interface GridType {
  key: string
  label: string
  count: number
}

export interface PropertyGrid {
  /** Ítems del selector de tipo: «All (5)», «Line (3)»… (sin «All» si hay un solo tipo). */
  types: GridType[]
  /** Tipo elegido (`ALL` o la clave de `typeLabel`). */
  filter: string
  /** Objetos que se ven y se editan con el filtro. */
  ents: Entity[]
  categories: Array<{ name: GridCat; rows: GridRow[] }>
  /** Alguno está en una capa bloqueada: nada se edita. */
  locked: boolean
  /** Todas son cotas: la UI suma el panel de cotas en lugar de los campos. */
  dimensions: boolean
}

export interface GridLayer {
  id: string
  name: string
  locked?: boolean
}

export interface GridCtx {
  layers: GridLayer[]
  /** Tipos de línea cargados en el dibujo. */
  linetypes: string[]
}

/** Nombre del tipo como en el selector del CAD clásico. */
const TYPE_LABEL: Record<string, string> = {
  POINT: 'Point', LINE: 'Line', CIRCLE: 'Circle', ARC: 'Arc', ELLIPSE: 'Ellipse', TEXT: 'Text', MTEXT: 'MText',
  POLYLINE: 'Polyline', RECTANGLE: 'Rectangle', SPLINE: 'Spline', SOLID3D: '3D Solid', MESH3D: 'Mesh',
  DIMENSION: 'Dimension', INSERT: 'Block Reference', VIEWPORT: 'Viewport', ATTDEF: 'Attribute Definition',
  HATCH: 'Hatch', SHADE: 'Shade', IMAGE: 'Raster Image', REGION: 'Region', NOTE: 'Note',
}
export const gridTypeLabel = (type: string): string => TYPE_LABEL[type] ?? type

/** Tipos en los que el patrón del tipo de línea se dibuja (`linetypePaths`) o pasa a su contenido (ByBlock). */
const LINETYPE_TYPES = new Set(['LINE', 'CIRCLE', 'ARC', 'ELLIPSE', 'RECTANGLE', 'POLYLINE', 'SPLINE', 'INSERT'])
export const supportsLinetype = (e: Entity): boolean => LINETYPE_TYPES.has(e.type) && !(e.type === 'LINE' && e.props.extend)

const TEXT_KEYS = new Set(['text', 'height', 'rotationDeg', 'justify', 'tag', 'prompt', 'value'])
const PATTERN_KEYS = new Set(['pattern', 'angleDeg', 'scale', 'spacing', 'double'])
const MISC_KEYS = new Set([
  'closed', 'ltGen', '_fit', '_dir', '_assoc', '_island', '_thread', '_name', 'on', '_clipped', 'locked', 'standardScale',
  'customScale', 'view', 'visualStyle', 'shadePlot', '_file', '_size', '_attached', 'fade', 'invisible', 'constant', 'preset',
])

/** Categoría de un campo del tipo, como la agrupa el CAD clásico. */
export function categoryOf(type: string, key: string): GridCat {
  if (key.startsWith('attr:')) return 'Attributes'
  if (type === 'HATCH' && PATTERN_KEYS.has(key)) return 'Pattern'
  if ((type === 'TEXT' || type === 'ATTDEF' || type === 'NOTE') && TEXT_KEYS.has(key)) return 'Text'
  if (type === 'NOTE' && key === 'color') return 'Misc'
  if (type === 'INSERT' && key === 'rotationDeg') return 'Misc'
  if (MISC_KEYS.has(key)) return 'Misc'
  return 'Geometry'
}

const isReadOnlyField = (f: PropField): boolean => !!f.readOnly || f.key.startsWith('_')

/** ¿El campo `key` es editable en esta entidad? */
export function fieldEditable(e: Entity, key: string): boolean {
  const f = entityFields(e).find((x) => x.key === key)
  return !!f && !isReadOnlyField(f) && f.kind !== 'action'
}

const POSITIVE = new Set(['radius', 'tube', 'majorLen', 'customScale', 'spacing', 'd1', 'd2'])

/**
 * Motivo por el que `value` no vale para el campo `key` de `e` (null si vale). Un valor inválido no cambia nada:
 * la paleta vuelve a mostrar el actual y lo avisa.
 */
export function fieldError(e: Entity, key: string, value: number | string | boolean): string | null {
  const f = entityFields(e).find((x) => x.key === key)
  if (!f || isReadOnlyField(f) || f.kind === 'action') return 'read-only'
  if (f.kind === 'number') {
    const n = typeof value === 'number' ? value : Number(value)
    if ((typeof value === 'string' && value.trim() === '') || typeof value === 'boolean' || !Number.isFinite(n)) return 'not a number'
    if (POSITIVE.has(key) && !(n > 0)) return 'must be greater than 0'
    if (key === 'ratio' && !(n > 0 && n <= 1)) return 'must be greater than 0 and at most 1'
    if ((key === 'segments' || key === 'sides') && n < 3) return 'must be 3 or more'
    if ((key === 'radiusTop' || key === 'globalWidth') && n < 0) return 'must be 0 or more'
    if (key === 'fade' && (n < 0 || n > 100)) return 'must be between 0 and 100'
    if (key === 'scale' && !(n > 0)) return 'must be greater than 0'
    if (key.startsWith('scale.') && n === 0) return 'cannot be 0'
    if (key.startsWith('dim.') && n < 0) return 'must be 0 or more'
    if (e.type === 'SOLID3D' && key === 'angleDeg' && !(n > 0 && n <= 360)) return 'must be greater than 0 and at most 360'
    const sized = e.type === 'TEXT' || e.type === 'ATTDEF' || e.type === 'NOTE' || e.type === 'VIEWPORT'
    if (sized && (key === 'height' || key === 'width') && !(n > 0)) return 'must be greater than 0'
    if ((e.type === 'RECTANGLE' || e.type === 'SOLID3D') && (key === 'width' || key === 'height' || key === 'depth') && n === 0) return 'cannot be 0'
  } else if (f.kind === 'text') {
    if ((key === 'text' && e.type === 'TEXT') || key === 'tag') {
      if (!String(value).trim()) return 'cannot be empty'
    }
  } else if (f.kind === 'enum') {
    if (!f.options.includes(String(value))) return 'is not one of the options'
  }
  return null
}

/**
 * Aplica el campo a todas las entidades que lo admiten con ese valor (in-place; `dryRun` sobre copias) y devuelve
 * cuántas cambiaron: 0 = no hay nada que deshacer.
 */
export function applyFieldAll(ents: Entity[], key: string, value: number | string | boolean, dryRun = false): number {
  let n = 0
  for (const e of ents) {
    if (fieldError(e, key, value)) continue
    const before = JSON.stringify(e.props)
    const target = dryRun ? structuredClone(e) : e
    applyField(target, key, value)
    if (JSON.stringify(target.props) !== before) n++
  }
  return n
}

export type CommonKey = 'color' | 'layer' | 'lineType' | 'ltScale' | 'lineWeight' | 'transparency'

export interface CommonDeps {
  /** Carga (o encuentra) un tipo de línea por nombre; false si no existe. */
  loadLinetype: (name: string) => boolean
  layerExists: (id: string) => boolean
}

/** Las propiedades generales de una entidad (las únicas que toca `applyCommon`). */
const commonSnap = (e: Entity): unknown[] => [e.layer, e.color, e.lineType, e.ltScale, e.lineWeight, e.transparency]
/** Igual que comparar su JSON: `undefined` y `null` valen lo mismo, y NaN es igual a NaN. */
const sameSnap = (a: unknown[], b: unknown[]): boolean =>
  a.every((x, i) => {
    const y = b[i]
    return (x ?? null) === (y ?? null) || (Number.isNaN(x) && Number.isNaN(y))
  })

/** Aplica una propiedad general a una entidad (in-place). Devuelve si cambió. */
export function applyCommon(e: Entity, key: CommonKey, value: string | number, deps: CommonDeps): boolean {
  const before = commonSnap(e)
  if (key === 'color') {
    // 'BYLAYER' (o vacío) vuelve al color de la capa.
    const c = String(value)
    if (!c || c.toUpperCase() === BYLAYER) delete e.color
    else if (c.toUpperCase() === BYBLOCK) e.color = BYBLOCK // el de la inserción, dentro de un bloque
    else e.color = c.toLowerCase()
  } else if (key === 'layer') {
    if (deps.layerExists(String(value))) e.layer = String(value)
  } else if (key === 'lineWeight') {
    const v = Number(value)
    if (!Number.isFinite(v)) return false
    if (v < 0) delete e.lineWeight
    else e.lineWeight = v
  } else if (key === 'transparency') {
    // En % (0–90, como el CAD clásico); se guarda 0–1.
    const v = Number(value)
    if (!(v >= 0 && v <= 90)) return false
    if (v === 0) delete e.transparency
    else e.transparency = v / 100
  } else if (!supportsLinetype(e)) {
    return false // el tipo de línea no se dibuja en este objeto
  } else if (key === 'ltScale') {
    const v = Number(value)
    if (!(v > 0)) return false
    if (v === 1) delete e.ltScale
    else e.ltScale = v
  } else {
    const up = String(value).toUpperCase()
    if (up === BYLAYER) delete e.lineType
    else if (up === BYBLOCK) e.lineType = BYBLOCK
    else if (deps.loadLinetype(up)) e.lineType = up
  }
  return !sameSnap(commonSnap(e), before)
}

/**
 * `applyCommon` para varias (`dryRun` sobre copias); devuelve cuántas cambiaron. La copia es de primer nivel:
 * `applyCommon` solo cambia campos de la entidad, no sus `props` (copiar todo costaba más que el cambio).
 */
export function applyCommonAll(ents: Entity[], key: CommonKey, value: string | number, deps: CommonDeps, dryRun = false): number {
  let n = 0
  for (const e of ents) if (applyCommon(dryRun ? { ...e } : e, key, value, deps)) n++
  return n
}

const same = (a: unknown, b: unknown): boolean =>
  typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a)) : a === b

/** Valor común de todas (null si difieren). */
function common<T>(ents: Entity[], f: (e: Entity) => T): T | null {
  const v = f(ents[0])
  return ents.every((e) => same(f(e), v)) ? v : null
}

function generalRows(ents: Entity[], ctx: GridCtx, locked: boolean): GridRow[] {
  const lt = common(ents, (e) => (e.lineType ?? BYLAYER).toUpperCase())
  const ltNames = [BYLAYER, BYBLOCK, ...ctx.linetypes.map((n) => n.toUpperCase()).filter((n) => n !== BYLAYER && n !== BYBLOCK)]
  if (lt !== null && !ltNames.includes(lt)) ltNames.push(lt)
  const lw = common(ents, (e) => e.lineWeight ?? -1)
  const lwValues = [-1, ...LINEWEIGHTS]
  if (lw !== null && !lwValues.includes(lw)) lwValues.push(lw)
  const layer = common(ents, (e) => e.layer)
  const layers = ctx.layers.filter((l) => !isViewLayerName(l.name) || ents.some((e) => e.layer === l.id))
  const ltRO = locked || !ents.every(supportsLinetype)
  const row = (r: Omit<GridRow, 'cat' | 'scope'>): GridRow => ({ cat: 'General', scope: 'common', ...r })
  return [
    row({ key: 'color', label: 'Color', kind: 'color', value: common(ents, (e) => e.color ?? BYLAYER), readOnly: locked }),
    row({ key: 'layer', label: 'Layer', kind: 'enum', value: layer, readOnly: locked, options: layers.map((l) => ({ value: l.id, label: l.name })) }),
    row({ key: 'lineType', label: 'Linetype', kind: 'enum', value: lt, readOnly: ltRO, options: ltNames.map((n) => ({ value: n, label: linetypeLabel(n) })) }),
    row({ key: 'ltScale', label: 'Linetype scale', kind: 'number', value: common(ents, (e) => e.ltScale ?? 1), readOnly: ltRO }),
    row({
      key: 'lineWeight',
      label: 'Lineweight',
      kind: 'enum',
      value: lw === null ? null : String(lw),
      readOnly: locked,
      options: lwValues.map((v) => ({ value: String(v), label: v === -2 ? 'ByBlock' : lineweightLabel(v) })),
    }),
    row({ key: 'transparency', label: 'Transparency', kind: 'number', value: common(ents, (e) => Math.round((e.transparency ?? 0) * 100)), readOnly: locked }),
  ]
}

function fieldRows(ents: Entity[], locked: boolean): GridRow[] {
  const per = ents.map((e) => entityFields(e))
  const rows: GridRow[] = []
  for (const f of per[0]) {
    const fs = per.map((list) => list.find((x) => x.key === f.key && x.kind === f.kind))
    if (fs.some((x) => !x)) continue // no es de todas (p. ej. atributos distintos)
    const varies = !fs.every((x) => same(x!.value, f.value))
    const action = f.kind === 'action'
    rows.push({
      key: f.key,
      label: f.label,
      cat: categoryOf(ents[0].type, f.key),
      scope: 'field',
      // Una acción (cargar una imagen) es para un objeto; con varios queda el valor, de sólo lectura.
      kind: action && ents.length > 1 ? 'text' : f.kind,
      value: varies ? null : f.value,
      // Una acción corre un comando (no edita un campo): activa con un solo objeto, aunque su clave sea `_…`.
      readOnly: locked || (action ? ents.length > 1 : isReadOnlyField(f)),
      ...(f.kind === 'enum' ? { options: f.options.map((o) => ({ value: o, label: o })) } : {}),
      ...(f.kind === 'action' ? { button: f.button, command: f.command } : {}),
    })
  }
  return rows
}

/** Arma la grilla para la selección `all` con el tipo elegido `filter` (`ALL` o la clave de `typeLabel`). */
export function propertyGrid(all: Entity[], filter: string, ctx: GridCtx): PropertyGrid {
  const counts = new Map<string, number>()
  for (const e of all) counts.set(typeLabel(e), (counts.get(typeLabel(e)) ?? 0) + 1)
  const groups = [...counts.entries()]
  const types: GridType[] =
    groups.length > 1
      ? [{ key: ALL, label: `All (${all.length})`, count: all.length }, ...groups.map(([k, n]) => ({ key: k, label: `${gridTypeLabel(k)} (${n})`, count: n }))]
      : groups.map(([k, n]) => ({ key: k, label: n > 1 ? `${gridTypeLabel(k)} (${n})` : gridTypeLabel(k), count: n }))
  const pick = types.some((t) => t.key === filter) ? filter : types[0]?.key ?? ALL
  const ents = pick === ALL ? all : all.filter((e) => typeLabel(e) === pick)
  if (!ents.length) return { types, filter: pick, ents, categories: [], locked: false, dimensions: false }
  const lockedIds = new Set(ctx.layers.filter((l) => l.locked).map((l) => l.id))
  const locked = ents.some((e) => lockedIds.has(e.layer))
  const oneType = new Set(ents.map(typeLabel)).size === 1
  const dimensions = ents.every((e) => e.type === 'DIMENSION')
  const rows = [...generalRows(ents, ctx, locked), ...(oneType && !dimensions ? fieldRows(ents, locked) : [])]
  if (locked) rows.push({ key: '_locked', label: 'Layer locked', cat: 'Misc', scope: 'common', kind: 'text', value: 'Yes', readOnly: true })
  const categories = GRID_CATS.map((name) => ({ name, rows: rows.filter((r) => r.cat === name) })).filter((c) => c.rows.length > 0)
  return { types, filter: pick, ents, categories, locked, dimensions }
}
