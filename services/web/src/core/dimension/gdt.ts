import { decodeTextCodes } from '../text/codes'
import { layoutText, textWidth, type Pt2, type Stroke } from '../text/strokeFont'

/**
 * Tolerancias geométricas: cuadro de control de ISO 1101 / IRAM 4515 y su texto en la sintaxis de la entidad
 * TOLERANCE del CAD clásico (DXF/DWG): renglones separados por `^J`, casillas por `%%v` y los símbolos en la fuente GDT
 * (`{\Fgdt;j}` = posición). Puro: modelo, lectura y escritura del texto, la forma de cada símbolo (trazos en un
 * cuadrado de 0 a 1) y el armado del cuadro en 2D. La cota `TOLERANCE` guarda el texto en `textOverride`, como el
 * «Text override» del CAD clásico; la `DATUM` (ISO 5459), la letra.
 */

/** Las 14 características de ISO 1101. */
export type GdtSymbol =
  | 'position'
  | 'concentricity'
  | 'symmetry'
  | 'parallelism'
  | 'perpendicularity'
  | 'angularity'
  | 'cylindricity'
  | 'flatness'
  | 'circularity'
  | 'straightness'
  | 'surfaceProfile'
  | 'lineProfile'
  | 'circularRunout'
  | 'totalRunout'

export interface GdtSymbolInfo {
  id: GdtSymbol
  /** Letra de la fuente GDT del CAD clásico. */
  code: string
  /** Nombre en la interfaz. */
  label: string
  /** Palabra de la línea de comandos (`-TOLERANCE`). */
  key: string
  /** Carácter Unicode (listados, agente). */
  char: string
}

/** En el orden del selector del CAD clásico. */
export const GDT_SYMBOLS: readonly GdtSymbolInfo[] = [
  { id: 'position', code: 'j', label: 'Position', key: 'POS', char: '⌖' },
  { id: 'concentricity', code: 'r', label: 'Concentricity / coaxiality', key: 'CONC', char: '◎' },
  { id: 'symmetry', code: 'i', label: 'Symmetry', key: 'SYM', char: '⌯' },
  { id: 'parallelism', code: 'f', label: 'Parallelism', key: 'PAR', char: '∥' },
  { id: 'perpendicularity', code: 'b', label: 'Perpendicularity', key: 'PERP', char: '⟂' },
  { id: 'angularity', code: 'a', label: 'Angularity', key: 'ANG', char: '∠' },
  { id: 'cylindricity', code: 'g', label: 'Cylindricity', key: 'CYL', char: '⌭' },
  { id: 'flatness', code: 'c', label: 'Flatness', key: 'FLAT', char: '⏥' },
  { id: 'circularity', code: 'e', label: 'Circularity (roundness)', key: 'CIRC', char: '○' },
  { id: 'straightness', code: 'u', label: 'Straightness', key: 'STR', char: '⏤' },
  { id: 'surfaceProfile', code: 'd', label: 'Profile of a surface', key: 'PSURF', char: '⌓' },
  { id: 'lineProfile', code: 'k', label: 'Profile of a line', key: 'PLINE', char: '⌒' },
  { id: 'circularRunout', code: 'h', label: 'Circular runout', key: 'RUN', char: '↗' },
  { id: 'totalRunout', code: 't', label: 'Total runout', key: 'TRUN', char: '⌰' },
]
const BY_CODE = new Map(GDT_SYMBOLS.map((s) => [s.code, s]))
const BY_ID = new Map(GDT_SYMBOLS.map((s) => [s.id, s]))

/** Condición de material: máxima (M), mínima (L) o independiente del tamaño (S, sólo en archivos ANSI; ISO no la usa). */
export type GdtMc = '' | 'M' | 'L' | 'S'
const MC_CHAR: Record<Exclude<GdtMc, ''>, string> = { M: 'Ⓜ', L: 'Ⓛ', S: 'Ⓢ' }

/** Casilla de tolerancia: zona circular (⌀), valor y condición de material. */
export interface GdtTol {
  diameter?: boolean
  value: string
  mc?: GdtMc
}

/** Referencia (datum) con su condición de material. */
export interface GdtRef {
  letter: string
  mc?: GdtMc
}

