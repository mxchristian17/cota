import type { DocumentModel } from '../core/document/DocumentModel'
import type { Entity } from '../core/document/types'
import type { Vec3 } from '../core/math'
import { paperSizeMm } from '../core/layout/paper'
import { box3, data, n, objectLine, p3 } from './describe'

/**
 * Contexto de escena bajo demanda: cajas virtuales por conversación que acotan lo que el agente ve.
 * Con cajas, `get_drawing` resume lo de adentro y cuenta lo de afuera, `query_objects` busca adentro y pagina,
 * `capture_view` las encuadra y `run_commands` lista sólo lo de adentro. Las cajas no limitan lo que hacen los
 * comandos: sólo lo que se le muestra al modelo (y lo que paga en tokens).
 */
export interface ContextBox {
  /** `B1`, `B2`…: el orden en que se fijaron. */
  id: string
  min: Vec3
  max: Vec3
  /** Rótulo opcional (lo pone el usuario o el agente). */
  name?: string
}

/** Dónde viven las cajas de la conversación: el panel las guarda en su `meta`; la eval y los tests, en memoria. */
export interface AgentContext {
  boxes(): ContextBox[]
  setBoxes(boxes: ContextBox[]): void
}

export const MAX_BOXES = 8
/** Tope de la salida de `get_drawing` (≈ tokens: 4 caracteres por token). */
export const DRAWING_MAX_TOKENS = 2000
/** Desde cuántos objetos `get_drawing` sugiere trabajar por regiones. */
export const LARGE_SCENE = 1000
/** Filas y columnas de la grilla de `list_regions`. */
const REGION_GRID = 4
const MAX_LAYERS = 40
const MAX_TYPES = 15

/** Tokens aproximados de un texto (4 caracteres por token, como estiman los proveedores para el inglés). */
export const approxTokens = (s: string): number => Math.ceil(s.length / 4)

export function memoryContext(initial: ContextBox[] = []): AgentContext {
  let list = initial
  return {
    boxes: () => list,
    setBoxes: (b) => {
      list = b
    },
  }
}

/** Una caja como la pide la herramienta o el comando: dos esquinas opuestas en cualquier orden. */
export interface BoxInput {
  min: number[]
  max: number[]
  name?: string
}

/** Valida y ordena las cajas pedidas (ids `B1`…); devuelve el problema si alguna no sirve. */
export function makeBoxes(input: readonly BoxInput[]): ContextBox[] | string {
  if (!input.length) return 'Give at least one box, or clear: true to remove them.'
  if (input.length > MAX_BOXES) return `At most ${MAX_BOXES} boxes.`
  const out: ContextBox[] = []
  for (const [i, b] of input.entries()) {
    const lo = [0, 1, 2].map((k) => Math.min(b.min[k], b.max[k])) as Vec3
    const hi = [0, 1, 2].map((k) => Math.max(b.min[k], b.max[k])) as Vec3
    if (![...lo, ...hi].every(Number.isFinite)) return `Box ${i + 1} has coordinates that are not finite numbers.`
    if (hi[0] - lo[0] <= 0 && hi[1] - lo[1] <= 0) return `Box ${i + 1} has no width and no height: give two opposite corners.`
    const name = b.name?.trim().slice(0, 40)
    out.push({ id: `B${i + 1}`, min: lo, max: hi, ...(name ? { name } : {}) })
  }
  return out
}

/** Caja alrededor de unos objetos, con un margen del 2 % de su tamaño (al menos 1 unidad); null si no hay ninguno. */
export function boxAround(doc: DocumentModel, ids: readonly string[]): BoxInput | null {
  const want = new Set(ids)
  const ext = extentsOf(doc.entities.filter((e) => want.has(e.id)).map(box3))
  if (!ext) return null
  const pad = Math.max(1, 0.02 * Math.max(...[0, 1, 2].map((k) => ext[1][k] - ext[0][k])))
  return { min: ext[0].map((v) => v - pad), max: ext[1].map((v) => v + pad) }
}

/** Ventana de dos esquinas (AGENTBOX): si las dos tienen el mismo z, la caja abarca en z todo el dibujo. */
export function windowBox(doc: DocumentModel, a: Vec3, b: Vec3): BoxInput {
  if (Math.abs(a[2] - b[2]) > 1e-9) return { min: a, max: b }
  const ext = extentsOf(doc.entities.map(box3))
  const lo = Math.min(a[2], ext?.[0][2] ?? a[2])
  const hi = Math.max(a[2], ext?.[1][2] ?? a[2])
  return { min: [a[0], a[1], lo], max: [b[0], b[1], hi] }
}

