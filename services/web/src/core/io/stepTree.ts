import type { BlockDef, Entity, Layer, SolidProps } from '../document/types'
import { expandEntities, pointMap } from '../editing/block'
import { affineDet, affineOf, isSimilarity, type Affine } from '../geom/affine'
import { BYBLOCK } from '../linetype/linetypes'

/**
 * El ensamble de un dibujo para escribirlo en STEP: una definición por bloque con contenido 3D (sus sólidos
 * propios y sus componentes), las inserciones de primer nivel y los sólidos sueltos. Es puro (sin núcleo): el hilo del
 * STEP lo recibe tal cual y lo escribe con `writeStepAssembly`.
 */

/** Color 0–1. */
export type Rgb = [number, number, number]

/** Un sólido de una definición (en sus coordenadas) o del dibujo, con su color si lo fija. */
export interface StepTreeSolid {
  props: SolidProps
  color?: Rgb
}

/** Una instancia: la definición que usa (índice en `defs`), su ubicación rígida (unidades del dibujo) y su color. */
export interface StepComponent {
  def: number
  m: Affine
  color?: Rgb
}

/** Un bloque con contenido 3D: pieza (sólo sólidos) o ensamble (con componentes). */
export interface StepDef {
  name: string
  solids: StepTreeSolid[]
  children: StepComponent[]
}

export interface StepAssembly {
  /** Nombre del producto raíz (el del dibujo). */
  name: string
  /** De abajo hacia arriba: un componente siempre apunta a una definición anterior. */
  defs: StepDef[]
  /** Inserciones de primer nivel. */
  roots: StepComponent[]
  /** Sólidos sueltos de primer nivel (y los de inserciones expandidas), cada uno una pieza con nombre. */
  loose: Array<StepTreeSolid & { name: string }>
  /** Inserciones expandidas por no ser rígidas (escala o simetría: STEP sólo ubica piezas sin deformarlas). */
  baked: number
  /** Mallas que quedan fuera (STEP lleva sólidos), contando cada instancia. */
  meshes: number
}

const LAYER0 = '0'

const rgbOf = (c: string | undefined): Rgb | undefined =>
  c && /^#[0-9a-f]{6}$/i.test(c) ? ([1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255) as Rgb) : undefined

/** ¿Giro propio sin escala ni simetría? Lo único que admite la ubicación de un componente de STEP. */
export function isRigid(m: Affine, tol = 1e-9): boolean {
  return isSimilarity(m, tol) && Math.abs(affineDet(m) - 1) <= tol
}

/** Matriz de una inserción (bloque → padre). */
export const insertAffine = (e: Entity & { type: 'INSERT' }): Affine => affineOf(pointMap(e.props))

/**
 * El ensamble de `entities` (el espacio modelo o el bloque abierto) para STEP.
 *
 * Colores (los que se ven en Cota): un color propio (`#rrggbb`) va tal cual; «por bloque», o «por capa» en la capa 0
 * dentro de un bloque, no fija ninguno (manda el de la instancia); «por capa» en otra capa, el de la capa. En el primer
 * nivel, todo lo que no tiene color propio toma el de su capa.
 */
export function stepAssemblyOf(entities: Entity[], blocks: BlockDef[] | undefined, layers: Layer[], name: string): StepAssembly {
  const byName = new Map((blocks ?? []).map((b) => [b.name, b]))
  const layerColor = new Map(layers.map((l) => [l.id, l.color]))
  const defs: StepDef[] = []
  /** Índice de cada bloque en `defs` (-1: sin contenido 3D). */
  const index = new Map<string, number>()
  /** Bloques en curso (un ciclo se corta). */
  const open = new Set<string>()
  /** Mallas por bloque, contando sus anidados. */
  const meshMemo = new Map<string, number>()
  let baked = 0

  const colorOf = (e: Entity, inBlock: boolean): Rgb | undefined => {
    const own = rgbOf(e.color)
    if (own) return own
    if (inBlock && (e.color === BYBLOCK || e.layer === LAYER0)) return undefined
    return rgbOf(layerColor.get(e.layer))
  }
  const withColor = <T extends object>(o: T, c: Rgb | undefined): T & { color?: Rgb } => (c ? { ...o, color: c } : o)

  const meshesOf = (block: string): number => {
    const have = meshMemo.get(block)
    if (have !== undefined) return have
    meshMemo.set(block, 0) // ciclo
    const n = (byName.get(block)?.entities ?? []).reduce((s, e) => s + (e.type === 'MESH3D' ? 1 : e.type === 'INSERT' && !e.props.view ? meshesOf(e.props.name) : 0), 0)
    meshMemo.set(block, n)
    return n
  }

  /** Una inserción dentro de un padre: un componente o, si no es rígida, sus sólidos ya ubicados (`onBaked`). */
  const component = (e: Entity & { type: 'INSERT' }, children: StepComponent[], inBlock: boolean, onBaked: (flat: Array<Entity & { type: 'SOLID3D' }>) => void): void => {
    if (e.props.view) return
    const m = insertAffine(e)
    if (isRigid(m)) {
      const d = defOf(e.props.name)
      if (d >= 0) children.push(withColor({ def: d, m }, colorOf(e, inBlock)))
      return
    }
    const flat = expandEntities([e], blocks).filter((x): x is Entity & { type: 'SOLID3D' } => x.type === 'SOLID3D')
    if (!flat.length) return
    baked++
    onBaked(flat)
  }

  function defOf(block: string): number {
    const have = index.get(block)
    if (have !== undefined) return have
    const b = byName.get(block)
    if (!b || open.has(block)) return -1
    open.add(block)
    const def: StepDef = { name: block, solids: [], children: [] }
    for (const e of b.entities) {
      if (e.type === 'SOLID3D') def.solids.push(withColor({ props: e.props }, colorOf(e, true)))
      else if (e.type === 'INSERT') component(e, def.children, true, (flat) => flat.forEach((x) => def.solids.push(withColor({ props: x.props }, colorOf(x, true)))))
    }
    open.delete(block)
    const i = def.solids.length || def.children.length ? defs.push(def) - 1 : -1
    index.set(block, i)
    return i
  }

  const roots: StepComponent[] = []
  const loose: StepAssembly['loose'] = []
  let meshes = 0
  let n = 0
  for (const e of entities) {
    if (e.type === 'MESH3D') meshes++
    else if (e.type === 'SOLID3D') loose.push(withColor({ props: e.props, name: `Solid ${++n}` }, colorOf(e, false)))
    else if (e.type === 'INSERT' && !e.props.view) {
      meshes += meshesOf(e.props.name)
      const block = e.props.name
      component(e, roots, false, (flat) => flat.forEach((x, i) => loose.push(withColor({ props: x.props, name: flat.length > 1 ? `${block} ${i + 1}` : block }, colorOf(x, false)))))
    }
  }
  return { name, defs, roots, loose, baked, meshes }
}