export interface GdtRow {
  symbol: GdtSymbol | null
  /** Hasta dos tolerancias. */
  tols: GdtTol[]
  /** Hasta tres referencias, en orden de prioridad. */
  datums: GdtRef[]
}

/** Cuadro completo, como el diálogo del CAD clásico: uno o dos renglones, zona proyectada e identificador de referencia. */
export interface GdtFrame {
  rows: GdtRow[]
  /** Altura de la zona de tolerancia proyectada (casilla debajo del cuadro). */
  height?: string
  /** Símbolo Ⓟ de zona proyectada. */
  projected?: boolean
  /** Identificador de referencia (letra en un recuadro debajo del cuadro). */
  datumId?: string
}

export const emptyGdtRow = (): GdtRow => ({ symbol: null, tols: [], datums: [] })
export const gdtSymbolInfo = (id: GdtSymbol): GdtSymbolInfo => BY_ID.get(id)!

// --- Texto del CAD clásico --------------------------------------------------------------------------------------

const F = (code: string): string => `{\\Fgdt;${code}}`

function tolText(t: GdtTol): string {
  return (t.diameter ? F('n') : '') + t.value.trim() + (t.mc ? F(t.mc.toLowerCase()) : '')
}

function refText(r: GdtRef): string {
  return r.letter.trim() + (r.mc ? F(r.mc.toLowerCase()) : '')
}

const hasTol = (t?: GdtTol): t is GdtTol => !!t && (!!t.value.trim() || !!t.diameter)
const hasRef = (d?: GdtRef): d is GdtRef => !!d && !!d.letter.trim()
const rowHasContent = (r: GdtRow): boolean => !!r.symbol || r.tols.some(hasTol) || r.datums.some(hasRef)

/**
 * Un renglón con las seis casillas en su lugar, como lo escribe el CAD clásico: símbolo, tolerancia 1 y 2, referencia
 * 1, 2 y 3, separadas por `%%v` aunque estén vacías (las vacías no se dibujan).
 */
function rowText(r: GdtRow): string {
  const tols = r.tols.filter(hasTol)
  const refs = r.datums.filter(hasRef)
  const cells = [r.symbol ? F(BY_ID.get(r.symbol)!.code) : '', ...[0, 1].map((i) => (tols[i] ? tolText(tols[i]) : '')), ...[0, 1, 2].map((i) => (refs[i] ? refText(refs[i]) : ''))]
  return cells.join('%%v')
}

/** Texto de la entidad TOLERANCE (lo que se guarda en `textOverride`). */
export function formatGdt(f: GdtFrame): string {
  const rows = f.rows.filter(rowHasContent).map(rowText)
  const h = (f.height ?? '').trim()
  if (h || f.projected) rows.push(h + (f.projected ? F('p') : ''))
  const id = (f.datumId ?? '').trim()
  if (id) rows.push(id)
  return rows.join('^J')
}

interface Cell {
  symbol?: GdtSymbol
  diameter: boolean
  mc: GdtMc
  projected: boolean
  text: string
}

/** Una casilla del texto: códigos de la fuente GDT y el resto como texto (con `%%c`, `\U+XXXX`…). */
function parseCell(raw: string): Cell {
  const cell: Cell = { diameter: false, mc: '', projected: false, text: '' }
  const rest = raw.replace(/\{\\F(?:gdt|GDT)[^;]*;([^}]*)\}/g, (_, body: string) => {
    for (const ch of body.toLowerCase()) {
      const s = BY_CODE.get(ch)
      if (s && !cell.symbol) cell.symbol = s.id
      else if (ch === 'n') cell.diameter = true
      else if (ch === 'm' || ch === 'l' || ch === 's') cell.mc = ch.toUpperCase() as GdtMc
      else if (ch === 'p') cell.projected = true
    }
    return ''
  })
  let text = decodeTextCodes(rest.replace(/[{}]/g, '')).trim()
  // Diámetro como texto (Ø, ⌀, ∅) delante del valor.
  if (/^[Ø⌀∅]/.test(text)) {
    cell.diameter = true
    text = text.slice(1).trim()
  }
  // Condición de material como texto (Ⓜ, (M)) detrás.
  const m = /(?:\(([MLS])\)|([ⓂⓁⓈ]))$/.exec(text)
  if (m) {
    cell.mc = (m[1] ?? { 'Ⓜ': 'M', 'Ⓛ': 'L', 'Ⓢ': 'S' }[m[2]]) as GdtMc
    text = text.slice(0, m.index).trim()
  }
  cell.text = text
  return cell
}

