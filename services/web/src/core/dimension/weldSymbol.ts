import { decodeTextCodes } from '../text/codes'
import type { Pt2 } from '../text/strokeFont'
import { circleArc, dashes, emptyLayout, merge, mirrorY, textW, translate, type SymArc, type SymLayout } from './symbolDraw'

/**
 * Símbolo de soldadura (ISO 2553:2019, sistema A con línea de identificación de trazos; IRAM 4536). Puro:
 * modelo, texto (`ARROW=a5 FILLET 100|OTHER=a5 FILLET|TAIL=111|FIELD`, lo que guarda `textOverride` de la cota
 * `WELD`) y dibujo en los ejes del símbolo con el comienzo de la línea de referencia en el origen.
 *
 * Sistema A: el símbolo apoyado sobre la línea llena indica la soldadura del lado de la flecha; colgado de la línea de
 * trazos, la del otro lado. Las soldaduras simétricas (mismo símbolo y medidas de los dos lados) van sin línea de
 * trazos. La medida de la sección va a la izquierda del símbolo y la longitud (o `n×l(e)`), a la derecha.
 */

export type WeldKind = 'fillet' | 'square' | 'v' | 'bevel' | 'u' | 'j' | 'y' | 'hy' | 'plug' | 'spot' | 'seam' | 'backrun' | 'surfacing' | 'edge'
export type WeldContour = 'flush' | 'convex' | 'concave'

export interface WeldSide {
  kind: WeldKind
  /** Medida de la sección (garganta `a5`, cateto `z7`, penetración `s8`…), a la izquierda del símbolo. */
  size?: string
  /** Longitud o soldadura intermitente (`100`, `3×50(100)`), a la derecha. */
  length?: string
  contour?: WeldContour
  /** Bordes con transición suave. */
  toes?: boolean
}

export interface WeldSymbol {
  arrow?: WeldSide
  other?: WeldSide
  /** Cola: proceso (ISO 4063, p. ej. `111`) o referencia. */
  tail?: string
  /** Chapa de respaldo permanente (`M`) o removible (`MR`). */
  backing?: 'M' | 'MR'
  /** Línea de identificación arriba de la de referencia (por defecto, abajo). */
  dashAbove?: boolean
  allAround?: boolean
  /** Soldadura en obra (bandera). */
  field?: boolean
}

export const WELD_KINDS: ReadonlyArray<{ id: WeldKind; key: string; aliases: string[]; label: string }> = [
  { id: 'fillet', key: 'FILLET', aliases: [], label: 'Fillet' },
  { id: 'square', key: 'SQUARE', aliases: ['I'], label: 'Square butt' },
  { id: 'v', key: 'V', aliases: [], label: 'Single-V butt' },
  { id: 'bevel', key: 'BEVEL', aliases: ['HV'], label: 'Single-bevel butt' },
  { id: 'u', key: 'U', aliases: [], label: 'Single-U butt' },
  { id: 'j', key: 'J', aliases: ['HU'], label: 'Single-J butt' },
  { id: 'y', key: 'Y', aliases: ['VROOT'], label: 'Single-V with broad root face' },
  { id: 'hy', key: 'HY', aliases: ['BEVELROOT'], label: 'Single-bevel with broad root face' },
  { id: 'plug', key: 'PLUG', aliases: ['SLOT'], label: 'Plug or slot' },
  { id: 'spot', key: 'SPOT', aliases: [], label: 'Spot' },
  { id: 'seam', key: 'SEAM', aliases: [], label: 'Seam' },
  { id: 'backrun', key: 'BACKRUN', aliases: ['BACK'], label: 'Backing run / back weld' },
  { id: 'surfacing', key: 'SURFACING', aliases: [], label: 'Surfacing' },
  { id: 'edge', key: 'EDGE', aliases: [], label: 'Edge weld' },
]
export const WELD_CONTOURS: ReadonlyArray<{ id: WeldContour; key: string; label: string }> = [
  { id: 'flush', key: 'FLUSH', label: 'Flush (flat)' },
  { id: 'convex', key: 'CONVEX', label: 'Convex' },
  { id: 'concave', key: 'CONCAVE', label: 'Concave' },
]

