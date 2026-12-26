import type { PartRecipe } from '../document/types'
import { designation, FAMILIES, partFamily, type PartFamily } from './library'

/**
 * Buscar una pieza estándar escribiendo: «allen m8 30», «iso 4017 m10», «tuerca». Cada palabra tiene que estar en la norma, el nombre o los otros nombres de la familia;
 * lo que parece una medida (`M8`) o un largo (`40`) elige la pieza.
 */
export interface PartQuery {
  families: PartFamily[]
  /** La que se nombra sin lugar a dudas: la única que coincide, o la común de las que coinciden. */
  one?: PartFamily
  size?: string
  length?: number
}

const plain = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const wordsOf = (f: PartFamily): string => plain(`${f.id} ${f.standard} ${f.standard.replace(/\s/g, '')} ${f.name} ${f.also}`)

export function searchParts(text: string): PartQuery {
  const out: PartQuery = { families: [...FAMILIES] }
  // `M8x40` y `ISO 4017 - M8 x 40` se escriben de las dos formas.
  const words = plain(text).replace(/(m\d+)\s*x\s*(\d+)/g, '$1 $2').split(/[^\p{L}\d.]+/u).filter(Boolean)
  const names: string[] = []
  for (const w of words) {
    if (/^m\d+$/.test(w)) {
      out.size = w.toUpperCase()
      continue
    }
    const named = out.families.filter((f) => wordsOf(f).includes(w))
    // Un número que no es de una norma es el largo; con una medida ya escrita, siempre.
    if (/^\d+$/.test(w) && (out.size || !named.length)) out.length = Number(w)
    else {
      out.families = named
      names.push(w)
    }
  }
  const { size } = out
  if (size) out.families = out.families.filter((f) => f.sizes.includes(size))
  const usual = (f: PartFamily): boolean => !!f.usual && names.length > 0 && names.every((w) => plain(f.usual!).split(' ').includes(w))
  out.one = out.families.length === 1 ? out.families[0] : out.families.find(usual)
  return out
}

const nearest = (list: readonly number[], v: number): number => list.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a))
const metric = (size: string): number => Number(size.slice(1))

/** Una receta que existe, lo más parecida a lo pedido: la medida y el largo normales más próximos. */
export function recipeFor(f: PartFamily, size?: string, length?: number): PartRecipe {
  const want = metric(size ?? 'M8')
  const own = size && f.sizes.includes(size) ? size : f.sizes.reduce((a, b) => (Math.abs(metric(b) - want) < Math.abs(metric(a) - want) ? b : a))
  return f.lengths ? { family: f.id, size: own, length: nearest(f.lengths(own), length ?? 5 * metric(own)) } : { family: f.id, size: own }
}

/** La pieza que nombra un texto, si nombra una sola familia; lo que no dice sale de `last`. */
export function parsePart(text: string, last: PartRecipe): PartRecipe | null {
  const q = searchParts(text)
  const own = q.families.find((f) => f.id === last.family)
  const f = q.one ?? (own && !/[a-z]{2}|\d{4}/.test(plain(text)) ? own : null)
  return f ? recipeFor(f, q.size ?? last.size, q.length ?? last.length) : null
}

export const sameRecipe = (a: PartRecipe, b: PartRecipe): boolean => a.family === b.family && a.size === b.size && a.length === b.length
/** Clave corta para guardar una pieza en las preferencias. */
export const recipeKey = (r: PartRecipe): string => designation(r)
export const recipeName = (r: PartRecipe): string => partFamily(r.family)?.name ?? r.family
