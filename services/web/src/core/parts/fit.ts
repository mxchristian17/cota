import type { PartRecipe } from '../document/types'
import { partFamily, type PartFamily } from './library'
import type { Seat } from './seat'
import { CLEARANCE, HEX, METRIC, type Metric } from './tables'
import { coarse } from './shapes'

/** Qué medida de una pieza va en un agujero o en una espiga, y con qué largo. Todo en milímetros. */

const nearest = (list: readonly number[], v: number): number => list.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a))
const threadSize = (thread: string | undefined): Metric | undefined => METRIC.find((d) => thread === `M${d}`)

/** El diámetro que va en un agujero: el de su rosca; si no, el mayor que entra con juego normal; si no, el del mismo diámetro. */
export function metricForHole(hole: number, thread?: string): Metric | null {
  const eps = 0.01
  const own = threadSize(thread)
  if (own) return own
  if (thread) return null
  const loose = METRIC.filter((d) => hole > d + eps && hole <= CLEARANCE[d][2] + eps)
  const pass = METRIC.filter((d) => hole >= d - eps)
  return loose[loose.length - 1] ?? pass[pass.length - 1] ?? null
}

/** El diámetro que se enhebra en una espiga: el de su rosca o, si es lisa, el del mismo diámetro. */
export function metricForShaft(shaft: number, thread?: string): Metric | null {
  const own = threadSize(thread)
  if (own) return own
  const d = nearest(METRIC, shaft) as Metric
  return !thread && Math.abs(d - shaft) <= 0.03 * d ? d : null
}

/** El largo de un tornillo para lo que atraviesa: con tuerca, que asome dos filetes; en una rosca, que entre un diámetro y medio sin tocar el fondo. `washers`: las que suma, en mm. */
export function lengthFor(f: PartFamily, size: string, d: Metric, seat: Seat, mm: number, washers = { under: 0, over: 0 }): number | undefined {
  const all = f.lengths!(size)
  if (seat.depth === undefined) return undefined
  const depth = seat.depth * mm
  if (f.flush) {
    const inside = all.filter((l) => l <= depth + 1e-6)
    return inside[inside.length - 1] ?? all[0]
  }
  if (seat.tapped === undefined && !seat.blind) {
    const need = washers.under + depth + washers.over + HEX[d].m + 2 * coarse(d).pitch
    return all.find((l) => l >= need - 1e-6) ?? all[all.length - 1]
  }
  const limit = seat.blind ? washers.under + depth - coarse(d).pitch : Infinity
  const want = Math.min(limit, seat.tapped === undefined ? Infinity : washers.under + seat.tapped * mm + 1.5 * d)
  const fits = all.filter((l) => l <= want + 1e-6)
  return fits[fits.length - 1] ?? all[0]
}

/** La misma pieza en la medida del lugar; sin cambios si ahí no hay agujero ni espiga o no hay medida que entre. `mm`: milímetros por unidad. */
export function fitTo(r: PartRecipe, seat: Seat, mm: number): PartRecipe {
  const f = partFamily(r.family)
  if (!f || !seat.d || seat.kind === 'face') return r
  const d = (seat.kind === 'hole' ? metricForHole : metricForShaft)(seat.d * mm, seat.thread)
  const size = `M${d}`
  if (!d || !f.sizes.includes(size)) return r
  if (!f.lengths) return { family: f.id, size }
  const length = lengthFor(f, size, d, seat, mm) ?? r.length ?? 0
  return { family: f.id, size, length: nearest(f.lengths(size), length) }
}
