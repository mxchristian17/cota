import type { PartRecipe } from '../document/types'
import { vadd, vscale } from '../geom/vec3'
import { fitTo, lengthFor } from './fit'
import { partFamily } from './library'
import type { Seat } from './seat'
import { WASHER, type Metric } from './tables'

/** Una pieza en su lugar. */
export interface Placed {
  recipe: PartRecipe
  seat: Seat
}

const WASHER_UNDER = 'ISO7089'
const NUT = 'ISO4032'

/** ¿Es un tornillo con cabeza? Son los que llevan arandela y tuerca; un prisionero o una varilla, no. */
export const takesSet = (r: PartRecipe): boolean => {
  const f = partFamily(r.family)
  return f?.fits === 'hole' && !f.flush
}

/**
 * El conjunto de un tornillo en un agujero: arandela bajo la cabeza, tornillo y, si el agujero sale del otro lado y no está roscado, arandela y tuerca. Con `match`, la medida y el
 * largo salen del agujero y de todo lo que atraviesa. La cabeza fresada no lleva arandela, ni la que no entra en su alojamiento. Donde no hay agujero, va el tornillo solo.
 */
export function fastenerSet(recipe: PartRecipe, seat: Seat, mm: number, match: boolean): Placed[] {
  const own = match ? fitTo(recipe, seat, mm) : recipe
  const f = partFamily(own.family)
  if (!f || !takesSet(own) || seat.kind !== 'hole' || seat.depth === undefined) return [{ recipe: own, seat }]
  const d = Number(own.size.slice(1)) as Metric
  const { h, d2 } = WASHER[d]
  const through = !seat.blind && seat.tapped === undefined
  const under = f.sunk || (seat.recess !== undefined && d2 > seat.recess * mm) ? 0 : h
  const length = match ? lengthFor(f, own.size, d, { ...seat, depth: seat.depth }, mm, { under, over: through ? h : 0 }) : own.length
  const above = (by: number): Seat => ({ kind: 'hole', at: vadd(seat.at, vscale(seat.n, by / mm)), n: seat.n })
  const below = (by: number): Seat => ({ kind: 'hole', at: vadd(seat.at, vscale(seat.n, -seat.depth! - by / mm)), n: vscale(seat.n, -1) })
  const washer: PartRecipe = { family: WASHER_UNDER, size: own.size }
  return [
    { recipe: { ...own, length: length ?? own.length }, seat: { ...seat, at: above(under).at } },
    ...(under ? [{ recipe: washer, seat: above(0) }] : []),
    ...(through ? [{ recipe: washer, seat: below(0) }, { recipe: { family: NUT, size: own.size }, seat: below(h) }] : []),
  ]
}
