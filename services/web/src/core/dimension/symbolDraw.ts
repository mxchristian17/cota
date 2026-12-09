import { layoutText, textWidth, type Pt2, type Stroke } from '../text/strokeFont'

/**
 * Dibujo en 2D de los símbolos de fabricación (estado superficial, soldadura y aristas): segmentos, arcos,
 * rellenos y textos en los ejes del símbolo (x a la derecha, y hacia arriba, origen en su anclaje). El mismo dibujo va
 * a la pantalla (`dimDisplay`, con los arcos como polilíneas y los textos con la fuente de trazo) y al bloque del DXF
 * (LINE, ARC/CIRCLE, SOLID y TEXT).
 */

/** Arco antihorario de `a0` a `a1` (radianes); `a1 - a0 = 2π` es un círculo. */
export interface SymArc {
  c: Pt2
  r: number
  a0: number
  a1: number
}

/** Texto de un renglón: `at` es el punto de la línea base al comienzo, al centro o al final (`align`). */
export interface SymText {
  at: Pt2
  s: string
  h: number
  align: 'left' | 'center' | 'right'
}

export interface SymLayout {
  segs: Array<[Pt2, Pt2]>
  arcs: SymArc[]
  fills: Pt2[][]
  texts: SymText[]
}

export const emptyLayout = (): SymLayout => ({ segs: [], arcs: [], fills: [], texts: [] })

const TAU = Math.PI * 2

export const circleArc = (c: Pt2, r: number): SymArc => ({ c, r, a0: 0, a1: TAU })
export const isCircle = (a: SymArc): boolean => a.a1 - a.a0 >= TAU - 1e-9

/** Agrega `from` a `into` (lo modifica) y lo devuelve. */
export function merge(into: SymLayout, from: SymLayout): SymLayout {
  into.segs.push(...from.segs)
  into.arcs.push(...from.arcs)
  into.fills.push(...from.fills)
  into.texts.push(...from.texts)
  return into
}

/** Copia corrida en (`dx`, `dy`). */
export function translate(l: SymLayout, dx: number, dy: number): SymLayout {
  const t = ([x, y]: Pt2): Pt2 => [x + dx, y + dy]
  return {
    segs: l.segs.map(([a, b]) => [t(a), t(b)]),
    arcs: l.arcs.map((a) => ({ ...a, c: t(a.c) })),
    fills: l.fills.map((f) => f.map(t)),
    texts: l.texts.map((s) => ({ ...s, at: t(s.at) })),
  }
}

/**
 * Copia reflejada respecto del eje x (lo de arriba de la línea pasa abajo). Los textos siguen legibles: su renglón
 * (de la línea base a la altura de las mayúsculas) queda del otro lado a la misma distancia.
 */
export function mirrorY(l: SymLayout): SymLayout {
  const m = ([x, y]: Pt2): Pt2 => [x, -y]
  return {
    segs: l.segs.map(([a, b]) => [m(a), m(b)]),
    arcs: l.arcs.map((a) => ({ c: m(a.c), r: a.r, a0: -a.a1, a1: -a.a0 })),
    fills: l.fills.map((f) => f.map(m)),
    texts: l.texts.map((s) => ({ ...s, at: [s.at[0], -s.at[1] - s.h] })),
  }
}

/** Línea de trazos de `x0` a `x1` a la altura `y` (trazo `dash`, hueco `gap`). */
export function dashes(x0: number, x1: number, y: number, dash: number, gap: number): Array<[Pt2, Pt2]> {
  const out: Array<[Pt2, Pt2]> = []
  for (let x = x0; x < x1 - 1e-9; x += dash + gap) out.push([[x, y], [Math.min(x + dash, x1), y]])
  return out
}

/** Puntos de un arco (polilínea), con unos 32 tramos por vuelta. */
export function arcPoints(a: SymArc): Stroke {
  const sweep = a.a1 - a.a0
  const n = Math.max(4, Math.ceil((Math.abs(sweep) / TAU) * 32))
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = a.a0 + (sweep * i) / n
    return [a.c[0] + a.r * Math.cos(t), a.c[1] + a.r * Math.sin(t)] as Pt2
  })
}

/** Comienzo (x de la línea base) de un texto según su alineación. */
export function textStart(t: SymText): number {
  if (t.align === 'left') return t.at[0]
  const w = textWidth(t.s, t.h)
  return t.align === 'center' ? t.at[0] - w / 2 : t.at[0] - w
}

/** Trazos de un texto con la fuente de trazo, ya ubicados. */
export function textStrokes(t: SymText): Stroke[] {
  const x0 = textStart(t)
  return layoutText(t.s, t.h).strokes.map((st) => st.map(([x, y]) => [x + x0, y + t.at[1]] as Pt2))
}

/** Extremos del dibujo: [xmin, ymin, xmax, ymax] (los textos por su renglón). */
export function layoutBox(l: SymLayout): [number, number, number, number] {
  const xs: number[] = []
  const ys: number[] = []
  const add = ([x, y]: Pt2) => {
    xs.push(x)
    ys.push(y)
  }
  for (const s of l.segs) s.forEach(add)
  for (const a of l.arcs) arcPoints(a).forEach(add)
  for (const f of l.fills) f.forEach(add)
  for (const t of l.texts) {
    const x0 = textStart(t)
    add([x0, t.at[1]])
    add([x0 + textWidth(t.s, t.h), t.at[1] + t.h])
  }
  if (!xs.length) return [0, 0, 0, 0]
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
}

/** Ancho de un texto con la fuente de trazo (0 si está vacío). */
export const textW = (s: string | undefined, h: number): number => (s ? textWidth(s, h) : 0)

/** Partes de un texto de varios valores separados por espacios (límites que se apilan). */
export const stackParts = (s: string): string[] => s.trim().split(/\s+/).filter(Boolean)
