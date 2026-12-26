import type { BlockDef, Entity } from '../document/types'
import { partFamily, partOf } from '../parts/library'

/**
 * Estructura de un ensamble de bloques e inserciones: el árbol de componentes, el conteo de inserciones por
 * bloque (`BCOUNT`) y la lista de piezas. Puro: lo usan el comando y el diálogo `ASSEMBLY`.
 *
 * Un componente es una inserción de un bloque con contenido 3D (sólidos o mallas, propios o de sus anidados). Las
 * vistas de dibujo (`INSERT` con `view`) no son componentes.
 */

export type ComponentKind = 'assembly' | 'part' | 'loose'

export interface AssemblyNode {
  /** Único en el árbol (ruta de ids y nombres). */
  key: string
  /** Nombre del bloque («Loose solids» para los sólidos sueltos). */
  name: string
  kind: ComponentKind
  /** Instancias bajo su padre (en el primer nivel, 1; en «Loose solids», cuántos hay). */
  qty: number
  /** Sólidos (y mallas) por unidad, con los de sus anidados. */
  solids: number
  /** Ids de primer nivel que lo contienen: sobre ellos actúan seleccionar, aislar y ocultar. */
  ids: string[]
  /** ¿Tiene componentes adentro? (se piden con `childNodes`). */
  expandable: boolean
}

/** Lo que se sabe de un bloque (se calcula una vez). */
interface BlockInfo {
  solids: number
  /** Componentes directos agrupados por bloque, en el orden en que aparecen. */
  groups: Array<{ name: string; qty: number }>
}

export interface AssemblyIndex {
  info(name: string): BlockInfo
}

const is3d = (e: Entity): boolean => e.type === 'SOLID3D' || e.type === 'MESH3D'
const isRef = (e: Entity): e is Entity & { type: 'INSERT' } => e.type === 'INSERT' && !e.props.view

/** Índice de los bloques del dibujo (con memoria; un ciclo cuenta como vacío). */
export function assemblyIndex(blocks: BlockDef[] | undefined): AssemblyIndex {
  const byName = new Map((blocks ?? []).map((b) => [b.name, b]))
  const memo = new Map<string, BlockInfo>()
  const info = (name: string): BlockInfo => {
    const have = memo.get(name)
    if (have) return have
    const out: BlockInfo = { solids: 0, groups: [] }
    memo.set(name, out) // ciclo: vacío mientras se arma
    const qty = new Map<string, number>()
    let solids = 0
    for (const e of byName.get(name)?.entities ?? []) {
      if (is3d(e)) solids++
      else if (isRef(e)) {
        const i = info(e.props.name)
        if (!i.solids) continue
        solids += i.solids
        qty.set(e.props.name, (qty.get(e.props.name) ?? 0) + 1)
      }
    }
    out.solids = solids
    out.groups = [...qty].map(([n, q]) => ({ name: n, qty: q }))
    return out
  }
  return { info }
}

const kindOf = (i: BlockInfo): ComponentKind => (i.groups.length ? 'assembly' : 'part')

/** Primer nivel: un nodo por componente (en el orden del dibujo) y uno con los sólidos sueltos, si los hay. */
export function topNodes(entities: Entity[], index: AssemblyIndex): AssemblyNode[] {
  const out: AssemblyNode[] = []
  const loose: string[] = []
  for (const e of entities) {
    if (is3d(e)) loose.push(e.id)
    else if (isRef(e)) {
      const i = index.info(e.props.name)
      if (i.solids) out.push({ key: e.id, name: e.props.name, kind: kindOf(i), qty: 1, solids: i.solids, ids: [e.id], expandable: i.groups.length > 0 })
    }
  }
  if (loose.length) out.push({ key: '*loose', name: 'Loose solids', kind: 'loose', qty: loose.length, solids: 1, ids: loose, expandable: false })
  return out
}

/** Hijos de un nodo: los componentes de su bloque agrupados por bloque, con su cantidad. */
export function childNodes(node: AssemblyNode, index: AssemblyIndex): AssemblyNode[] {
  if (node.kind === 'loose') return []
  return index.info(node.name).groups.map((g) => {
    const i = index.info(g.name)
    return { key: `${node.key}/${g.name}`, name: g.name, kind: kindOf(i), qty: g.qty, solids: i.solids, ids: node.ids, expandable: i.groups.length > 0 }
  })
}

/**
 * Inserciones por bloque, las anidadas multiplicadas por las de su padre (como `BCOUNT`). `only3d`: sólo los bloques
 * con contenido 3D (los de la lista de piezas). Devuelve los bloques en el orden en que aparecen.
 */
