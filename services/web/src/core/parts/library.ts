import type { DocumentModel } from '../document/DocumentModel'
import type { BlockDef, PartRecipe, SolidProps } from '../document/types'
import { scaleSolid } from '../editing/solid'
import { unitToMm } from '../layout/scale'
import {
  boltThread, BUTTON, BUTTON_LENGTHS, COUNTERSUNK, COUNTERSUNK_LENGTHS, HEX, HEX_FULL_LENGTHS, HEX_PARTIAL_LENGTHS, LARGE_WASHER, LENGTHS, LOCKNUT, METRIC, ROD_LENGTHS, SETSCREW, SETSCREW_LENGTHS, SOCKET,
  SOCKET_LENGTHS, socketThread, SPRING_WASHER, THIN_NUT, WASHER, type Metric,
} from './tables'
import { buttonScrew, coarse, countersunkScrew, hexBolt, hexNut, lockNut, plainWasher, setScrew, socketScrew, springWasher, threadedRod, type Ring } from './shapes'

/**
 * Biblioteca de piezas estándar. Cada pieza es un bloque: su nombre es la designación, su contenido son sólidos comunes y `BlockDef.part` guarda con qué se armó. Así ya funciona
 * con todo lo que trabaja con bloques: lista de piezas, uniones, vistas, STEP y DWG.
 */
export const PART_GROUPS = ['Bolts & screws', 'Nuts', 'Washers', 'Set screws & rods'] as const
export type PartGroup = (typeof PART_GROUPS)[number]

export interface PartFamily {
  id: string
  /** Norma, como va en la designación. */
  standard: string
  name: string
  group: PartGroup
  /** Otros nombres con los que se la busca, también en español. */
  also: string
  /** Palabras que, sin nada más, nombran a ésta: «tuerca» es la hexagonal común. */
  usual?: string
  /** Va en un agujero, o se enhebra en una espiga. */
  fits: 'hole' | 'shaft'
  /** Sin cabeza ni tuerca: queda metida entera en el agujero. */
  flush?: true
  /** Cabeza fresada: entra en la pieza y no lleva arandela. */
  sunk?: true
  sizes: readonly string[]
  /** Largos normales de una medida, en mm; sin esto, la pieza no tiene largo. */
  lengths?(size: string): number[]
  /** Lo que se mira en la mesa de trabajo: la llave, el alto, la rosca. En mm. */
  facts(size: string, length: number): Array<[label: string, value: number]>
  build(size: string, length: number): SolidProps[]
}

const sizes = METRIC.map((d) => `M${d}`)
const metric = (size: string): Metric => Number(size.slice(1)) as Metric
const sizesOf = (table: Partial<Record<Metric, unknown>>): string[] => METRIC.filter((d) => table[d]).map((d) => `M${d}`)
const between = (table: Partial<Record<Metric, [number, number]>>) => (size: string): number[] => {
  const [from, to] = table[metric(size)]!
  return LENGTHS.filter((l) => l >= from && l <= to)
}

const pitch = (size: string): [string, number] => ['Pitch', coarse(metric(size)).pitch]
const nutFacts = (size: string, m: number): Array<[string, number]> => [['Wrench', HEX[metric(size)].s], ['Height', m], pitch(size)]
const hexFacts = (size: string): Array<[string, number]> => [['Wrench', HEX[metric(size)].s], ['Head height', HEX[metric(size)].k], pitch(size)]

const threadUpTo = (s: string, l: number): [string, number] => ['Thread', Math.min(l, socketThread(metric(s)))]
const ringFacts = (table: Record<Metric, Ring>) => (s: string): Array<[string, number]> => [['Hole', table[metric(s)].d1], ['Outside', table[metric(s)].d2], ['Thickness', table[metric(s)].h]]
const SCREWS = 'Bolts & screws'

const setScrews = (id: string, standard: string, point: 'flat' | 'cone' | 'cup', also: string): PartFamily => ({
  id, standard, name: `Socket set screw, ${point} point`, group: 'Set screws & rods', also: `allen grub prisionero espárrago ${also}`, fits: 'hole', flush: true, sizes: sizesOf(SETSCREW),
  lengths: between(SETSCREW_LENGTHS), facts: (s) => [['Hex key', SETSCREW[metric(s)]!.s], ['Point', SETSCREW[metric(s)]![point]], pitch(s)], build: (s, l) => [setScrew(metric(s), l, point)],
})

