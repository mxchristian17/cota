import { createHash } from 'node:crypto'
import { DENIED_HASHES } from './denylist.hashes'

/**
 * Productos de la competencia que no se nombran en los casos de evaluación, en lo que dice el agente ni en lo que se
 * ve en una grabación: los videos de las corridas son material público. Se permiten alusiones genéricas («como en el
 * CAD clásico»).
 *
 * Este código es público y no nombra a nadie: la lista se guarda sólo como SHA-256 de cada término normalizado
 * (`denylist.hashes.ts`, generado). El texto revisado se parte en palabras y se compara el hash de cada palabra y de
 * cada grupo de palabras seguidas. Quien mantiene la lista la tiene legible en una copia privada y regenera los hashes
 * con `npm run agent:eval:denylist -- <lista.txt>` (formato en `tools/agent-eval/denylistHashes.ts`).
 */

/** Hashes de la lista, tal como los escribe el generador. */
export interface DenyHashes {
  /** Términos que cuentan con cualquier combinación de mayúsculas. */
  anyCase: readonly string[]
  /** Términos que sólo cuentan con sus mayúsculas exactas: en minúscula también son palabras comunes. */
  exactCase: readonly string[]
  /** Palabras del término más largo: hasta cuántas palabras seguidas se revisan juntas. */
  maxWords: number
}

export interface DenyList {
  anyCase: ReadonlySet<string>
  exactCase: ReadonlySet<string>
  maxWords: number
}

/** Una palabra: letras y dígitos seguidos (sin acentos, ya quitados). */
const WORD = /[\p{L}\p{N}]+/gu
/** Entre las palabras de un mismo término: espacios, guiones o guiones bajos, o nada. */
const JOIN = /^[\s_-]+$/u
/** Un guion o un guion bajo pegado a una palabra la hace parte de otra («xxx-like», «_xxx»). */
const GLUE = /^[-_]$/

const stripMarks = (s: string): string => s.normalize('NFD').replace(/\p{M}+/gu, '')

/** Sin acentos, con las palabras separadas por un espacio y en minúsculas (salvo `keepCase`). */
export function normalizeTerm(term: string, keepCase = false): string {
  const s = (stripMarks(term).match(WORD) ?? []).join(' ')
  return keepCase ? s : s.toLowerCase()
}

export const hashTerm = (normalized: string): string => createHash('sha256').update(normalized, 'utf8').digest('hex')

/** Hashes de un término: con las palabras separadas y, si tiene varias, también pegadas («Ab Cd» y «AbCd»). */
export function termHashes(term: string, exactCase = false): string[] {
  const spaced = normalizeTerm(term, exactCase)
  if (!spaced) return []
  return spaced.includes(' ') ? [hashTerm(spaced), hashTerm(spaced.replace(/ /g, ''))] : [hashTerm(spaced)]
}

export const makeDenyList = (h: DenyHashes): DenyList => ({ anyCase: new Set(h.anyCase), exactCase: new Set(h.exactCase), maxWords: Math.max(1, h.maxWords) })

/** La lista del proyecto. */
export const DENYLIST: DenyList = makeDenyList(DENIED_HASHES)

interface Word {
  text: string
  start: number
  end: number
}

/**
 * Términos de la lista que aparecen en el texto: cada aparición tal como está escrita (sin acentos), sin repetir y en
 * orden. Una palabra cuenta entera (no dentro de otra ni pegada con guion a otra); entre las palabras de un término
 * valen espacios, guiones o guiones bajos, y un término de varias palabras también se reconoce con ellas pegadas.
 */
export function deniedTerms(text: string, list: DenyList = DENYLIST): string[] {
  const plain = stripMarks(text)
  const words: Word[] = [...plain.matchAll(WORD)].map((m) => ({ text: m[0], start: m.index, end: m.index + m[0].length }))
  const cache = new Map<string, string>()
  const hash = (s: string): string => {
    let h = cache.get(s)
    if (h === undefined) cache.set(s, (h = hashTerm(s)))
    return h
  }
  const listed = (form: string): boolean => list.anyCase.has(hash(form.toLowerCase())) || (list.exactCase.size > 0 && list.exactCase.has(hash(form)))
  const found = new Set<string>()
  for (let i = 0; i < words.length; i++) {
    if (GLUE.test(plain[words[i].start - 1] ?? '')) continue
    for (let j = i; j < Math.min(words.length, i + list.maxWords); j++) {
      if (j > i && !JOIN.test(plain.slice(words[j - 1].end, words[j].start))) break
      if (GLUE.test(plain[words[j].end] ?? '')) continue
      const form = words
        .slice(i, j + 1)
        .map((w) => w.text)
        .join(' ')
      if (listed(form)) found.add(plain.slice(words[i].start, words[j].end))
    }
  }
  return [...found]
}