const isLetters = (s: string): boolean => /^[A-Z]{1,3}(?:-[A-Z]{1,3})*$/i.test(s)

/** Casilla de tolerancia leída (con algo: valor o ⌀). */
const tolOf = (c: Cell): GdtTol | null => (c.text || c.diameter ? { ...(c.diameter ? { diameter: true } : {}), value: c.text, ...(c.mc ? { mc: c.mc } : {}) } : null)
const refOf = (c: Cell): GdtRef | null => (c.text ? { letter: c.text, ...(c.mc ? { mc: c.mc } : {}) } : null)

/**
 * Lee el texto de una TOLERANCE. Un renglón del cuadro tiene sus casillas separadas por `%%v`: con las seis (lo que
 * escribe el CAD clásico) cada una vale por su lugar; con menos (otros programas omiten las vacías) se reconocen por su
 * contenido: el símbolo, una tolerancia (con números o ⌀) o una referencia (letras). Un renglón sin `%%v` ni símbolo es
 * el identificador de referencia (sólo letras, o lo que venga después de la altura) o la altura de la zona proyectada
 * (con Ⓟ o cualquier otro texto).
 */
export function parseGdt(text: string): GdtFrame {
  const frame: GdtFrame = { rows: [] }
  for (const line of text.split(/\^J|\\P|\n/i)) {
    const all = line.split(/%%v/i).map(parseCell)
    const cells = all.filter((c) => c.symbol || c.text || c.projected || c.diameter)
    if (!cells.length) continue
    if (all.length === 1 && !cells[0].symbol) {
      const c = cells[0]
      if (c.projected) {
        frame.height = c.text
        frame.projected = true
        continue
      }
      // Después de la altura sólo puede venir el identificador (el CAD clásico acepta cualquier texto allí).
      if ((isLetters(c.text) || frame.height !== undefined) && !c.mc && !c.diameter) {
        frame.datumId = c.text.toUpperCase()
        continue
      }
      if (!c.diameter && !c.mc) {
        frame.height = c.text
        continue
      }
    }
    const row = emptyGdtRow()
    if (all.length === 6 && !all[0].text) {
      row.symbol = all[0].symbol ?? null
      row.tols = all.slice(1, 3).map(tolOf).filter((t): t is GdtTol => !!t)
      row.datums = all.slice(3).map(refOf).filter((d): d is GdtRef => !!d)
      frame.rows.push(row)
      continue
    }
    for (const c of cells) {
      if (c.symbol && !row.symbol && !row.tols.length && !row.datums.length) {
        row.symbol = c.symbol
        if (!c.text) continue
      }
      if (!c.text && !c.diameter) continue
      const tol = c.diameter || /\d/.test(c.text) || !isLetters(c.text)
      if (tol && row.tols.length < 2 && !row.datums.length) row.tols.push(tolOf(c)!)
      else if (row.datums.length < 3) row.datums.push(refOf(c)!)
    }
    frame.rows.push(row)
  }
  return frame
}

/** El cuadro en una línea legible (LIST, agente, paleta): `⌖ | ⌀0.1 Ⓜ | A | B`. */
export function gdtPlain(f: GdtFrame): string {
  const mc = (m?: GdtMc) => (m ? ` ${MC_CHAR[m]}` : '')
  const rows = f.rows.map((r) =>
    [r.symbol ? BY_ID.get(r.symbol)!.char : '', ...r.tols.map((t) => `${t.diameter ? '⌀' : ''}${t.value}${mc(t.mc)}`), ...r.datums.map((d) => `${d.letter}${mc(d.mc)}`)]
      .filter(Boolean)
      .join(' | '),
  )
  if (f.height || f.projected) rows.push(`${f.height ?? ''}${f.projected ? ' Ⓟ' : ''}`.trim())
  if (f.datumId) rows.push(`[${f.datumId}]`)
  return rows.join(' / ')
}

// --- Línea de comandos (`-TOLERANCE`) ----------------------------------------------------------------------------

const MC_OF: Record<string, GdtMc> = { M: 'M', L: 'L', S: 'S', 'Ⓜ': 'M', 'Ⓛ': 'L', 'Ⓢ': 'S' }

