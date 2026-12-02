import { describe, expect, it } from 'vitest'
import { DENIED_HASHES } from './denylist.hashes'
import { deniedTerms, DENYLIST, hashTerm, makeDenyList, normalizeTerm, termHashes } from './denylist'

/** Lista de mentira: los tests no nombran productos reales (este archivo es público). */
const FAKE = makeDenyList({
  anyCase: [...termHashes('Zorblax'), ...termHashes('Quux Draft 9'), ...termHashes('Blip-Cad')],
  exactCase: [...termHashes('Wombat', true), ...termHashes('Tin Can', true)],
  maxWords: 3,
})

describe('Lista de productos de la competencia (sólo hashes)', () => {
  it('normaliza: sin acentos, palabras separadas por un espacio, minúsculas salvo que se pida', () => {
    expect(normalizeTerm('  Zörblax--Pro_9 ')).toBe('zorblax pro 9')
    expect(normalizeTerm('Tin  Can', true)).toBe('Tin Can')
    expect(normalizeTerm('-- !')).toBe('')
    expect(termHashes('...')).toEqual([])
    expect(hashTerm('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad') // SHA-256 de referencia
  })

  it('un término de varias palabras se guarda separado y pegado', () => {
    expect(termHashes('Quux Draft')).toEqual([hashTerm('quux draft'), hashTerm('quuxdraft')])
    expect(termHashes('Tin Can', true)).toEqual([hashTerm('Tin Can'), hashTerm('TinCan')])
  })

  it('detecta sin importar mayúsculas, acentos ni separadores, y devuelve el texto tal como aparece', () => {
    expect(deniedTerms('Do it like in ZORBLAX', FAKE)).toEqual(['ZORBLAX'])
    expect(deniedTerms('Export for QuuxDraft9 and Quux-Draft 9, or quux_draft_9', FAKE)).toEqual(['QuuxDraft9', 'Quux-Draft 9', 'quux_draft_9'])
    expect(deniedTerms('Zörblax or blip cad? BlipCad!', FAKE)).toEqual(['Zorblax', 'blip cad', 'BlipCad'])
    expect(deniedTerms('Zorblax, then zorblax again', FAKE)).toEqual(['Zorblax', 'zorblax'])
  })

  it('los términos de mayúsculas exactas sólo cuentan escritos así', () => {
    expect(deniedTerms('Open it in Tin Can or Wombat', FAKE)).toEqual(['Tin Can', 'Wombat'])
    expect(deniedTerms('a wombat in a tin can; TinCan', FAKE)).toEqual(['TinCan'])
  })

  it('no salta dentro de otra palabra, pegado con guion o con las palabras de un término separadas por otra cosa', () => {
    expect(deniedTerms('XZorblax, zorblax2, zorblax-like, pre-zorblax, _zorblax', FAKE)).toEqual([])
    expect(deniedTerms('Quux, Draft 9; blip. cad; Blip / Cad', FAKE)).toEqual([])
    expect(deniedTerms('', FAKE)).toEqual([])
  })

  it('una lista vacía no detecta nada', () => {
    expect(deniedTerms('Zorblax', makeDenyList({ anyCase: [], exactCase: [], maxWords: 0 }))).toEqual([])
  })

  it('la lista del proyecto: sólo SHA-256 en hexadecimal, ordenados y sin repetir', () => {
    for (const xs of [DENIED_HASHES.anyCase, DENIED_HASHES.exactCase]) {
      for (const h of xs) expect(h).toMatch(/^[0-9a-f]{64}$/)
      expect([...xs]).toEqual([...new Set(xs)].sort())
    }
    expect(DENIED_HASHES.anyCase.length + DENIED_HASHES.exactCase.length).toBeGreaterThanOrEqual(40)
    expect(DENYLIST.maxWords).toBeGreaterThanOrEqual(2)
  })

  it('la lista del proyecto no salta con alusiones genéricas ni con vocabulario de CAD', () => {
    const generic = 'As in classic CAD programs, fillet the edges of the solid, extrude the profile and revolve the sketch. Cota is a free CAD.'
    expect(deniedTerms(generic)).toEqual([])
  })
})
