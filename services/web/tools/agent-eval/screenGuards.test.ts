import { describe, expect, it } from 'vitest'
import { makeDenyList, termHashes } from '../../src/agent/eval/denylist'
import { containsSecret, GUARD_BINDING, GUARD_SCAN, GUARD_SCRIPT, ScreenGuard, secretsFromEnv } from './screenGuards'

/** Competencia de mentira (los tests públicos no nombran productos reales). */
const FAKE = makeDenyList({ anyCase: termHashes('Zorblax'), exactCase: [], maxWords: 1 })
/** Marca de mentira: cuenta sólo en mayúsculas y como palabra entera. */
const BRAND = makeDenyList({ anyCase: [], exactCase: termHashes('QWRT', true), maxWords: 1 })
const KEY = 'test-key-0123456789abcdef'

describe('Guardas de pantalla', () => {
  it('una key de esta máquina o algo con forma de key: fatal', () => {
    const g = new ScreenGuard({ secrets: [KEY, 'short'], denylist: FAKE })
    expect(g.check(`header ${KEY} trailer`)).toEqual([{ kind: 'secret', where: 'screen' }])
    expect(g.fatal).toBe(true)
    for (const shape of ['AIza' + 'x'.repeat(35), 'sk-or-v1-' + 'a'.repeat(40), 'sk-' + 'b'.repeat(30), `${'0'.repeat(32)}.abcdefghijklmnop`])
      expect(new ScreenGuard({ denylist: FAKE }).check(shape)).toEqual([{ kind: 'secret', where: 'screen' }])
    expect(new ScreenGuard({ secrets: ['short'], denylist: FAKE }).check('a short text')).toEqual([])
  })

  it('un email: fatal; las coordenadas relativas no son emails', () => {
    const g = new ScreenGuard({ denylist: FAKE })
    expect(g.check('LINE 0,0 @100,60 and RECTANGLE 0,0 @40.5,20')).toEqual([])
    expect(g.check('Signed in as someone@example.com', 'screen')).toEqual([{ kind: 'email', where: 'screen' }])
    expect(g.fatal).toBe(true)
    expect(g.summary()).toEqual(['email@screen'])
    g.reset()
    expect(g.fatal).toBe(false)
  })

  it('la marca privada o la competencia: no es candidato, pero no es fatal', () => {
    const g = new ScreenGuard({ denylist: FAKE, brand: BRAND })
    expect(g.check('QWRT — Web CAD')).toEqual([{ kind: 'brand', where: 'screen', found: 'QWRT' }])
    expect(g.check('.qwrt files and qwrtt templates')).toEqual([])
    expect(g.check('Like in zorblax', 'reply')).toEqual([{ kind: 'competitor', where: 'reply', found: 'zorblax' }])
    g.check('Like in zorblax', 'reply')
    expect(g.fatal).toBe(false)
    expect(g.clean).toBe(false)
    expect(g.summary()).toEqual(['brand@screen: QWRT', 'competitor@reply: zorblax'])
  })

  it('texto limpio: candidato', () => {
    const g = new ScreenGuard({ denylist: FAKE })
    expect(g.check('Cota — draw a 100 × 60 plate', 'prompt')).toEqual([])
    expect(g.check('')).toEqual([])
    expect(g.clean).toBe(true)
  })

  it('las keys salen de COTA_EVAL_KEY_* y se buscan en cualquier texto', () => {
    expect(secretsFromEnv({ COTA_EVAL_KEY_GEMINI: KEY, COTA_EVAL_KEY_ZAI: '', OTHER: 'x' })).toEqual([KEY])
    expect(containsSecret(`{"a":"${KEY}"}`, [KEY])).toBe(true)
    expect(containsSecret('{"a":"b"}', [KEY])).toBe(false)
  })

  it('el script de la página usa la función expuesta y no tiene dependencias', () => {
    expect(GUARD_SCRIPT).toContain(`window.${GUARD_BINDING}(`)
    expect(GUARD_SCRIPT).toContain(`window.${GUARD_SCAN} =`)
    expect(GUARD_SCRIPT).not.toMatch(/\bimport\b|\brequire\(/)
    expect(() => new Function(GUARD_SCRIPT)).not.toThrow()
  })
})
