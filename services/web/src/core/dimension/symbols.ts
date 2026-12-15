import type { DimensionProps } from '../document/types'

/**
 * Símbolos normalizados del texto de cota (conjunto de ISO 129-1 / IRAM 4513) y designación de la clase de
 * tolerancia ISO 286. Todo va en el texto manual de la cota con `<>` (la medida, con el prefijo automático R/⌀), como
 * en el CAD clásico: así viaja al DXF/DWG sin datos nuevos y se edita en la paleta. El diámetro es ⌀ (U+2300), el
 * mismo de la cota de diámetro, que el DXF escribe como `%%c`. Puro, sin React.
 */

export type DimSymbolKind =
  | 'diameter'
  | 'spherical'
  | 'square'
  | 'reference'
  | 'count'
  | 'chamfer'
  | 'depth'
  | 'counterbore'
  | 'countersink'
  | 'fit'
  | 'none'

export const DIM_SYMBOL_CHARS = { diameter: '⌀', square: '□', counterbore: '⌴', countersink: '⌵', depth: '↧', arc: '⌒', times: '×' } as const

/** Prefijo de cantidad «4× » al principio del texto. */
const COUNT_RE = /^\d+× /
/** ¿El texto ya tiene un diámetro (manual o el automático de la cota de diámetro)? */
const HAS_DIAMETER = /[Ø⌀∅]/

/**
 * Clase de tolerancia ISO 286 escrita como en el plano: agujero en mayúsculas (H7, JS7, ZC11), eje en minúsculas (g6,
 * js6) o un ajuste agujero/eje (H7/g6). Grados IT01, IT0 e IT1 a IT18. Devuelve la designación normalizada o null.
 */
export function parseFitDesignation(text: string): string | null {
  const t = text.trim().replace(/\s+/g, '')
  const one = (s: string, hole: boolean): string | null => {
    const m = /^([A-Za-z]{1,2})(01|0|1[0-8]|[1-9])$/.exec(s)
    if (!m) return null
    const letters = m[1]
    const ok = hole ? /^(A|B|C|CD|D|E|EF|F|FG|G|H|J|JS|K|M|N|P|R|S|T|U|V|X|Y|Z|ZA|ZB|ZC)$/ : /^(a|b|c|cd|d|e|ef|f|fg|g|h|j|js|k|m|n|p|r|s|t|u|v|x|y|z|za|zb|zc)$/
    return ok.test(letters) ? letters + m[2] : null
  }
  const parts = t.split('/')
  if (parts.length === 1) return one(t, /^[A-Z]/.test(t)) ?? null
  if (parts.length !== 2) return null
  const h = one(parts[0], true)
  const s = one(parts[1], false)
  return h && s ? `${h}/${s}` : null
}

/** Base editable: el texto manual con `<>`; si no hay texto manual, la medida sola (`<>`). */
function baseOf(override: string | null | undefined): string {
  if (override === undefined || override === null || override.trim() === '') return '<>'
  return override
}

/** Inserta `prefix` después de la cantidad «N× » (si la hay): «4× ⌴⌀<>». */
function withPrefix(base: string, prefix: string): string {
  const m = COUNT_RE.exec(base)
  return m ? m[0] + prefix + base.slice(m[0].length) : prefix + base
}

/**
 * Texto manual de una cota con el símbolo `kind` agregado. `dimType` decide los casos que dependen de la cota (una
 * cota de radio o de diámetro ya trae R/⌀: «Spherical» antepone S → SR10 / S⌀20; en una lineal pone S⌀). `arg` es la
 * cantidad (count), la profundidad (depth) o la clase ISO 286 (fit). Devuelve null para «none» (vuelve a la medida).
 * Lanza un error si falta o es inválido el valor que el símbolo necesita.
 */
/** Cotas que llevan símbolos de medida: no las directrices, los marcos de tolerancia y referencias ni los símbolos
 * de fabricación. */
const NO_SYMBOL = new Set<DimensionProps['dimType']>(['LEADER', 'MLEADER', 'TOLERANCE', 'DATUM', 'SURFACE', 'WELD', 'EDGE'])
export const takesDimSymbol = (dimType: DimensionProps['dimType']): boolean => !NO_SYMBOL.has(dimType)

export function applyDimSymbol(override: string | null | undefined, kind: DimSymbolKind, dimType: DimensionProps['dimType'], arg?: string): string | null {
  if (kind === 'none') return null
  const base = baseOf(override)
  const radial = dimType === 'RADIUS' || dimType === 'DIAMETER' || dimType === 'JOGGED'
  switch (kind) {
    case 'diameter':
      return radial || HAS_DIAMETER.test(base) ? base : withPrefix(base, '⌀')
    case 'spherical':
      if (/S[RØ⌀]/.test(base)) return base
      return withPrefix(base, radial ? 'S' : HAS_DIAMETER.test(base) ? 'S' : 'S⌀')
    case 'square':
      return base.includes('□') ? base : withPrefix(base, '□')
    case 'counterbore':
      return base.includes('⌴') ? base : withPrefix(base, '⌴')
    case 'countersink':
      return base.includes('⌵') ? base : withPrefix(base, '⌵')
    case 'reference':
      return /^\(.*\)$/.test(base) ? base : `(${base})`
    case 'chamfer':
      return /× ?45°$/.test(base) ? base : `${base} × 45°`
    case 'count': {
      const n = Number(arg)
      if (!Number.isInteger(n) || n < 2) throw new Error('The number of features must be a whole number of 2 or more.')
      return `${n}× ${base.replace(COUNT_RE, '')}`
    }
    case 'depth': {
      const v = (arg ?? '').trim()
      if (!/^\d+([.,]\d+)?$/.test(v) || Number(v.replace(',', '.')) <= 0) throw new Error('The depth must be a positive number.')
      return `${base.replace(/ ↧\S+$/, '')} ↧${v}`
    }
    case 'fit': {
      const fit = parseFitDesignation(arg ?? '')
      if (!fit) throw new Error('Invalid ISO 286 tolerance class. Use H7, g6, JS7, js6 or H7/g6.')
      return `${base.replace(/ [A-Za-z]{1,2}\d{1,2}(\/[A-Za-z]{1,2}\d{1,2})?$/, '')} ${fit}`
    }
  }
}
