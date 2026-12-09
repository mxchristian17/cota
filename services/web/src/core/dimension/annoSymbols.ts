import type { Vec3 } from '../math'
import type { Pt2 } from '../text/strokeFont'
import { arrowGeometry } from './arrows'
import { edgeLayout, edgePlain, formatEdge, parseEdge } from './edgeSymbol'
import type { ArrowType } from './style'
import { formatSurface, parseSurface, surfaceLayout, surfacePlain } from './surfaceSymbol'
import { emptyLayout, merge, type SymLayout } from './symbolDraw'
import { formatWeld, parseWeld, weldLayout, weldPlain } from './weldSymbol'

/**
 * Símbolos de fabricación como cotas: `SURFACE` (estado superficial, ISO 21920-1), `WELD` (soldadura,
 * ISO 2553) y `EDGE` (aristas, ISO 13715). El contenido va en `textOverride` con la sintaxis de cada uno; aquí se
 * despacha por tipo y se arma el dibujo completo en los ejes del símbolo: el símbolo, la directriz y su flecha.
 */

export const ANNO_SYMBOL_TYPES = ['SURFACE', 'WELD', 'EDGE'] as const
export type AnnoSymbolType = (typeof ANNO_SYMBOL_TYPES)[number]

const SET = new Set<string>(ANNO_SYMBOL_TYPES)
export const isAnnoSymbol = (t: string): t is AnnoSymbolType => SET.has(t)

/**
 * Cotas que giran su dirección (`hdir`) con `ROTATE` y con la inserción del bloque, como la entidad TOLERANCE: marcos de
 * tolerancia, referencias y estos símbolos.
 */
export const turnsWithRotation = (t: string): boolean => t === 'TOLERANCE' || t === 'DATUM' || SET.has(t)

/** Texto canónico del contenido (lo que se guarda). */
export function normalizeSymbolText(type: AnnoSymbolType, text: string): string {
  if (type === 'SURFACE') return formatSurface(parseSurface(text))
  if (type === 'WELD') return formatWeld(parseWeld(text))
  return formatEdge(parseEdge(text))
}

/** El contenido en una línea legible (paleta, LIST, agente). */
export function symbolPlain(type: AnnoSymbolType, text: string): string {
  if (type === 'SURFACE') return surfacePlain(parseSurface(text))
  if (type === 'WELD') return weldPlain(parseWeld(text))
  return edgePlain(parseEdge(text))
}

/** Sólo el símbolo (sin directriz). `flip`: la línea de referencia de la soldadura va hacia −x. */
export function symbolBody(type: AnnoSymbolType, text: string, h: number, flip = false): SymLayout {
  if (type === 'SURFACE') return surfaceLayout(parseSurface(text), h)
  if (type === 'WELD') return weldLayout(parseWeld(text), h, flip)
  return edgeLayout(parseEdge(text), h)
}

const v3 = ([x, y]: Pt2): Vec3 => [x, y, 0]
const p2 = (q: Vec3): Pt2 => [q[0], q[1]]

/**
 * Símbolo y directriz en los ejes del símbolo (origen = anclaje). `leader`: los puntos de la directriz desde la punta
 * con flecha (ya en esos ejes); la directriz termina en el origen. La flecha es la de directriz del estilo, de tamaño
 * `asz`. La soldadura da vuelta su línea de referencia cuando la línea de flecha llega desde la derecha.
 */
export function symbolLocal(type: AnnoSymbolType, text: string, h: number, asz: number, arrow: ArrowType, leader: Pt2[]): SymLayout {
  const last = leader[leader.length - 1]
  const flip = type === 'WELD' && !!last && last[0] > 1e-9
  const out = merge(emptyLayout(), symbolBody(type, text, h, flip))
  // Una indicación general de aristas no lleva directriz.
  if (!leader.length || (type === 'EDGE' && parseEdge(text).general)) return out
  const poly: Pt2[] = [...leader, [0, 0]]
  for (let i = 0; i + 1 < poly.length; i++) out.segs.push([poly[i], poly[i + 1]])
  const [tip, next] = [poly[0], poly[1]]
  const dir: Vec3 = [tip[0] - next[0], tip[1] - next[1], 0]
  if (Math.hypot(dir[0], dir[1]) > 1e-9) {
    const g = arrowGeometry(arrow, v3(tip), dir, [0, 0, 1], asz)
    out.segs.push(...g.lines.map(([a, b]) => [p2(a), p2(b)] as [Pt2, Pt2]))
    out.fills.push(...g.fills.map((f) => f.map(p2)))
  }
  return out
}