/** Quita la condición de material del final: `0.1(M)`, `0.1M`, `0.1 Ⓜ`, `A(M)`. */
function splitMc(s: string, letters: boolean): [string, GdtMc] {
  const paren = /\s*\(([MLS])\)$/i.exec(s) ?? /\s*([ⓂⓁⓈ])$/.exec(s)
  if (paren) return [s.slice(0, paren.index).trim(), MC_OF[paren[1].toUpperCase()]]
  // Sin paréntesis sólo detrás de un número (`0.1M`): en una referencia `AM` sería ambiguo.
  if (!letters) {
    const bare = /(\d)\s*([MLS])$/i.exec(s)
    if (bare) return [s.slice(0, bare.index + 1).trim(), MC_OF[bare[2].toUpperCase()]]
  }
  return [s.trim(), '']
}

/**
 * Un renglón tecleado: casillas separadas por `|`: símbolo (`POS`, `FLAT`… o su carácter), tolerancias (`D0.1(M)`,
 * `Ø0.05`, `%%c0.1`) y referencias (`A`, `B(M)`, `A-B`). Devuelve el renglón o el mensaje de error.
 */
export function parseGdtRowSpec(spec: string): GdtRow | string {
  const row = emptyGdtRow()
  const cells = spec.split('|').map((c) => decodeTextCodes(c.trim())).filter((c) => c !== '')
  for (const [i, raw] of cells.entries()) {
    const up = raw.toUpperCase()
    const sym = GDT_SYMBOLS.find((s) => s.key === up || s.char === raw || s.id.toUpperCase() === up)
    if (sym) {
      if (i !== 0) return `The symbol goes in the first cell: ${raw}`
      row.symbol = sym.id
      continue
    }
    let s = raw
    let diameter = false
    if (/^(?:[Ø⌀∅]|D(?=[\d.,]))/i.test(s)) {
      diameter = true
      s = s.slice(1).trim()
    }
    const looksTol = diameter || /\d/.test(s)
    const [value, mc] = splitMc(s, !looksTol)
    if (!value) return `Invalid cell: ${raw}`
    if (looksTol) {
      if (row.datums.length) return `Tolerances go before the datums: ${raw}`
      if (row.tols.length >= 2) return 'At most two tolerance values per row.'
      row.tols.push({ ...(diameter ? { diameter } : {}), value, ...(mc ? { mc } : {}) })
    } else {
      if (!isLetters(value)) return `Invalid datum reference: ${raw}`
      if (row.datums.length >= 3) return 'At most three datum references per row.'
      row.datums.push({ letter: value.toUpperCase(), ...(mc ? { mc } : {}) })
    }
  }
  if (!row.symbol && !row.tols.length && !row.datums.length) return 'Empty row.'
  return row
}

/** Letra de referencia válida (ISO 5459: mayúsculas; dos letras pasada la Z). */
export const validDatumLetter = (s: string): boolean => /^[A-Z]{1,2}$/.test(s.trim().toUpperCase())

/** La letra siguiente a las usadas (A, B… Z, AA…), para proponerla. */
export function nextDatumLetter(used: Iterable<string>): string {
  const set = new Set([...used].map((u) => u.trim().toUpperCase()))
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
  for (const a of ['', ...letters]) for (const b of letters) if (!set.has(a + b)) return a + b
  return 'A'
}

// --- Dibujo de los símbolos (cuadrado de 0 a 1, y hacia arriba) ---------------------------------------------------

const arc = (cx: number, cy: number, r: number, a0: number, a1: number, n = 16): Stroke =>
  Array.from({ length: n + 1 }, (_, i) => {
    const a = a0 + ((a1 - a0) * i) / n
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)] as Pt2
  })
const circle = (cx: number, cy: number, r: number): Stroke => arc(cx, cy, r, 0, Math.PI * 2, 24)
/** Flecha abierta de alabeo: tramo de `a` a `b` con dos barbas en `b`. */
const runoutArrow = (a: Pt2, b: Pt2): Stroke[] => {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]]
  const l = Math.hypot(dx, dy)
  const [ux, uy] = [dx / l, dy / l]
  const barb = (s: number): Pt2 => [b[0] - ux * 0.22 + -uy * 0.1 * s, b[1] - uy * 0.22 + ux * 0.1 * s]
  return [[a, b], [barb(1), b, barb(-1)]]
}
const C60 = Math.cos(Math.PI / 3)
const S60 = Math.sin(Math.PI / 3)