const KIND_OF = new Map<string, WeldKind>(WELD_KINDS.flatMap((k) => [k.key, ...k.aliases].map((w) => [w, k.id] as [string, WeldKind])))
const KEY_OF = new Map<WeldKind, string>(WELD_KINDS.map((k) => [k.id, k.key]))
const CONTOUR_OF = new Map<string, WeldContour>([...WELD_CONTOURS.map((c) => [c.key, c.id] as [string, WeldContour]), ['FLAT', 'flush']])
export const weldKindInfo = (id: WeldKind) => WELD_KINDS.find((k) => k.id === id)!

/** Lista de los símbolos para los mensajes. */
export const WELD_KIND_KEYS = WELD_KINDS.map((k) => k.key).join(', ')

/**
 * Un lado tecleado, `medida SÍMBOLO longitud` (`a5 FILLET 100`, `z7 FILLET CONVEX 3×50(100)`, `s8 V FLUSH`): lo que va
 * antes del símbolo es la medida y lo que va después, la longitud; `FLUSH`/`CONVEX`/`CONCAVE` y `TOES` en cualquier
 * lugar. Devuelve `null` si está vacío y el mensaje de error si no hay un símbolo conocido.
 */
export function parseWeldSide(spec: string): WeldSide | null | string {
  const words = decodeTextCodes(spec).trim().split(/\s+/).filter(Boolean)
  if (!words.length) return null
  const at = words.findIndex((w) => KIND_OF.has(w.toUpperCase()))
  if (at < 0) return `Unknown weld symbol. Use ${WELD_KIND_KEYS}.`
  const side: WeldSide = { kind: KIND_OF.get(words[at].toUpperCase())! }
  const rest = (list: string[]) =>
    list.filter((w) => {
      const up = w.toUpperCase()
      const contour = CONTOUR_OF.get(up)
      if (contour) side.contour = contour
      else if (up === 'TOES') side.toes = true
      return !contour && up !== 'TOES'
    })
  const size = rest(words.slice(0, at)).join(' ')
  const length = rest(words.slice(at + 1)).join(' ')
  if (size) side.size = size
  if (length) side.length = length
  return side
}

/** Un lado en el texto canónico: `a5 FILLET CONVEX TOES 100`. */
export function formatWeldSide(s: WeldSide): string {
  return [s.size?.trim(), KEY_OF.get(s.kind), s.contour?.toUpperCase(), s.toes ? 'TOES' : '', s.length?.trim()].filter(Boolean).join(' ')
}

/** Lee el texto del símbolo; lo que no se entiende se ignora. */
export function parseWeld(text: string): WeldSymbol {
  const out: WeldSymbol = {}
  for (const raw of text.split('|')) {
    const token = raw.trim()
    const kv = /^(ARROW|OTHER|TAIL|BACKING|DASH)\s*=(.*)$/i.exec(token)
    if (kv) setWeldOption(out, kv[1].toUpperCase(), kv[2].trim())
    else applyWeldFlag(out, token.toUpperCase())
  }
  return out
}

function setWeldOption(out: WeldSymbol, key: string, value: string): void {
  if (key === 'ARROW' || key === 'OTHER') {
    const side = parseWeldSide(value)
    if (side && typeof side !== 'string') out[key === 'ARROW' ? 'arrow' : 'other'] = side
  } else if (key === 'TAIL') {
    if (value) out.tail = decodeTextCodes(value)
  } else if (key === 'BACKING') {
    const b = value.toUpperCase()
    if (b === 'M' || b === 'MR') out.backing = b
  } else if (value.toUpperCase() === 'ABOVE') out.dashAbove = true
}

/** Opciones sueltas: `AROUND`, `FIELD`, `M`/`MR` (respaldo) y `DASHABOVE`. */
export function applyWeldFlag(out: WeldSymbol, word: string): boolean {
  if (word === 'AROUND' || word === 'ALLAROUND') out.allAround = true
  else if (word === 'FIELD' || word === 'SITE') out.field = true
  else if (word === 'M' || word === 'MR') out.backing = word
  else if (word === 'DASHABOVE') out.dashAbove = true
  else return false
  return true
}

