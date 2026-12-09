import { decodeTextCodes } from '../text/codes'
import { emptyLayout, stackParts, textW, type SymLayout } from './symbolDraw'

/**
 * Símbolo de aristas de forma no definida (ISO 13715). Puro: modelo, texto (`-0,3|A2`,
 * `GENERAL|-0,3|(+0,3)|(-0,1)`, lo que guarda `textOverride` de la cota `EDGE`) y dibujo en los ejes del símbolo con
 * la esquina en el origen.
 *
 * El valor lleva su signo: `+` exceso de material permitido (rebaba, pasada), `-` falta de material (rebaje), `±`
 * cualquiera de los dos; dos valores son los límites. Va en el área a1 (dentro de la esquina) o, para indicar la
 * dirección de la rebaba o del rebaje, en a2 (arriba a la izquierda) o a3 (abajo a la derecha). La indicación general
 * (rótulo) no lleva directriz y pone entre paréntesis las excepciones.
 */

export type EdgeArea = 'a1' | 'a2' | 'a3'

export interface EdgeSymbol {
  /** Valor con signo; dos valores separados por espacio = límites. */
  value: string
  area?: Exclude<EdgeArea, 'a1'>
  /** Indicación general para el rótulo (sin directriz). */
  general?: boolean
  /** Excepciones de la indicación general. */
  exceptions?: string[]
}

/** `+-` y `%%p` → `±`; el menos tipográfico → `-`; sin espacios entre el signo y el número. */
export function normalizeEdgeValue(s: string): string {
  return stackParts(
    decodeTextCodes(s)
      .replace(/\+-|-\+/g, '±')
      .replace(/[−–]/g, '-')
      .replace(/([+\-±])\s+(?=\d)/g, '$1'),
  ).join(' ')
}

/** Valor válido: uno o dos números (o sólo el signo), cada uno con su signo. */
export const validEdgeValue = (s: string): boolean => {
  const parts = stackParts(normalizeEdgeValue(s))
  return parts.length >= 1 && parts.length <= 2 && parts.every((p) => /^[+\-±](?:\d+(?:[.,]\d+)?)?$/.test(p))
}

/** Lee el texto del símbolo. */
export function parseEdge(text: string): EdgeSymbol {
  const out: EdgeSymbol = { value: '' }
  for (const raw of text.split('|')) {
    const token = raw.trim()
    const up = token.toUpperCase()
    const exc = /^\((.*)\)$/.exec(token)
    if (up === 'A2' || up === 'A3') out.area = up.toLowerCase() as 'a2' | 'a3'
    else if (up === 'GENERAL') out.general = true
    else if (exc) {
      const v = normalizeEdgeValue(exc[1])
      if (v) (out.exceptions ??= []).push(v)
    } else if (token && up !== 'A1' && !out.value) out.value = normalizeEdgeValue(token)
  }
  return out
}

/** Texto canónico: el valor, el área y la indicación general con sus excepciones. */
export function formatEdge(e: EdgeSymbol): string {
  const parts = [normalizeEdgeValue(e.value)]
  if (e.area) parts.push(e.area.toUpperCase())
  if (e.general) parts.push('GENERAL', ...(e.exceptions ?? []).map((x) => `(${normalizeEdgeValue(x)})`))
  return parts.filter(Boolean).join('|')
}

/** En una línea (paleta, LIST, agente). */
export function edgePlain(e: EdgeSymbol): string {
  const out = [`edge ${e.value || '?'}`]
  if (e.area) out.push(`in ${e.area}`)
  if (e.general) out.push(`general note${e.exceptions?.length ? ` (except ${e.exceptions.join(', ')})` : ''}`)
  return out.join('; ')
}

// --- Dibujo ------------------------------------------------------------------------------------------------------

/** Margen entre la esquina y los valores, y paso entre dos límites (en altos de letra). */
const PAD = 0.4
const PITCH = 1.3

/** Esquina con el valor en su área, desde `x0`; devuelve el ancho hacia la derecha. */
function corner(out: SymLayout, value: string, area: EdgeArea, x0: number, h: number): number {
  const lines = stackParts(value)
  const pad = PAD * h
  const pitch = PITCH * h
  const tw = Math.max(0, ...lines.map((l) => textW(l, h)))
  const blockH = h + pitch * Math.max(0, lines.length - 1)
  const V = Math.max(2 * h, area === 'a3' ? 0 : 2 * pad + blockH)
  const W = Math.max(2 * h, area === 'a2' ? 0 : 2 * pad + tw)
  out.segs.push([[x0, 0], [x0, V]], [[x0, 0], [x0 + W, 0]])
  lines.forEach((s, i) => {
    if (area === 'a3') out.texts.push({ at: [x0 + pad, -pad - h - pitch * i], s, h, align: 'left' })
    else {
      const y = pad + pitch * (lines.length - 1 - i)
      out.texts.push(area === 'a2' ? { at: [x0 - pad, y], s, h, align: 'right' } : { at: [x0 + pad, y], s, h, align: 'left' })
    }
  })
  return W
}

/** El símbolo con el alto de letra `h` y la esquina en el origen; la indicación general sigue con sus excepciones. */
export function edgeLayout(e: EdgeSymbol, h: number): SymLayout {
  const out = emptyLayout()
  let x = corner(out, e.value, e.general ? 'a1' : (e.area ?? 'a1'), 0, h)
  if (!e.general || !e.exceptions?.length) return out
  const y = PAD * h
  x += 0.8 * h
  out.texts.push({ at: [x, y], s: '(', h, align: 'left' })
  x += textW('(', h) + 0.4 * h
  for (const ex of e.exceptions) x += corner(out, ex, 'a1', x, h) + 0.6 * h
  out.texts.push({ at: [x - 0.2 * h, y], s: ')', h, align: 'left' })
  return out
}