/** Trazos de cada característica (ISO 1101) en un cuadrado de 0 a 1. */
export const GDT_GLYPHS: Record<GdtSymbol, Stroke[]> = {
  straightness: [[[0.1, 0.5], [0.9, 0.5]]],
  flatness: [[[0.08, 0.3], [0.68, 0.3], [0.92, 0.7], [0.32, 0.7], [0.08, 0.3]]],
  circularity: [circle(0.5, 0.5, 0.36)],
  cylindricity: [
    circle(0.5, 0.5, 0.25),
    // Dos tangentes paralelas a 60°.
    [[0.5 - 0.25 * S60 - 0.42 * C60, 0.5 + 0.25 * C60 - 0.42 * S60], [0.5 - 0.25 * S60 + 0.42 * C60, 0.5 + 0.25 * C60 + 0.42 * S60]],
    [[0.5 + 0.25 * S60 - 0.42 * C60, 0.5 - 0.25 * C60 - 0.42 * S60], [0.5 + 0.25 * S60 + 0.42 * C60, 0.5 - 0.25 * C60 + 0.42 * S60]],
  ],
  lineProfile: [arc(0.5, 0.25, 0.4, 0, Math.PI)],
  surfaceProfile: [[...arc(0.5, 0.25, 0.4, 0, Math.PI), [0.9, 0.25]]],
  parallelism: [[[0.18, 0.15], [0.48, 0.85]], [[0.52, 0.15], [0.82, 0.85]]],
  perpendicularity: [[[0.1, 0.15], [0.9, 0.15]], [[0.5, 0.15], [0.5, 0.88]]],
  angularity: [[[0.88, 0.15], [0.1, 0.15], [0.88, 0.6]]],
  position: [circle(0.5, 0.5, 0.28), [[0.08, 0.5], [0.92, 0.5]], [[0.5, 0.08], [0.5, 0.92]]],
  concentricity: [circle(0.5, 0.5, 0.18), circle(0.5, 0.5, 0.38)],
  symmetry: [[[0.08, 0.5], [0.92, 0.5]], [[0.25, 0.25], [0.75, 0.25]], [[0.25, 0.75], [0.75, 0.75]]],
  circularRunout: runoutArrow([0.2, 0.15], [0.8, 0.85]),
  totalRunout: [...runoutArrow([0.1, 0.15], [0.55, 0.85]), ...runoutArrow([0.42, 0.15], [0.87, 0.85]), [[0.1, 0.15], [0.42, 0.15]]],
}

// --- Armado del cuadro en 2D ------------------------------------------------------------------------------------

/** Geometría del cuadro en coordenadas locales: origen en el medio del lado izquierdo del primer renglón, y hacia arriba. */
export interface GdtLayout {
  /** Recuadros y divisiones. */
  segs: Array<[Pt2, Pt2]>
  /** Símbolos y textos. */
  strokes: Stroke[]
  /** Ancho del primer renglón (allí se une la directriz). */
  width: number
  /** Extremos del conjunto: [xmin, ymin, xmax, ymax]. */
  box: [number, number, number, number]
}

type Piece = { kind: 'text'; s: string } | { kind: 'circled'; s: string } | { kind: 'symbol'; id: GdtSymbol }

/** Alto del recuadro de cada renglón (ISO 7083: el doble del alto de letra). */
export const GDT_ROW = 2

function pieceWidth(p: Piece, h: number): number {
  if (p.kind === 'text') return textWidth(p.s, h)
  if (p.kind === 'circled') return 1.5 * h
  return 1.3 * h
}

/** Trazos de una pieza que empieza en `x`, centrada en altura en `ym`. */
function pieceStrokes(p: Piece, x: number, ym: number, h: number): Stroke[] {
  if (p.kind === 'text') return layoutText(p.s, h).strokes.map((st) => st.map(([a, b]) => [a + x, b + ym - h / 2] as Pt2))
  if (p.kind === 'circled') {
    const r = 0.72 * h
    const cx = x + 0.75 * h
    const th = 0.8 * h
    const w = textWidth(p.s, th)
    const letter = layoutText(p.s, th).strokes.map((st) => st.map(([a, b]) => [a + cx - w / 2, b + ym - th / 2] as Pt2))
    return [arc(cx, ym, r, 0, Math.PI * 2, 20), ...letter]
  }
  const size = 1.3 * h
  return GDT_GLYPHS[p.id].map((st) => st.map(([a, b]) => [x + a * size, ym + (b - 0.5) * size] as Pt2))
}