/** Texto canónico. */
export function formatWeld(w: WeldSymbol): string {
  const parts: string[] = []
  if (w.arrow) parts.push(`ARROW=${formatWeldSide(w.arrow)}`)
  if (w.other) parts.push(`OTHER=${formatWeldSide(w.other)}`)
  if (w.backing) parts.push(`BACKING=${w.backing}`)
  if (w.dashAbove) parts.push('DASH=ABOVE')
  if (w.allAround) parts.push('AROUND')
  if (w.field) parts.push('FIELD')
  if (w.tail?.trim()) parts.push(`TAIL=${w.tail.trim()}`)
  return parts.join('|')
}

const sidePlain = (s: WeldSide): string => [s.size, weldKindInfo(s.kind).label.toLowerCase(), s.contour, s.toes ? 'toes blended' : '', s.length].filter(Boolean).join(' ')

/** En una línea (paleta, LIST, agente). */
export function weldPlain(w: WeldSymbol): string {
  const out: string[] = []
  if (w.arrow) out.push(`arrow side ${sidePlain(w.arrow)}`)
  if (w.other) out.push(`other side ${sidePlain(w.other)}`)
  if (w.backing) out.push(w.backing === 'M' ? 'permanent backing strip' : 'removable backing strip')
  if (w.allAround) out.push('all around')
  if (w.field) out.push('field weld')
  if (w.tail) out.push(`tail ${w.tail}`)
  return out.join('; ') || 'weld'
}

/** Mismo símbolo y medidas de los dos lados: se dibuja sin línea de identificación. */
export const weldSymmetric = (w: WeldSymbol): boolean => !!w.arrow && !!w.other && formatWeldSide(w.arrow) === formatWeldSide(w.other)

// --- Dibujo ------------------------------------------------------------------------------------------------------

/** Alto de los símbolos elementales en altos de letra, y separación de la línea de trazos. */
export const WELD_S = 1.2
export const WELD_DASH = 0.4

const up = (a0: number, a1: number, c: Pt2, r: number): SymArc => ({ c, r, a0, a1 })

/** Símbolo elemental de alto `S` apoyado en y = 0 desde x = 0, con su ancho. */
function elementary(kind: WeldKind, S: number): { l: SymLayout; w: number } {
  const l = emptyLayout()
  const seg = (...pts: Pt2[]) => {
    for (let i = 0; i + 1 < pts.length; i++) l.segs.push([pts[i], pts[i + 1]])
  }
  const PI = Math.PI
  switch (kind) {
    case 'fillet':
      seg([0, 0], [0, S], [S, 0])
      return { l, w: S }
    case 'square':
      seg([0, 0], [0, S])
      seg([0.5 * S, 0], [0.5 * S, S])
      return { l, w: 0.5 * S }
    case 'v':
      seg([0, S], [0.5 * S, 0], [S, S])
      return { l, w: S }
    case 'bevel':
      seg([0, S], [0, 0], [0.7 * S, S])
      return { l, w: 0.7 * S }
    case 'y':
      seg([0, S], [0.5 * S, 0.4 * S], [S, S])
      seg([0.5 * S, 0], [0.5 * S, 0.4 * S])
      return { l, w: S }
    case 'hy':
      seg([0, S], [0, 0])
      seg([0, 0.4 * S], [0.6 * S, S])
      return { l, w: 0.6 * S }
    case 'u':
      seg([0.5 * S, 0], [0.5 * S, 0.3 * S])
      l.arcs.push(up(PI, 2 * PI, [0.5 * S, 0.7 * S], 0.4 * S))
      seg([0.1 * S, 0.7 * S], [0.1 * S, S])
      seg([0.9 * S, 0.7 * S], [0.9 * S, S])
      return { l, w: S }
    case 'j':
      seg([0, 0], [0, S])
      l.arcs.push(up(1.5 * PI, 2 * PI, [0, 0.8 * S], 0.5 * S))
      seg([0.5 * S, 0.8 * S], [0.5 * S, S])
      return { l, w: 0.5 * S }
    case 'plug':
      seg([0, 0], [0, 0.6 * S], [S, 0.6 * S], [S, 0])
      return { l, w: S }
    case 'spot':
      l.arcs.push(circleArc([0.4 * S, 0.4 * S], 0.4 * S))
      return { l, w: 0.8 * S }
    case 'seam':
      l.arcs.push(circleArc([0.5 * S, 0.4 * S], 0.4 * S))
      seg([0, 0.28 * S], [S, 0.28 * S])
      seg([0, 0.52 * S], [S, 0.52 * S])
      return { l, w: S }
    case 'backrun':
      l.arcs.push(up(0, PI, [0.5 * S, 0], 0.5 * S))
      return { l, w: S }
    case 'surfacing':
      l.arcs.push(up(0, PI, [0.25 * S, 0], 0.25 * S), up(0, PI, [0.75 * S, 0], 0.25 * S))
      return { l, w: S }
    case 'edge':
      // Dos bordes levantados que se abren hacia afuera arriba.
      seg([0.4 * S, 0], [0.4 * S, 0.6 * S])
      seg([0.9 * S, 0], [0.9 * S, 0.6 * S])
      l.arcs.push(up(0, PI / 2, [0, 0.6 * S], 0.4 * S), up(PI / 2, PI, [1.3 * S, 0.6 * S], 0.4 * S))
      return { l, w: 1.3 * S }
  }
}