/** Caja que envuelve todas (para encuadrar la vista); null sin cajas. */
export function unionBox(boxes: readonly ContextBox[]): { min: Vec3; max: Vec3 } | null {
  if (!boxes.length) return null
  const min = [0, 1, 2].map((k) => Math.min(...boxes.map((b) => b.min[k]))) as Vec3
  const max = [0, 1, 2].map((k) => Math.max(...boxes.map((b) => b.max[k]))) as Vec3
  return { min, max }
}

/** ¿La caja envolvente toca la caja? (la misma regla que el filtro `box` de `query_objects`) */
export function touches([lo, hi]: [Vec3, Vec3], box: { min: number[]; max: number[] }): boolean {
  return [0, 1, 2].every((k) => hi[k] >= box.min[k] - 1e-9 && lo[k] <= box.max[k] + 1e-9)
}

/** ¿El objeto toca alguna de las cajas? */
export const inBoxes = (e: Entity, boxes: readonly ContextBox[]): boolean => {
  const b = box3(e)
  return boxes.some((x) => touches(b, x))
}

/** Una caja en una línea: `B1 ⟦rueda⟧ 0,0,0 .. 100,50,0`. */
export const boxText = (b: ContextBox): string => `${b.id}${b.name ? ` ${data(b.name, 40)}` : ''} ${p3(b.min)} .. ${p3(b.max)}`

/** Extensión de una lista de cajas envolventes; null si está vacía. */
function extentsOf(list: ReadonlyArray<[Vec3, Vec3]>): [Vec3, Vec3] | null {
  if (!list.length) return null
  const lo: Vec3 = [Infinity, Infinity, Infinity]
  const hi: Vec3 = [-Infinity, -Infinity, -Infinity]
  for (const [a, b] of list)
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], a[k])
      hi[k] = Math.max(hi[k], b[k])
    }
  return [lo, hi]
}

const extText = (ext: [Vec3, Vec3] | null): string => (ext ? `${p3(ext[0])} .. ${p3(ext[1])}` : 'empty')

/** Cantidades por tipo, de mayor a menor, con tope. */
function countText(list: readonly Entity[]): string {
  const counts = new Map<string, number>()
  for (const e of list) counts.set(e.type, (counts.get(e.type) ?? 0) + 1)
  const sorted = [...counts].sort((a, b) => b[1] - a[1])
  const shown = sorted.slice(0, MAX_TYPES).map(([k, v]) => `${k} ${v}`)
  return sorted.length ? `${shown.join(', ')}${sorted.length > MAX_TYPES ? `, …${sorted.length - MAX_TYPES} more types` : ''}` : 'none'
}

/** Corta un texto al tope de tokens, por líneas, y lo dice. */
export function capTokens(text: string, max: number, hint: string): string {
  if (approxTokens(text) <= max) return text
  const room = max * 4 - hint.length - 2
  const lines: string[] = []
  let used = 0
  for (const line of text.split('\n')) {
    const cut = line.length > room - used ? `${line.slice(0, Math.max(0, room - used - 1))}…` : line
    lines.push(cut)
    used += cut.length + 1
    if (used >= room) break
  }
  return [...lines, hint].join('\n')
}

/** Resumen del dibujo para `get_drawing`, acotado por las cajas y con tope de tokens. */
export function drawingSummary(doc: DocumentModel, ucs: string | null, boxes: readonly ContextBox[]): string {
  const lay = doc.activeLayout
  const sheet = lay ? paperSizeMm(lay.pageSetup) : null
  const space = lay && sheet ? `layout "${lay.name}" (sheet ${n(sheet.width)}×${n(sheet.height)} mm, origin at its lower left corner; the title block sits at the lower right)` : 'Model'
  const layers = doc.layers.map((l) => `${l.name}${l.id === doc.currentLayer ? ' (current)' : ''}${l.visible === false ? ' (off)' : ''}`)
  const layerText = `${layers.slice(0, MAX_LAYERS).join(', ')}${layers.length > MAX_LAYERS ? `, …${layers.length - MAX_LAYERS} more (query_objects with layer to look at one)` : ''}`
  const all = doc.entities.map((e) => [e, box3(e)] as const)
  const head = [`Units: ${doc.units}`, `Space: ${space}`, `UCS: ${ucs ?? 'unnamed (not World)'}`, `Layers: ${layerText}`]
  const layouts = doc.layouts.map((l) => l.name)
  const tail = `Layouts: ${layouts.slice(0, 20).join(', ') || 'none'}${layouts.length > 20 ? `, …${layouts.length - 20} more` : ''}`
  let body: string[]
  if (boxes.length) {
    const inside = all.filter(([, b]) => boxes.some((x) => touches(b, x)))
    body = [
      `Context boxes (you only see what touches them; set_context_boxes with clear: true to see everything): ${boxes.map(boxText).join('; ')}`,
      `Objects inside the boxes: ${countText(inside.map(([e]) => e))}`,
      `Objects outside the boxes: ${all.length - inside.length} (not listed)`,
      `Extents inside the boxes: ${extText(extentsOf(inside.map(([, b]) => b)))}`,
      `Extents of the whole drawing: ${extText(extentsOf(all.map(([, b]) => b)))}`,
    ]
  } else {
    body = [`Objects: ${countText(all.map(([e]) => e))}`, `Extents: ${extText(extentsOf(all.map(([, b]) => b)))}`]
    if (all.length >= LARGE_SCENE) body.push(`Large drawing (${all.length} objects): call list_regions and set_context_boxes to work on one part of it.`)
  }
  return capTokens([...head, ...body, tail].join('\n'), DRAWING_MAX_TOKENS, '…(cut to stay within about 2000 tokens)')
}

