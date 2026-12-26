import type { SolidProps, SolidThread } from '../document/types'
import { THREADS, threadInfo, type ThreadSpec } from '../thread/tables'
import { BUTTON, COUNTERSUNK, HEX, LOCKNUT, SETSCREW, SOCKET, type Metric } from './tables'

/**
 * Los sólidos de cada pieza, en mm. El origen queda en la cara de apoyo y el eje en Z: la cabeza de un bulón va hacia arriba y la caña hacia abajo, y una tuerca o una arandela
 * apoyan en Z = 0. Casi todas son una sola operación sobre una revolución que ya trae la caña o el agujero: se calculan rápido, y mientras tanto se ven casi igual que terminadas.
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

/** Allen de cabeza fresada. El origen queda en la cara de arriba, que va a ras de la pieza, y el largo se mide con la cabeza. */
export function countersunkScrew(d: Metric, L: number, threaded: number): SolidProps {
  const { dk, edge, s, t } = COUNTERSUNK[d]!
  const [k, rim] = [(dk - d) / 2, (dk - edge) / 2]
  const { points, thread } = shank(d, L, Math.min(threaded, L - k))
  return { op: 'SUBTRACT', operands: [turned([...points.slice(0, -1), [d / 2, -k], [edge / 2, -rim], [edge / 2, 0], [0, 0]]), hexagon(s, -t, 1)], threads: [thread] }
}

/** Allen de cabeza de botón: un casquete con el centro sobre el eje. Va como esfera, y no torneado, para que no tenga las líneas de un perfil facetado. */
export function buttonScrew(d: Metric, L: number, threaded: number): SolidProps {
  const { dk, k, s, t } = BUTTON[d]!
  const { points, thread } = shank(d, L, threaded)
  const [r, top] = [dk / 2, 0.275 * dk]
  const z = (k * k - r * r + top * top) / (2 * k)
  const slab: SolidProps = { op: 'CYLINDER', base: [0, 0, 0], radius: dk, height: k, segments: SEGMENTS }
  const dome: SolidProps = { op: 'INTERSECT', operands: [{ op: 'SPHERE', center: [0, 0, z], radius: Math.hypot(r, z), segments: SEGMENTS }, slab] }
  return { op: 'UNION', operands: [{ op: 'SUBTRACT', operands: [dome, hexagon(s, k - t, k + 1)] }, turned([...points, [0, 0]])], threads: [thread] }
}

/** Prisionero: punta plana, cónica o cóncava. El origen queda en la cara de la llave, a ras. */
export function setScrew(d: Metric, L: number, point: 'flat' | 'cone' | 'cup'): SolidProps {
  const row = SETSCREW[d]!
  const c = (d - coarse(d).d3) / 2
  const depth = Math.min(row.t[1], Math.max(row.t[0], 0.4 * L))
  const tip = row[point] / 2
  // Las puntas van a 90°; la cónica no pasa de la mitad del largo.
  const cone = Math.min(L / 2, (d / 2 - tip))
  const nose: Profile = point === 'cup' ? [[0, -L + 0.5 * tip], [tip, -L]] : [[0, -L], [tip, -L]]
  return {
    op: 'SUBTRACT',
    operands: [turned([...nose, [d / 2, -L + cone], [d / 2, -c], [d / 2 - c, 0], [0, 0]]), hexagon(row.s, -depth, 1)],
    threads: [{ a: [0, 0, -L + cone], b: [0, 0, -c], rim: [d / 2, 0, -L + cone], info: threadInfo(coarse(d), false) }],
  }
}

/** Varilla roscada de punta a punta. El origen queda en la punta de arriba. */
export function threadedRod(d: Metric, L: number): SolidProps {
  const t = coarse(d)
  const c = (d - t.d3) / 2
  return {
    ...turned([[0, -L], [t.d3 / 2, -L], [d / 2, -L + c], [d / 2, -c], [t.d3 / 2, 0], [0, 0]]),
    threads: [{ a: [0, 0, -L + c], b: [0, 0, -c], rim: [d / 2, 0, -L + c], info: threadInfo(t, false) }],
  }
}

/** Tuerca autofrenante: el hexágono y, arriba, el collar que guarda el anillo de nailon. */
export function lockNut(d: Metric): SolidProps {
  const { m, h } = LOCKNUT[d]!
  const { s } = HEX[d]
  const { flat, out, drop } = hexChamfer(s)
  const t = coarse(d)
  const [bore, mouth, collar, lip] = [t.D1 / 2, 0.54 * d, 0.45 * s, 0.12 * (h - m)]
  const sink = (mouth - bore) * T30
  // El anillo aprieta la rosca: su agujero es apenas menor que el diámetro del tornillo.
  const ring = 0.47 * d
  const profile: Profile = [[mouth, 0], [flat, 0], [out, drop], [out, m - drop], [flat, m], [collar, m], [collar, h - 2 * lip], [collar - 2 * lip, h], [0.53 * d, h], [0.53 * d, h - lip], [ring, h - lip], [ring, m], [bore, m], [bore, sink]]
  return { op: 'INTERSECT', operands: [turned(profile), hexagon(s, -1, h + 1)], threads: [{ a: [0, 0, sink], b: [0, 0, m], rim: [bore, 0, sink], info: threadInfo(t, true) }] }
}

/** Tuerca hexagonal, con chaflán en las dos caras y en las dos bocas. */
export function hexNut(d: Metric, m: number = HEX[d].m): SolidProps {
  const { s } = HEX[d]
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

export interface Ring {
  d1: number
  d2: number
  h: number
}
export function plainWasher({ d1, d2, h }: Ring): SolidProps {
  return turned([[d1 / 2, 0], [d2 / 2, 0], [d2 / 2, h], [d1 / 2, h]])
}

/** Arandela grower, ya apretada: un anillo cortado al sesgo. */
export function springWasher(r: Ring): SolidProps {
  const [gap, lean] = [0.5 * r.h, 0.6 * r.h]
  const [x0, x1] = [r.d1 / 2 - r.h, r.d2 / 2 + r.h]
  const at = (y: number, z: number): [number, number, number] => [x0, y, z]
  const slit: SolidProps = { op: 'EXTRUDE', axis: [1, 0, 0], height: x1 - x0, profile: [at(-gap / 2 - lean, -r.h / 2), at(gap / 2 - lean, -r.h / 2), at(gap / 2 + lean, 1.5 * r.h), at(-gap / 2 + lean, 1.5 * r.h)] }
  return { op: 'SUBTRACT', operands: [plainWasher(r), slit] }
}