/** Contorno (plano, convexo, cóncavo) y bordes suaves sobre un símbolo de ancho `w` y alto `S`. */
function supplementary(side: WeldSide, w: number, S: number, h: number): SymLayout {
  const l = emptyLayout()
  const base = S + 0.3 * h
  const cw = Math.max(w, 0.8 * S)
  const x0 = (w - cw) / 2
  const sag = 0.2 * S
  const R = (cw * cw) / 4 / (2 * sag) + sag / 2
  const half = Math.asin(Math.min(1, cw / 2 / R))
  if (side.contour === 'flush') l.segs.push([[x0, base], [x0 + cw, base]])
  else if (side.contour === 'convex') l.arcs.push(up(Math.PI / 2 - half, Math.PI / 2 + half, [w / 2, base + sag - R], R))
  else if (side.contour === 'concave') l.arcs.push(up(-Math.PI / 2 - half, -Math.PI / 2 + half, [w / 2, base - sag + R], R))
  // Bordes suaves: una media luna a la derecha, a la altura del contorno (arriba de los textos).
  if (side.toes) l.arcs.push(up(Math.PI, 2 * Math.PI, [x0 + cw + 0.3 * S, base + 0.2 * S], 0.2 * S))
  return l
}

/** Normaliza `3x50(100)` → `3×50(100)` para mostrarlo. */
const shown = (s?: string): string => (s ?? '').trim().replace(/(\d)\s*[xX]\s*(?=\d)/g, '$1×')

interface SideLayout {
  l: SymLayout
  /** Ancho de la medida, del símbolo y de la longitud. */
  sizeW: number
  symW: number
  lenW: number
}

/** Un lado hacia arriba con el símbolo en x = 0: la medida a la izquierda y la longitud a la derecha. */
function sideLayout(side: WeldSide, h: number): SideLayout {
  const S = WELD_S * h
  const e = elementary(side.kind, S)
  const l = merge(e.l, supplementary(side, e.w, S, h))
  const gap = 0.4 * h
  const size = shown(side.size)
  const length = shown(side.length)
  const y = 0.25 * h
  if (size) l.texts.push({ at: [-gap, y], s: size, h, align: 'right' })
  if (length) l.texts.push({ at: [e.w + gap, y], s: length, h, align: 'left' })
  return { l, sizeW: size ? textW(size, h) + gap : 0, symW: e.w, lenW: length ? textW(length, h) + gap : 0 }
}

/** Chapa de respaldo: `M`/`MR` en un recuadro, hacia arriba desde y = 0 y centrado en x = 0. */
function backingBox(b: 'M' | 'MR', h: number): SymLayout {
  const l = emptyLayout()
  const w = textW(b, h) + 0.6 * h
  const H = 1.4 * h
  const [x0, x1] = [-w / 2, w / 2]
  l.segs.push([[x0, 0], [x0, H]], [[x0, H], [x1, H]], [[x1, H], [x1, 0]])
  l.texts.push({ at: [0, 0.2 * h], s: b, h, align: 'center' })
  return l
}

