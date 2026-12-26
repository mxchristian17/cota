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
export const LENGTHS = [3, 4, 5, 6, 8, 10, 12, 16, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 80, 90, 100, 110, 120, 130, 140, 150, 160, 180, 200, 220, 240, 260, 280, 300, 320, 340, 360] as const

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

/** Tornillo Allen de cabeza fresada: diámetro teórico de la cabeza (el del cono hasta el filo), el real, la llave y la profundidad del hueco. El cono es de 90°. */
export const COUNTERSUNK: Partial<Record<Metric, { dk: number; edge: number; s: number; t: number }>> = {
  3: { dk: 6.72, edge: 5.54, s: 2, t: 1.1 },
  4: { dk: 8.96, edge: 7.53, s: 2.5, t: 1.5 },
  5: { dk: 11.2, edge: 9.43, s: 3, t: 1.9 },
  6: { dk: 13.44, edge: 11.34, s: 4, t: 2.2 },
  8: { dk: 17.92, edge: 15.24, s: 5, t: 3 },
  10: { dk: 22.4, edge: 19.22, s: 6, t: 3.6 },
  12: { dk: 26.88, edge: 23.12, s: 8, t: 4.3 },
  14: { dk: 30.8, edge: 26.52, s: 10, t: 4.5 },
  16: { dk: 33.6, edge: 29.01, s: 10, t: 4.8 },
  20: { dk: 40.32, edge: 36.05, s: 12, t: 5.6 },
}

/** Tornillo Allen de botón: diámetro y alto de la cabeza, llave y profundidad del hueco. */
export const BUTTON: Partial<Record<Metric, { dk: number; k: number; s: number; t: number }>> = {
  3: { dk: 5.7, k: 1.65, s: 2, t: 1.04 },
  4: { dk: 7.6, k: 2.2, s: 2.5, t: 1.3 },
  5: { dk: 9.5, k: 2.75, s: 3, t: 1.56 },
  6: { dk: 10.5, k: 3.3, s: 4, t: 2.08 },
  8: { dk: 14, k: 4.4, s: 5, t: 2.6 },
  10: { dk: 17.5, k: 5.5, s: 6, t: 3.12 },
  12: { dk: 21, k: 6.6, s: 8, t: 4.16 },
  16: { dk: 28, k: 8.8, s: 10, t: 5.2 },
}

/** Prisionero Allen: llave, profundidad del hueco en los cortos y en los largos, y diámetro de cada punta (plana, cónica y cóncava; las puntas, de una sola fuente). */
export const SETSCREW: Partial<Record<Metric, { s: number; t: [number, number]; flat: number; cone: number; cup: number }>> = {
  3: { s: 1.5, t: [1.2, 2], flat: 2, cone: 0.75, cup: 1.4 },
  4: { s: 2, t: [1.5, 2.5], flat: 2.5, cone: 1, cup: 2 },
  5: { s: 2.5, t: [2, 3], flat: 3.5, cone: 1.25, cup: 2.5 },
  6: { s: 3, t: [2, 3.5], flat: 4, cone: 1.5, cup: 3 },
  8: { s: 4, t: [3, 5], flat: 5.5, cone: 2, cup: 5 },
  10: { s: 5, t: [4, 6], flat: 7, cone: 2.5, cup: 6 },
  12: { s: 6, t: [4.8, 8], flat: 8.5, cone: 3, cup: 8 },
  16: { s: 8, t: [6.4, 10], flat: 12, cone: 4, cup: 10 },
  20: { s: 10, t: [8, 12], flat: 15, cone: 5, cup: 14 },
  24: { s: 12, t: [10, 15], flat: 18, cone: 6, cup: 16 },
}

/** Tuerca autofrenante con anillo de nailon: alto del hexágono y alto total. */
export const LOCKNUT: Partial<Record<Metric, { m: number; h: number }>> = {
  3: { m: 2.15, h: 4.5 },
  4: { m: 2.9, h: 6 },
  5: { m: 4.4, h: 6.8 },
  6: { m: 4.9, h: 8 },
  8: { m: 6.44, h: 9.5 },
  10: { m: 8.04, h: 11.9 },
  12: { m: 10.37, h: 14.9 },
  14: { m: 12.1, h: 17 },
  16: { m: 14.1, h: 19.1 },
  20: { m: 16.9, h: 22.8 },
  24: { m: 20.2, h: 27.1 },
  30: { m: 24.3, h: 32.6 },
  36: { m: 29.4, h: 38.9 },
}

