import { decodeTextCodes } from '../text/codes'
import { circleArc, emptyLayout, textW, type SymLayout } from './symbolDraw'

/**
 * Símbolo de estado superficial (ISO 21920-1:2021, que reemplazó a ISO 1302; IRAM 4517). Puro: modelo, texto
 * (`MRR|Ra 3,2|U Rz 12,5|METHOD=Ground|LAY=M|ALLOW=0,5|AROUND`, lo que guarda `textOverride` de la cota `SURFACE`) y
 * dibujo en los ejes del símbolo con el vértice en el origen.
 *
 * Posiciones de la norma: requisitos (a, b…) debajo de la línea horizontal, método de fabricación (c) encima,
 * orientación de las huellas (d) abajo a la derecha del brazo largo y sobremedida de mecanizado (e) a la izquierda.
 */

/** Cualquier proceso (APA), con arranque de material (MRR) o sin arranque de material (NMR). */
export type SurfaceProcess = 'APA' | 'MRR' | 'NMR'
/** Orientación de las huellas (lay). */
export type LaySymbol = '=' | '⊥' | 'X' | 'M' | 'C' | 'R' | 'P'

export interface SurfaceSymbol {
  process: SurfaceProcess
  /** Renglones de requisito, en orden (posiciones a, b…). */
  lines: string[]
  /** Método de fabricación (posición c). */
  method?: string
  lay?: LaySymbol
  /** Sobremedida de mecanizado (posición e). */
  allowance?: string
  /** Todo alrededor del contorno. */
  allAround?: boolean
}

export const SURFACE_PROCESSES: ReadonlyArray<{ id: SurfaceProcess; label: string; key: string }> = [
  { id: 'APA', label: 'Any process allowed', key: 'Any' },
  { id: 'MRR', label: 'Material removal required', key: 'Required' },
  { id: 'NMR', label: 'Material removal not allowed', key: 'Prohibited' },
]

export const LAY_SYMBOLS: ReadonlyArray<{ id: LaySymbol; label: string; keys: string[] }> = [
  { id: '=', label: 'Parallel to the projection plane', keys: ['=', 'PAR', 'PARALLEL'] },
  { id: '⊥', label: 'Perpendicular to the projection plane', keys: ['⊥', 'PERP', 'PERPENDICULAR', 'T'] },
  { id: 'X', label: 'Crossed in two oblique directions', keys: ['X', 'CROSSED'] },
  { id: 'M', label: 'Multidirectional', keys: ['M', 'MULTI', 'MULTIDIRECTIONAL'] },
  { id: 'C', label: 'Approximately circular', keys: ['C', 'CIRCULAR'] },
  { id: 'R', label: 'Approximately radial', keys: ['R', 'RADIAL'] },
  { id: 'P', label: 'Particulate, non-directional', keys: ['P', 'PARTICULATE'] },
]

/** Orientación de las huellas tecleada (`=`, `PERP`, `⊥`, `X`…): `null` si no es ninguna; `''` si está vacía. */
export function laySymbolOf(s: string): LaySymbol | '' | null {
  const up = s.trim().toUpperCase()
  if (!up || up === 'NONE') return ''
  return LAY_SYMBOLS.find((l) => l.keys.includes(up))?.id ?? null
}

const PROCESS = new Set<string>(['APA', 'MRR', 'NMR'])

/** Lee el texto del símbolo. Lo que no es una opción conocida es un renglón de requisito. */
export function parseSurface(text: string): SurfaceSymbol {
  const out: SurfaceSymbol = { process: 'APA', lines: [] }
  for (const raw of text.split('|')) {
    const token = decodeTextCodes(raw).trim()
    if (!token) continue
    const up = token.toUpperCase()
    const kv = /^(METHOD|LAY|ALLOW)\s*=(.*)$/i.exec(token)
    if (PROCESS.has(up)) out.process = up as SurfaceProcess
    else if (up === 'AROUND') out.allAround = true
    else if (kv) setOption(out, kv[1].toUpperCase(), kv[2].trim())
    else {
      // La forma de texto de la norma, «MRR Ra 3,2»: el proceso delante del primer requisito.
      const lead = /^(APA|MRR|NMR)\s+(.+)$/i.exec(token)
      if (lead) out.process = lead[1].toUpperCase() as SurfaceProcess
      out.lines.push(lead ? lead[2] : token)
    }
  }
  return out
}

function setOption(out: SurfaceSymbol, key: string, value: string): void {
  if (!value) return
  if (key === 'METHOD') out.method = value
  else if (key === 'ALLOW') out.allowance = value
  else {
    const lay = laySymbolOf(value)
    if (lay) out.lay = lay
  }
}

