/**
 * Medidas nominales de las piezas estándar, en mm. Son datos propios: el valor nominal de cada medida que hace falta para dibujar la pieza, contrastado con dos referencias
 * independientes (ver `docs/guia-desarrolladores/piezas-estandar.md`). No copiar acá tablas de una norma ni de un fabricante.
 */

/** Los diámetros de la primera serie y los que se usan de la segunda. */
export const METRIC = [3, 4, 5, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 27, 30, 33, 36] as const
export type Metric = (typeof METRIC)[number]

/** Hexágono de bulones y tuercas: entrecaras, alto de cabeza, alto de tuerca y resalto de apoyo. */
interface HexRow {
  s: number
  k: number
  m: number
  c: number
}
export const HEX: Record<Metric, HexRow> = {
  3: { s: 5.5, k: 2, m: 2.4, c: 0.4 },
  4: { s: 7, k: 2.8, m: 3.2, c: 0.4 },
  5: { s: 8, k: 3.5, m: 4.7, c: 0.5 },
  6: { s: 10, k: 4, m: 5.2, c: 0.5 },
  8: { s: 13, k: 5.3, m: 6.8, c: 0.6 },
  10: { s: 16, k: 6.4, m: 8.4, c: 0.6 },
  12: { s: 18, k: 7.5, m: 10.8, c: 0.6 },
  14: { s: 21, k: 8.8, m: 12.8, c: 0.6 },
  16: { s: 24, k: 10, m: 14.8, c: 0.8 },
  18: { s: 27, k: 11.5, m: 15.8, c: 0.8 },
  20: { s: 30, k: 12.5, m: 18, c: 0.8 },
  22: { s: 34, k: 14, m: 19.4, c: 0.8 },
  24: { s: 36, k: 15, m: 21.5, c: 0.8 },
  27: { s: 41, k: 17, m: 23.8, c: 0.8 },
  30: { s: 46, k: 18.7, m: 25.6, c: 0.8 },
  33: { s: 50, k: 21, m: 28.7, c: 0.8 },
  36: { s: 55, k: 22.5, m: 31, c: 0.8 },
}

/** Allen de cabeza cilíndrica: diámetro de cabeza, llave y profundidad del hueco. El alto de la cabeza es el diámetro de la rosca. */
export const SOCKET: Record<Metric, { dk: number; s: number; t: number }> = {
  3: { dk: 5.5, s: 2.5, t: 1.3 },
  4: { dk: 7, s: 3, t: 2 },
  5: { dk: 8.5, s: 4, t: 2.5 },
  6: { dk: 10, s: 5, t: 3 },
  8: { dk: 13, s: 6, t: 4 },
  10: { dk: 16, s: 8, t: 5 },
  12: { dk: 18, s: 10, t: 6 },
  14: { dk: 21, s: 12, t: 7 },
  16: { dk: 24, s: 14, t: 8 },
  18: { dk: 27, s: 14, t: 9 },
  20: { dk: 30, s: 17, t: 10 },
  22: { dk: 33, s: 17, t: 11 },
  24: { dk: 36, s: 19, t: 12 },
  27: { dk: 40, s: 19, t: 13.5 },
  30: { dk: 45, s: 22, t: 15.5 },
  33: { dk: 50, s: 24, t: 18 },
  36: { dk: 54, s: 27, t: 19 },
}

/** Arandela plana de la serie normal: agujero, diámetro y espesor. */
export const WASHER: Record<Metric, { d1: number; d2: number; h: number }> = {
  3: { d1: 3.2, d2: 7, h: 0.5 },
  4: { d1: 4.3, d2: 9, h: 0.8 },
  5: { d1: 5.3, d2: 10, h: 1 },
  6: { d1: 6.4, d2: 12, h: 1.6 },
  8: { d1: 8.4, d2: 16, h: 1.6 },
  10: { d1: 10.5, d2: 20, h: 2 },
  12: { d1: 13, d2: 24, h: 2.5 },
  14: { d1: 15, d2: 28, h: 2.5 },
  16: { d1: 17, d2: 30, h: 3 },
  18: { d1: 19, d2: 34, h: 3 },
  20: { d1: 21, d2: 37, h: 3 },
  22: { d1: 23, d2: 39, h: 3 },
  24: { d1: 25, d2: 44, h: 4 },
  27: { d1: 28, d2: 50, h: 4 },
  30: { d1: 31, d2: 56, h: 4 },
  33: { d1: 34, d2: 60, h: 5 },
  36: { d1: 37, d2: 66, h: 5 },
}

/** Largos normales de bulones y tornillos. */
export const LENGTHS = [5, 6, 8, 10, 12, 16, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 80, 90, 100, 110, 120, 130, 140, 150, 160, 180, 200, 220, 240, 260, 280, 300, 320, 340, 360] as const

/** Primer y último largo de cada diámetro. */
type Range = [number, number]
/** Bulón con parte lisa. */
export const HEX_PARTIAL_LENGTHS: Record<Metric, Range> = {
  3: [20, 30], 4: [25, 40], 5: [25, 50], 6: [30, 60], 8: [40, 80], 10: [45, 100], 12: [50, 120], 14: [60, 140], 16: [65, 160], 18: [70, 180], 20: [80, 200], 22: [90, 220],
  24: [90, 240], 27: [100, 260], 30: [110, 300], 33: [130, 320], 36: [140, 360],
}
/** Bulón roscado hasta la cabeza. */
export const HEX_FULL_LENGTHS: Record<Metric, Range> = {
  3: [6, 30], 4: [8, 40], 5: [10, 50], 6: [12, 60], 8: [16, 80], 10: [20, 100], 12: [25, 120], 14: [30, 140], 16: [30, 200], 18: [35, 200], 20: [40, 200], 22: [45, 200],
  24: [50, 200], 27: [55, 200], 30: [60, 200], 33: [65, 200], 36: [70, 200],
}
export const SOCKET_LENGTHS: Record<Metric, Range> = {
  3: [5, 30], 4: [6, 40], 5: [8, 50], 6: [10, 60], 8: [12, 80], 10: [16, 100], 12: [20, 120], 14: [25, 140], 16: [25, 160], 18: [30, 180], 20: [30, 200], 22: [35, 200],
  24: [40, 200], 27: [45, 200], 30: [45, 200], 33: [50, 200], 36: [55, 200],
}

/** Largo de la rosca de un bulón con parte lisa (la regla de los sujetadores métricos). */
export const boltThread = (d: number, length: number): number => 2 * d + (length <= 125 ? 6 : length <= 200 ? 12 : 25)
/** Largo de la rosca de un Allen; más corto que eso, va roscado entero. */
export const socketThread = (d: number): number => 2 * d + 12

/** Agujero de paso de cada diámetro: juego fino, medio y grueso. */
export const CLEARANCE: Record<Metric, [number, number, number]> = {
  3: [3.2, 3.4, 3.6],
  4: [4.3, 4.5, 4.8],
  5: [5.3, 5.5, 5.8],
  6: [6.4, 6.6, 7],
  8: [8.4, 9, 10],
  10: [10.5, 11, 12],
  12: [13, 13.5, 14.5],
  14: [15, 15.5, 16.5],
  16: [17, 17.5, 18.5],
  18: [19, 20, 21],
  20: [21, 22, 24],
  22: [23, 24, 26],
  24: [25, 26, 28],
  27: [28, 30, 32],
  30: [31, 33, 35],
  33: [34, 36, 38],
  36: [37, 39, 42],
}