export interface QueryArgs {
  box?: { min: number[]; max: number[] }
  types?: string[]
  layer?: string
  limit?: number
  offset?: number
}

/** `query_objects`: filtra (también por las cajas de contexto) y pagina. */
export function queryObjects(doc: DocumentModel, args: QueryArgs, boxes: readonly ContextBox[], layerName: (id: string) => string): string {
  const types = args.types?.map((t) => t.toUpperCase())
  const layer = args.layer?.toLowerCase()
  const limit = Math.max(1, Math.min(500, Math.floor(Number(args.limit ?? 100))))
  const offset = Math.max(0, Math.floor(Number(args.offset ?? 0)))
  let outside = 0
  const hit = doc.entities.filter((e) => {
    if (types?.length && !types.includes(e.type)) return false
    if (layer && layerName(e.layer).toLowerCase() !== layer) return false
    if (!args.box && !boxes.length) return true
    const b = box3(e)
    if (args.box && !touches(b, args.box)) return false
    if (boxes.length && !boxes.some((x) => touches(b, x))) {
      outside++
      return false
    }
    return true
  })
  const page = hit.slice(offset, offset + limit)
  const where = boxes.length ? ` inside the context boxes (${outside} more outside, not listed)` : ''
  const range = hit.length > page.length ? `; showing ${page.length ? `${offset + 1}–${offset + page.length}` : 'none'}` : ''
  const next = offset + page.length < hit.length ? [`…more: call again with offset ${offset + page.length}`] : []
  return [`${hit.length} object(s)${where}${range}:`, ...page.map((e) => objectLine(e, layerName(e.layer))), ...next].join('\n')
}

/**
 * `list_regions`: el dibujo (o la caja pedida) en una grilla de 4 × 4 sobre su extensión; cada celda con objetos es una
 * región con su caja ajustada, cantidades y capas. Sirve para elegir cajas de contexto sin leer los objetos; una
 * región muy poblada se vuelve a partir pidiendo `list_regions` con su caja.
 */
export function listRegions(doc: DocumentModel, layerName: (id: string) => string, within?: { min: number[]; max: number[] }): string {
  const items = doc.entities.map((e) => [e, box3(e)] as const).filter(([, b]) => !within || touches(b, within))
  const ext = extentsOf(items.map(([, b]) => b))
  if (!ext) return within ? 'No objects in that box.' : 'The drawing is empty.'
  const [lo, hi] = ext
  const size = [hi[0] - lo[0], hi[1] - lo[1]]
  const cells = new Map<number, Array<readonly [Entity, [Vec3, Vec3]]>>()
  for (const it of items) {
    const [a, b] = it[1]
    const cell = (k: 0 | 1) => (size[k] > 0 ? Math.min(REGION_GRID - 1, Math.floor((((a[k] + b[k]) / 2 - lo[k]) / size[k]) * REGION_GRID)) : 0)
    const key = cell(1) * REGION_GRID + cell(0)
    cells.set(key, [...(cells.get(key) ?? []), it])
  }
  const lines = [...cells.entries()]
    .sort((x, y) => x[0] - y[0])
    .map(([key, list], i) => {
      const box = extentsOf(list.map(([, b]) => b))!
      const lays = [...new Set(list.map(([e]) => layerName(e.layer)))]
      const layText = `${lays.slice(0, 5).join(', ')}${lays.length > 5 ? `, …${lays.length - 5} more` : ''}`
      return `R${i + 1} (row ${Math.floor(key / REGION_GRID) + 1}, column ${(key % REGION_GRID) + 1}) | box ${extText(box)} | ${list.length} object(s): ${countText(list.map(([e]) => e))} | layers: ${layText}`
    })
  const head = `${items.length} object(s)${within ? ' touching that box' : ''}, extents ${extText(ext)}, in a ${REGION_GRID}×${REGION_GRID} grid (row 1 is the bottom, column 1 the left). Each region's box is the tight box of its objects:`
  return capTokens([head, ...lines, 'Use a region box with set_context_boxes, or call list_regions with a box to split a crowded region.'].join('\n'), DRAWING_MAX_TOKENS, '…(cut to stay within about 2000 tokens)')
}