/** Texto canónico (el proceso primero, después los requisitos y las opciones). */
export function formatSurface(s: SurfaceSymbol): string {
  const parts: string[] = [s.process, ...s.lines.map((l) => l.trim()).filter(Boolean)]
  if (s.method?.trim()) parts.push(`METHOD=${s.method.trim()}`)
  if (s.lay) parts.push(`LAY=${s.lay}`)
  if (s.allowance?.trim()) parts.push(`ALLOW=${s.allowance.trim()}`)
  if (s.allAround) parts.push('AROUND')
  return parts.join('|')
}

/** En una línea (paleta, LIST, agente): `MRR Ra 3,2 / U Rz 12,5; method Ground; lay M; allowance 0,5; all around`. */
export function surfacePlain(s: SurfaceSymbol): string {
  const out = [[s.process, s.lines.join(' / ')].filter(Boolean).join(' ')]
  if (s.method) out.push(`method ${s.method}`)
  if (s.lay) out.push(`lay ${s.lay}`)
  if (s.allowance) out.push(`allowance ${s.allowance}`)
  if (s.allAround) out.push('all around')
  return out.join('; ')
}

// --- Dibujo ------------------------------------------------------------------------------------------------------

/** cot 60°: los dos brazos forman 60° con la superficie. */
const COT60 = 1 / Math.sqrt(3)
/** Alto del brazo corto (H1 = 1,4 h, ISO 1302 anexo A). */
export const SURF_H1 = 1.4
/** Alto mínimo del brazo largo (H2 = 3 h) y paso entre renglones de requisito. */
const SURF_H2 = 3
const PITCH = 1.6

/** Orientación de las huellas a partir de (`x`, `y`): `=` y `⊥` con trazos, las letras con la fuente. */
function layGlyph(out: SymLayout, lay: LaySymbol, x: number, y: number, h: number): void {
  const w = 0.8 * h
  if (lay === '=') out.segs.push([[x, y + 0.3 * h], [x + w, y + 0.3 * h]], [[x, y + 0.7 * h], [x + w, y + 0.7 * h]])
  else if (lay === '⊥') out.segs.push([[x, y], [x + w, y]], [[x + w / 2, y], [x + w / 2, y + h]])
  else out.texts.push({ at: [x, y], s: lay, h, align: 'left' })
}

/**
 * El símbolo con el alto de letra `h`, el vértice en el origen y hacia arriba: brazo corto de 1,4 h y largo de al menos
 * 3 h (crece con los renglones), los dos a 60° de la superficie; barra de arranque de material o círculo inscrito de
 * «sin arranque»; con requisitos, método o «todo alrededor», la línea horizontal sobre el brazo largo.
 */
export function surfaceLayout(s: SurfaceSymbol, h: number): SymLayout {
  const out = emptyLayout()
  const lines = s.lines.filter((l) => l.trim())
  const n = lines.length
  const H1 = SURF_H1 * h
  const H2 = Math.max(SURF_H2 * h, 1.5 * h + PITCH * h * Math.max(0, n - 1) + (s.lay ? 1.6 : 0.6) * h)
  const xs = -H1 * COT60
  const xl = H2 * COT60
  out.segs.push([[xs, H1], [0, 0]], [[0, 0], [xl, H2]])
  if (s.process === 'MRR') out.segs.push([[xs, H1], [H1 * COT60, H1]])
  else if (s.process === 'NMR') out.arcs.push(circleArc([0, (2 * H1) / 3], H1 / 3))
  const x0 = xl + 0.3 * h
  let w = 0
  lines.forEach((t, i) => {
    out.texts.push({ at: [x0, H2 - 1.5 * h - PITCH * h * i], s: t, h, align: 'left' })
    w = Math.max(w, textW(t, h))
  })
  if (s.method) {
    out.texts.push({ at: [x0, H2 + 0.4 * h], s: s.method, h, align: 'left' })
    w = Math.max(w, textW(s.method, h))
  }
  if (n || s.method || s.allAround) out.segs.push([[xl, H2], [Math.max(xl + 1.5 * h, x0 + w + 0.3 * h), H2]])
  if (s.allAround) out.arcs.push(circleArc([xl, H2], 0.4 * h))
  // Abajo, a la altura de un renglón: a la derecha del brazo largo (d) y a la izquierda del corto (e).
  const side = 1.2 * h * COT60 + 0.4 * h
  if (s.lay) layGlyph(out, s.lay, side, 0.2 * h, h)
  if (s.allowance) out.texts.push({ at: [-side, 0.2 * h], s: s.allowance, h, align: 'right' })
  return out
}