/**
 * El símbolo con el alto de letra `h`. La línea de referencia empieza en el origen (donde llega la línea de flecha) y
 * va hacia +x; con `flip` (la flecha llega desde la derecha) va hacia −x y la cola queda a la izquierda. El contenido se
 * lee siempre de izquierda a derecha.
 */
export function weldLayout(w: WeldSymbol, h: number, flip = false): SymLayout {
  const out = emptyLayout()
  const sym = weldSymmetric(w)
  const dash = !sym && !!(w.arrow || w.other)
  const d = WELD_DASH * h
  // Lado de la flecha: del lado de la línea llena opuesto a la de trazos; el otro lado, colgado de la de trazos.
  const arrowDown = !!w.dashAbove && !sym
  const sides: Array<SideLayout | undefined> = [w.arrow ? sideLayout(w.arrow, h) : undefined, w.other ? sideLayout(w.other, h) : undefined]
  const sizeW = Math.max(0, ...sides.map((s) => (s ? s.sizeW : 0)))
  const symW = Math.max(0, ...sides.map((s) => (s ? s.symW : 0)))
  const lenW = Math.max(0, ...sides.map((s) => (s ? s.lenW : 0)))
  const m0 = (w.field ? 1.8 : 1) * h
  const m1 = 0.8 * h
  const W = Math.max(sizeW + symW + lenW, 2 * h)
  const L = m0 + W + m1
  // x del símbolo, contando desde el comienzo del contenido.
  const sx = (flip ? -(m0 + W) : m0) + sizeW + (W - sizeW - symW - lenW) / 2
  const place = (s: SideLayout | undefined, down: boolean, y: number) => {
    if (!s) return
    const off = sx + (symW - s.symW) / 2
    merge(out, translate(down ? mirrorY(s.l) : s.l, off, y))
  }
  const dashY = arrowDown ? d : -d
  place(sides[0], arrowDown, 0)
  place(sides[1], !arrowDown, dash ? dashY : 0)
  const [lx0, lx1] = flip ? [-L, 0] : [0, L]
  out.segs.push([[lx0, 0], [lx1, 0]])
  if (dash) out.segs.push(...dashes(lx0 + (flip ? 0 : 0.2 * h), lx1 - (flip ? 0.2 * h : 0), dashY, 0.6 * h, 0.3 * h))
  if (w.backing) backing(out, w, sx + symW / 2, arrowDown, dash ? dashY : 0, h)
  if (w.allAround) out.arcs.push(circleArc([0, 0], 0.5 * h))
  if (w.field) fieldFlag(out, flip ? -1 : 1, h)
  if (w.tail?.trim()) tail(out, w.tail.trim(), flip ? -L : L, flip ? -1 : 1, h)
  return out
}

/** Respaldo del lado sin soldadura (con soldadura de los dos lados, del otro lado). */
function backing(out: SymLayout, w: WeldSymbol, x: number, arrowDown: boolean, dashY: number, h: number): void {
  const onArrowSide = !w.arrow && !!w.other
  const down = onArrowSide ? arrowDown : !arrowDown
  const y = onArrowSide ? 0 : dashY
  const box = backingBox(w.backing!, h)
  merge(out, translate(down ? mirrorY(box) : box, x, y))
}

/** Bandera de soldadura en obra en la unión, apuntando hacia la cola. */
function fieldFlag(out: SymLayout, dir: number, h: number): void {
  const top: Pt2 = [0, 2.2 * h]
  out.segs.push([[0, 0], top])
  out.fills.push([top, [dir * 1.3 * h, 1.8 * h], [0, 1.4 * h]])
}

/** Cola en el extremo `x` (horquilla abierta hacia afuera) con su texto. */
function tail(out: SymLayout, text: string, x: number, dir: number, h: number): void {
  const t = 0.8 * h
  out.segs.push([[x, 0], [x + dir * t, t]], [[x, 0], [x + dir * t, -t]])
  out.texts.push({ at: [x + dir * (t + 0.3 * h), -0.5 * h], s: text, h, align: dir > 0 ? 'left' : 'right' })
}