function tolPieces(t: GdtTol): Piece[] {
  const out: Piece[] = []
  if (t.diameter) out.push({ kind: 'text', s: '⌀' })
  if (t.value) out.push({ kind: 'text', s: t.value })
  if (t.mc) out.push({ kind: 'circled', s: t.mc })
  return out
}

function refPieces(r: GdtRef): Piece[] {
  return r.mc ? [{ kind: 'text', s: r.letter }, { kind: 'circled', s: r.mc }] : [{ kind: 'text', s: r.letter }]
}

/**
 * Arma el cuadro con el alto de letra `h`: cada renglón mide `2h` de alto; la casilla del símbolo es cuadrada y las demás
 * tienen el ancho de su contenido más `h` (nunca menos que el alto). La zona proyectada y el identificador de referencia
 * van debajo, en una casilla cada uno.
 */
export function gdtLayout(f: GdtFrame, h: number): GdtLayout {
  const H = GDT_ROW * h
  const gap = 0.2 * h
  const segs: Array<[Pt2, Pt2]> = []
  const strokes: Stroke[] = []
  const lines: Piece[][][] = f.rows.map((r) => [...(r.symbol ? [[{ kind: 'symbol', id: r.symbol } as Piece]] : []), ...r.tols.map(tolPieces), ...r.datums.map(refPieces)].filter((c) => c.length))
  if (f.height || f.projected) lines.push([[...(f.height ? [{ kind: 'text', s: f.height } as Piece] : []), ...(f.projected ? [{ kind: 'circled', s: 'P' } as Piece] : [])]])
  if (f.datumId) lines.push([[{ kind: 'text', s: f.datumId }]])
  let top = H / 2
  let width = 0
  let maxX = 0
  lines.forEach((cells, ri) => {
    if (!cells.length) return
    const bottom = top - H
    const ym = top - H / 2
    let x = 0
    const xs: number[] = []
    for (const cell of cells) {
      const content = cell.reduce((s, p) => s + pieceWidth(p, h), 0) + gap * (cell.length - 1)
      // La casilla del símbolo es cuadrada (ISO 7083); las demás, el contenido más un margen de h/2 por lado.
      const w = cell.length === 1 && cell[0].kind === 'symbol' ? H : Math.max(H, content + h)
      let px = x + (w - content) / 2
      for (const p of cell) {
        strokes.push(...pieceStrokes(p, px, ym, h))
        px += pieceWidth(p, h) + gap
      }
      x += w
      xs.push(x)
    }
    segs.push([[0, top], [x, top]], [[0, bottom], [x, bottom]], [[0, top], [0, bottom]])
    for (const xi of xs) segs.push([[xi, top], [xi, bottom]])
    if (ri === 0) width = x
    maxX = Math.max(maxX, x)
    top = bottom
  })
  return { segs, strokes, width, box: [0, top, maxX, H / 2] }
}

/** Recuadro del símbolo de referencia (ISO 5459): la letra en un cuadrado de `2h` (más ancho si son dos letras), centrado en el origen. */
export function datumBoxLayout(letter: string, h: number): { segs: Array<[Pt2, Pt2]>; strokes: Stroke[]; w: number; H: number } {
  const H = GDT_ROW * h
  const tw = textWidth(letter, h)
  const w = Math.max(H, tw + h)
  const [x0, x1, y0, y1] = [-w / 2, w / 2, -H / 2, H / 2]
  const segs: Array<[Pt2, Pt2]> = [[[x0, y0], [x1, y0]], [[x1, y0], [x1, y1]], [[x1, y1], [x0, y1]], [[x0, y1], [x0, y0]]]
  const strokes = layoutText(letter, h).strokes.map((st) => st.map(([a, b]) => [a - tw / 2, b - h / 2] as Pt2))
  return { segs, strokes, w, H }
}