/** Alto de la tuerca baja (contratuerca). */
export const THIN_NUT: Record<Metric, number> = {
  3: 1.8, 4: 2.2, 5: 2.7, 6: 3.2, 8: 4, 10: 5, 12: 6, 14: 7, 16: 8, 18: 9, 20: 10, 22: 11, 24: 12, 27: 13.5, 30: 15, 33: 16.5, 36: 18,
}

/** Arandela ancha: agujero, diámetro y espesor. */
export const LARGE_WASHER: Record<Metric, { d1: number; d2: number; h: number }> = {
  3: { d1: 3.2, d2: 9, h: 0.8 },
  4: { d1: 4.3, d2: 12, h: 1 },
  5: { d1: 5.3, d2: 15, h: 1 },
  6: { d1: 6.4, d2: 18, h: 1.6 },
  8: { d1: 8.4, d2: 24, h: 2 },
  10: { d1: 10.5, d2: 30, h: 2.5 },
  12: { d1: 13, d2: 37, h: 3 },
  14: { d1: 15, d2: 44, h: 3 },
  16: { d1: 17, d2: 50, h: 3 },
  18: { d1: 19, d2: 56, h: 4 },
  20: { d1: 21, d2: 60, h: 4 },
  22: { d1: 23, d2: 66, h: 5 },
  24: { d1: 25, d2: 72, h: 5 },
  27: { d1: 30, d2: 85, h: 6 },
  30: { d1: 33, d2: 92, h: 6 },
  33: { d1: 36, d2: 105, h: 6 },
  36: { d1: 39, d2: 110, h: 8 },
}

/** Arandela grower: agujero, diámetro y espesor. M33, de una sola fuente. */
export const SPRING_WASHER: Record<Metric, { d1: number; d2: number; h: number }> = {
  3: { d1: 3.1, d2: 6.2, h: 0.8 },
  4: { d1: 4.1, d2: 7.6, h: 0.9 },
  5: { d1: 5.1, d2: 9.2, h: 1.2 },
  6: { d1: 6.1, d2: 11.8, h: 1.6 },
  8: { d1: 8.1, d2: 14.8, h: 2 },
  10: { d1: 10.2, d2: 18.1, h: 2.2 },
  12: { d1: 12.2, d2: 21.1, h: 2.5 },
  14: { d1: 14.2, d2: 24.1, h: 3 },
  16: { d1: 16.2, d2: 27.4, h: 3.5 },
  18: { d1: 18.2, d2: 29.4, h: 3.5 },
  20: { d1: 20.2, d2: 33.6, h: 4 },
  22: { d1: 22.5, d2: 35.9, h: 4 },
  24: { d1: 24.5, d2: 40, h: 5 },
  27: { d1: 27.5, d2: 43, h: 5 },
  30: { d1: 30.5, d2: 48.2, h: 6 },
  33: { d1: 33.5, d2: 55.2, h: 6 },
  36: { d1: 36.5, d2: 58.2, h: 6 },
}

/** Los que no existen en todos los diámetros. */
type Some = Partial<Record<Metric, Range>>
export const COUNTERSUNK_LENGTHS: Some = { 3: [8, 30], 4: [8, 40], 5: [8, 50], 6: [8, 60], 8: [10, 80], 10: [12, 100], 12: [20, 100], 14: [25, 100], 16: [30, 100], 20: [35, 100] }
export const BUTTON_LENGTHS: Some = { 3: [6, 30], 4: [6, 40], 5: [8, 50], 6: [10, 60], 8: [12, 80], 10: [16, 100], 12: [20, 100], 16: [25, 100] }
export const SETSCREW_LENGTHS: Some = { 3: [3, 16], 4: [4, 20], 5: [5, 25], 6: [6, 30], 8: [8, 40], 10: [10, 50], 12: [12, 60], 16: [16, 60], 20: [20, 60], 24: [25, 60] }
/** Varilla roscada: cortada a medida o en barras de uno, dos y tres metros. */
export const ROD_LENGTHS = [50, 60, 80, 100, 120, 150, 180, 200, 250, 300, 400, 500, 1000, 2000, 3000] as const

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

/** Alojamiento de la cabeza de un Allen cilíndrico, sin arandela: diámetro, y profundidad para que quede apenas por debajo de la cara. M27, M30 y M36, de una sola fuente; M14, M18, M22 y M33 son una holgura propia. */
export const COUNTERBORE: Record<Metric, number> = {
  3: 6.5, 4: 8, 5: 10, 6: 11, 8: 15, 10: 18, 12: 20, 14: 24, 16: 26, 18: 30, 20: 33, 22: 36, 24: 40, 27: 46, 30: 50, 33: 54, 36: 58,
}
export const counterboreDepth = (d: Metric): number => d + (d <= 6 ? 0.4 : d <= 20 ? 0.6 : 0.8)