export function blockCounts(entities: Entity[], blocks: BlockDef[] | undefined, only3d = false): Map<string, number> {
  const index = assemblyIndex(blocks)
  const byName = new Map((blocks ?? []).map((b) => [b.name, b]))
  /** Inserciones directas de una lista (todas o las 3D), por nombre. */
  const direct = (list: Entity[]): Map<string, number> => {
    const m = new Map<string, number>()
    for (const e of list) if (isRef(e) && (!only3d || index.info(e.props.name).solids)) m.set(e.props.name, (m.get(e.props.name) ?? 0) + 1)
    return m
  }
  const memo = new Map<string, Map<string, number>>()
  const directOf = (name: string): Map<string, number> => {
    let m = memo.get(name)
    if (!m) memo.set(name, (m = direct(byName.get(name)?.entities ?? [])))
    return m
  }
  const totals = new Map<string, number>()
  // Orden topológico (padres antes que hijos) desde el primer nivel; un ciclo se corta.
  const order: string[] = []
  const state = new Map<string, 1 | 2>()
  const visit = (name: string) => {
    if (state.has(name)) return
    state.set(name, 1)
    for (const child of directOf(name).keys()) visit(child)
    state.set(name, 2)
    order.push(name)
  }
  const top = direct(entities)
  for (const name of top.keys()) visit(name)
  order.reverse()
  for (const [name, n] of top) totals.set(name, n)
  const pos = new Map(order.map((n, i) => [n, i]))
  for (const name of order) {
    const t = totals.get(name) ?? 0
    for (const [child, n] of directOf(name)) {
      // Una inserción que cierra un ciclo no se cuenta (el hijo ya está antes en el orden).
      if (pos.get(child)! <= pos.get(name)!) continue
      totals.set(child, (totals.get(child) ?? 0) + t * n)
    }
  }
  // En el orden en que aparecen (primero los del primer nivel).
  const seen = [...top.keys(), ...order.filter((n) => !top.has(n))]
  return new Map(seen.filter((n) => totals.has(n)).map((n) => [n, totals.get(n)!]))
}

export interface BomRow {
  item: number
  name: string
  kind: ComponentKind
  qty: number
  solids: number
  /** Si es una pieza estándar: lo que hace falta para pedirla. */
  part?: { standard: string; size: string; length?: number; description: string }
}

/** Norma, medida y descripción de un bloque de la biblioteca de piezas. */
function standardOf(def: BlockDef | undefined): BomRow['part'] {
  const r = partOf(def)
  const f = r && partFamily(r.family)
  return f ? { standard: f.standard, size: r.size, ...(r.length === undefined ? {} : { length: r.length }), description: f.name } : undefined
}

/** Lista de piezas: cada bloque con contenido 3D con su cantidad total y, al final, los sólidos sueltos. */
export function billOfMaterials(entities: Entity[], blocks: BlockDef[] | undefined): BomRow[] {
  const index = assemblyIndex(blocks)
  const byName = new Map((blocks ?? []).map((b) => [b.name, b]))
  const rows: BomRow[] = [...blockCounts(entities, blocks, true)].map(([name, qty], i) => {
    const info = index.info(name)
    const part = standardOf(byName.get(name))
    return { item: i + 1, name, kind: kindOf(info), qty, solids: info.solids, ...(part ? { part } : {}) }
  })
  const loose = entities.filter(is3d).length
  if (loose) rows.push({ item: rows.length + 1, name: 'Loose solids', kind: 'loose', qty: loose, solids: 1 })
  return rows
}

const csvCell = (v: string | number): string => (typeof v === 'string' && /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : String(v))

/** La lista de piezas como CSV (una fila de encabezado). Con piezas estándar suma norma, medida, largo en mm y descripción. */
export function bomCsv(rows: BomRow[]): string {
  const std = rows.some((r) => r.part)
  const head = ['Item', 'Name', 'Type', 'Quantity', 'Solids per unit', ...(std ? ['Standard', 'Size', 'Length (mm)', 'Description'] : [])]
  const extra = ({ part: p }: BomRow): Array<string | number> => (std ? [p?.standard ?? '', p?.size ?? '', p?.length ?? '', p?.description ?? ''] : [])
  return [head, ...rows.map((r) => [r.item, r.name, r.kind, r.qty, r.solids, ...extra(r)])].map((r) => r.map(csvCell).join(',')).join('\n') + '\n'
}