export const FAMILIES: readonly PartFamily[] = [
  {
    id: 'ISO4014', standard: 'ISO 4014', name: 'Hexagon head bolt', group: SCREWS, also: 'hex partially threaded bulón tornillo cabeza hexagonal', fits: 'hole', sizes,
    lengths: between(HEX_PARTIAL_LENGTHS), facts: (s, l) => [...hexFacts(s), ['Thread', boltThread(metric(s), l)]], build: (s, l) => [hexBolt(metric(s), l, boltThread(metric(s), l))],
  },
  {
    id: 'ISO4017', standard: 'ISO 4017', name: 'Hexagon head screw, fully threaded', group: SCREWS, also: 'hex bolt bulón tornillo cabeza hexagonal rosca total', fits: 'hole', sizes,
    lengths: between(HEX_FULL_LENGTHS), facts: hexFacts, build: (s, l) => [hexBolt(metric(s), l, l)],
  },
  {
    id: 'ISO4762', standard: 'ISO 4762', name: 'Hexagon socket head cap screw', group: SCREWS, also: 'allen bolt tornillo cilíndrica', usual: 'allen shcs', fits: 'hole', sizes,
    lengths: between(SOCKET_LENGTHS), facts: (s, l) => [['Hex key', SOCKET[metric(s)].s], ['Head', SOCKET[metric(s)].dk], pitch(s), threadUpTo(s, l)], build: (s, l) => [socketScrew(metric(s), l, socketThread(metric(s)))],
  },
  {
    id: 'ISO10642', standard: 'ISO 10642', name: 'Hexagon socket countersunk head screw', group: SCREWS, also: 'allen flat head bolt tornillo cabeza fresada avellanado', fits: 'hole', sunk: true, sizes: sizesOf(COUNTERSUNK),
    lengths: between(COUNTERSUNK_LENGTHS), facts: (s, l) => [['Hex key', COUNTERSUNK[metric(s)]!.s], ['Countersink', COUNTERSUNK[metric(s)]!.dk], pitch(s), threadUpTo(s, Math.floor(l - (COUNTERSUNK[metric(s)]!.dk - metric(s)) / 2))],
    build: (s, l) => [countersunkScrew(metric(s), l, socketThread(metric(s)))],
  },
  {
    id: 'ISO7380', standard: 'ISO 7380-1', name: 'Hexagon socket button head screw', group: SCREWS, also: 'allen bolt tornillo cabeza botón redonda', fits: 'hole', sizes: sizesOf(BUTTON),
    lengths: between(BUTTON_LENGTHS), facts: (s, l) => [['Hex key', BUTTON[metric(s)]!.s], ['Head', BUTTON[metric(s)]!.dk], pitch(s), threadUpTo(s, l)], build: (s, l) => [buttonScrew(metric(s), l, socketThread(metric(s)))],
  },
  setScrews('ISO4026', 'ISO 4026', 'flat', 'punta plana'),
  setScrews('ISO4027', 'ISO 4027', 'cone', 'punta cónica'),
  setScrews('ISO4029', 'ISO 4029', 'cup', 'punta cóncava copa'),
  {
    id: 'DIN976', standard: 'DIN 976-1', name: 'Threaded rod', group: 'Set screws & rods', also: 'stud bar varilla roscada barra espárrago', fits: 'hole', flush: true, sizes,
    lengths: () => [...ROD_LENGTHS], facts: (s) => [['Diameter', metric(s)], pitch(s)], build: (s, l) => [threadedRod(metric(s), l)],
  },
  { id: 'ISO4032', standard: 'ISO 4032', name: 'Hexagon nut', group: 'Nuts', also: 'hex tuerca hexagonal', usual: 'hex nut tuerca hexagonal', fits: 'shaft', sizes, facts: (s) => nutFacts(s, HEX[metric(s)].m), build: (s) => [hexNut(metric(s))] },
  {
    id: 'ISO4035', standard: 'ISO 4035', name: 'Hexagon thin nut', group: 'Nuts', also: 'hex jam lock tuerca baja contratuerca', fits: 'shaft', sizes,
    facts: (s) => nutFacts(s, THIN_NUT[metric(s)]), build: (s) => [hexNut(metric(s), THIN_NUT[metric(s)])],
  },
  {
    id: 'ISO7040', standard: 'ISO 7040', name: 'Lock nut with nylon insert', group: 'Nuts', also: 'hex nyloc prevailing torque tuerca autofrenante autoblocante nailon', fits: 'shaft', sizes: sizesOf(LOCKNUT),
    facts: (s) => nutFacts(s, LOCKNUT[metric(s)]!.h), build: (s) => [lockNut(metric(s))],
  },
  { id: 'ISO7089', standard: 'ISO 7089', name: 'Plain washer', group: 'Washers', also: 'flat arandela plana', usual: 'flat washer arandela plana', fits: 'shaft', sizes, facts: ringFacts(WASHER), build: (s) => [plainWasher(WASHER[metric(s)])] },
  {
    id: 'ISO7093', standard: 'ISO 7093-1', name: 'Large washer', group: 'Washers', also: 'flat fender penny arandela ancha ala', fits: 'shaft', sizes, facts: ringFacts(LARGE_WASHER), build: (s) => [plainWasher(LARGE_WASHER[metric(s)])],
  },
  {
    id: 'DIN127', standard: 'DIN 127 B', name: 'Spring lock washer', group: 'Washers', also: 'split arandela grower resorte presión', fits: 'shaft', sizes, facts: ringFacts(SPRING_WASHER), build: (s) => [springWasher(SPRING_WASHER[metric(s)])],
  },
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
