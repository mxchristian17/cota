import type { SolidProps, SolidThread } from '../document/types'
import { THREADS, threadInfo, type ThreadSpec } from '../thread/tables'
import { HEX, SOCKET, WASHER, type Metric } from './tables'

/**
 * Los sólidos de cada pieza, en mm. El origen queda en la cara de apoyo y el eje en Z: la cabeza de un bulón va hacia arriba y la caña hacia abajo, y una tuerca o una arandela
 * apoyan en Z = 0. Cada pieza es una sola operación sobre una revolución que ya trae la caña o el agujero: se calcula rápido, y mientras tanto se ve casi igual que terminada.
 */

type Profile = Array<[number, number]>

const T30 = Math.tan(Math.PI / 6)
const SEGMENTS = 48

const turned = (profile: Profile): SolidProps => ({ op: 'REVOLVE', base: [0, 0, 0], axis: [0, 0, 1], ref: [1, 0, 0], segments: SEGMENTS, profile })
/** Prisma hexagonal de entrecaras `s`, de `z0` a `z1`. */
const hexagon = (s: number, z0: number, z1: number): SolidProps => ({ op: 'PRISM', center: [0, 0, z0], radius: s / 2 / Math.cos(Math.PI / 6), sides: 6, height: z1 - z0 })

/** Radio de la cara plana de un hexágono, por afuera de sus puntas, y cuánto baja el chaflán de 30° de una a otra. */
function hexChamfer(s: number): { flat: number; out: number; drop: number } {
  const flat = 0.475 * s
  const out = 1.02 * (s / 2 / Math.cos(Math.PI / 6))
  return { flat, out, drop: (out - flat) * T30 }
}

export const coarse = (d: Metric): ThreadSpec => THREADS.M.find((t) => t.d === d)!

/** Caña roscada desde la punta, con el chaflán hasta el fondo de la rosca; `length` de rosca, o toda si no entra. */
function shank(d: Metric, L: number, length: number): { points: Profile; thread: SolidThread } {
  const t = coarse(d)
  const c = (t.d - t.d3) / 2
  const end = Math.min(length, L - 2 * t.pitch)
  return {
    points: [[0, -L], [t.d3 / 2, -L], [d / 2, -L + c], [d / 2, 0]],
    thread: { a: [0, 0, -L + c], b: [0, 0, -L + end], rim: [d / 2, 0, -L + c], info: threadInfo(t, false) },
  }
}

/** Bulón de cabeza hexagonal, con su resalto de apoyo. */
export function hexBolt(d: Metric, L: number, threaded: number): SolidProps {
  const { s, k, c } = HEX[d]
  const { flat, out, drop } = hexChamfer(s)
  const { points, thread } = shank(d, L, threaded)
  const washer = 0.465 * s
  return { op: 'INTERSECT', operands: [turned([...points, [washer, 0], [washer, c], [out, c], [out, k - drop], [flat, k], [0, k]]), hexagon(s, -L - 1, k + 1)], threads: [thread] }
}

/** Tornillo de cabeza cilíndrica con hexágono interior. */
export function socketScrew(d: Metric, L: number, threaded: number): SolidProps {
  const { dk, s, t } = SOCKET[d]
  const { points, thread } = shank(d, L, threaded)
  const v = 0.1 * d
  return { op: 'SUBTRACT', operands: [turned([...points, [dk / 2, 0], [dk / 2, d - v], [dk / 2 - v, d], [0, d]]), hexagon(s, d - t, d + 1)], threads: [thread] }
}

/** Tuerca hexagonal, con chaflán en las dos caras y en las dos bocas. */
export function hexNut(d: Metric): SolidProps {
  const { s, m } = HEX[d]
  const { flat, out, drop } = hexChamfer(s)
  const t = coarse(d)
  const [bore, mouth] = [t.D1 / 2, 0.54 * d]
  const sink = (mouth - bore) * T30
  return {
    op: 'INTERSECT',
    operands: [turned([[mouth, 0], [flat, 0], [out, drop], [out, m - drop], [flat, m], [mouth, m], [bore, m - sink], [bore, sink]]), hexagon(s, -1, m + 1)],
    threads: [{ a: [0, 0, sink], b: [0, 0, m - sink], rim: [bore, 0, sink], info: threadInfo(t, true) }],
  }
}

export function plainWasher(d: Metric): SolidProps {
  const { d1, d2, h } = WASHER[d]
  return turned([[d1 / 2, 0], [d2 / 2, 0], [d2 / 2, h], [d1 / 2, h]])
}
