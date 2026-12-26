import type { DocumentModel } from '../document/DocumentModel'
import type { BlockDef, PartRecipe, SolidProps } from '../document/types'
import { scaleSolid } from '../editing/solid'
import { unitToMm } from '../layout/scale'
import { boltThread, HEX, HEX_FULL_LENGTHS, HEX_PARTIAL_LENGTHS, LENGTHS, METRIC, SOCKET, SOCKET_LENGTHS, socketThread, WASHER, type Metric } from './tables'
import { coarse, hexBolt, hexNut, plainWasher, socketScrew } from './shapes'

/**
 * Biblioteca de piezas estándar. Cada pieza es un bloque: su nombre es la designación, su contenido son sólidos comunes y `BlockDef.part` guarda con qué se armó. Así ya funciona
 * con todo lo que trabaja con bloques: lista de piezas, uniones, vistas, STEP y DWG.
 */
export const PART_GROUPS = ['Bolts & screws', 'Nuts', 'Washers'] as const
export type PartGroup = (typeof PART_GROUPS)[number]

export interface PartFamily {
  id: string
  /** Norma, como va en la designación. */
  standard: string
  name: string
  group: PartGroup
  /** Otros nombres con los que se la busca, también en español. */
  also: string
  /** Va en un agujero, o se enhebra en una espiga. */
  fits: 'hole' | 'shaft'
  sizes: readonly string[]
  /** Largos normales de una medida, en mm; sin esto, la pieza no tiene largo. */
  lengths?(size: string): number[]
  /** Lo que se mira en la mesa de trabajo: la llave, el alto, la rosca. En mm. */
  facts(size: string, length: number): Array<[label: string, value: number]>
  build(size: string, length: number): SolidProps[]
}

const sizes = METRIC.map((d) => `M${d}`)
const metric = (size: string): Metric => Number(size.slice(1)) as Metric
const between = (table: Record<Metric, [number, number]>) => (size: string): number[] => {
  const [from, to] = table[metric(size)]
  return LENGTHS.filter((l) => l >= from && l <= to)
}

const pitch = (size: string): [string, number] => ['Pitch', coarse(metric(size)).pitch]
const hexFacts = (size: string): Array<[string, number]> => [['Wrench', HEX[metric(size)].s], ['Head height', HEX[metric(size)].k], pitch(size)]

export const FAMILIES: readonly PartFamily[] = [
  { id: 'ISO4014', standard: 'ISO 4014', name: 'Hexagon head bolt', group: 'Bolts & screws', also: 'hex partially threaded bulón tornillo cabeza hexagonal', fits: 'hole', sizes, lengths: between(HEX_PARTIAL_LENGTHS), facts: (s, l) => [...hexFacts(s), ['Thread', boltThread(metric(s), l)]], build: (s, l) => [hexBolt(metric(s), l, boltThread(metric(s), l))] },
  { id: 'ISO4017', standard: 'ISO 4017', name: 'Hexagon head screw, fully threaded', group: 'Bolts & screws', also: 'hex bolt bulón tornillo cabeza hexagonal rosca total', fits: 'hole', sizes, lengths: between(HEX_FULL_LENGTHS), facts: hexFacts, build: (s, l) => [hexBolt(metric(s), l, l)] },
  { id: 'ISO4762', standard: 'ISO 4762', name: 'Hexagon socket head cap screw', group: 'Bolts & screws', also: 'allen bolt tornillo cilíndrica', fits: 'hole', sizes, lengths: between(SOCKET_LENGTHS), facts: (s, l) => [['Hex key', SOCKET[metric(s)].s], ['Head', SOCKET[metric(s)].dk], pitch(s), ['Thread', Math.min(l, socketThread(metric(s)))]], build: (s, l) => [socketScrew(metric(s), l, socketThread(metric(s)))] },
  { id: 'ISO4032', standard: 'ISO 4032', name: 'Hexagon nut', group: 'Nuts', also: 'hex tuerca hexagonal', fits: 'shaft', sizes, facts: (s) => [['Wrench', HEX[metric(s)].s], ['Height', HEX[metric(s)].m], pitch(s)], build: (s) => [hexNut(metric(s))] },
  { id: 'ISO7089', standard: 'ISO 7089', name: 'Plain washer', group: 'Washers', also: 'flat arandela plana', fits: 'shaft', sizes, facts: (s) => [['Hole', WASHER[metric(s)].d1], ['Outside', WASHER[metric(s)].d2], ['Thickness', WASHER[metric(s)].h]], build: (s) => [plainWasher(metric(s))] },
]

export const partFamily = (id: string): PartFamily | undefined => FAMILIES.find((f) => f.id === id)

/** ¿Es una pieza que se puede armar? Un largo fuera de la serie vale: hay quien corta un tornillo a medida. */
function checked(r: PartRecipe | undefined): { family: PartFamily; size: string; length: number } | null {
  const family = r && partFamily(r.family)
  if (!family?.sizes.includes(r!.size)) return null
  if (!family.lengths) return { family, size: r!.size, length: 0 }
  const length = Number(r!.length)
  const all = family.lengths(r!.size)
  return length >= all[0] && length <= all[all.length - 1] ? { family, size: r!.size, length } : null
}

/** ¿Es una pieza de esta biblioteca, tal como está escrita? */
export const isPart = (r: PartRecipe | undefined): r is PartRecipe => !!checked(r)

/** La receta de un bloque, si es una pieza de esta biblioteca; null también si la guardó una versión con piezas que ésta no tiene. */
export const partOf = (def: BlockDef | undefined): PartRecipe | null => (checked(def?.part) ? def!.part! : null)

/** Designación: `ISO 4017 - M8 x 40`. */
export function designation(r: PartRecipe): string {
  const p = checked(r)
  if (!p) throw new Error(`Unknown standard part: ${r.family} ${r.size}`)
  return `${p.family.standard} - ${p.size}${p.length ? ` x ${p.length}` : ''}`
}

/** El bloque de una pieza. `mm`: milímetros por unidad del dibujo. */
export function partBlock(r: PartRecipe, mm = 1): BlockDef {
  const name = designation(r)
  const { family, size, length } = checked(r)!
  const solids = family.build(size, length)
  if (mm !== 1) for (const p of solids) scaleSolid(p, [0, 0, 0], 1 / mm)
  return { name, entities: solids.map((props, i) => ({ id: `part${i + 1}`, type: 'SOLID3D', layer: '0', props })), part: { family: family.id, size, ...(length ? { length } : {}) } }
}

/** Deja la pieza en el dibujo y devuelve el nombre de su bloque, listo para insertar. La que ya está no se toca. */
export function ensurePart(doc: DocumentModel, r: PartRecipe): string {
  const def = partBlock(r, unitToMm(doc.units))
  const have = doc.getBlock(def.name)
  if (!have) doc.setBlock(def)
  else if (!have.part) throw new Error(`The drawing already has a block named "${def.name}"`)
  return def.name
}
