import { describe, expect, it } from 'vitest'
import { CASES } from './cases'
import { CATEGORY_QUOTA, MAX_BUDGET, type Category } from './cases/types'
import { CASSETTES } from './cassettes'
import { deniedTerms } from './denylist'
import { SYSTEM_PROMPT } from '../systemPrompt'
import { GUIDES } from '../docs'
import { AGENT_TOOLS } from '../tools'
import { delegateTool, DELEGATE_PROMPT, SUBAGENT_PROMPT } from '../subagents'
import { selectCases } from './live.eval'

/** Lo que un caso muestra en pantalla o en un reporte. */
const visibleText = (c: (typeof CASES)[number]): string => [c.title, c.prompt, c.seed?.script ?? '', c.note ?? ''].join('\n')

/** Formas de keys de los proveedores (y de cabeceras que las llevan): nunca en un cassette. */
const KEY_SHAPES = /AIza[\w-]{20,}|\bsk-[\w-]{16,}|Bearer\s+\S{8,}|x-goog-api-key|x-api-key|"api_?key"/i

describe('Set de evaluación del agente', () => {
  it('tiene al menos 30 casos con el reparto mínimo por categoría', () => {
    expect(CASES.length).toBeGreaterThanOrEqual(30)
    const by = new Map<Category, number>()
    for (const c of CASES) by.set(c.category, (by.get(c.category) ?? 0) + 1)
    for (const [cat, min] of Object.entries(CATEGORY_QUOTA)) expect([cat, (by.get(cat as Category) ?? 0) >= min]).toEqual([cat, true])
  })

  it('cada caso: id único en kebab-case, presupuesto ≤ 25 llamadas, verificaciones y apto o no para video', () => {
    expect(new Set(CASES.map((c) => c.id)).size).toBe(CASES.length)
    for (const c of CASES) {
      expect(c.id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/)
      expect(Number.isInteger(c.budget) && c.budget >= 1 && c.budget <= MAX_BUDGET).toBe(true)
      expect(c.checks.length).toBeGreaterThan(0)
      expect(typeof c.video).toBe('boolean')
      expect(c.prompt.trim()).not.toBe('')
    }
  })

  it('ningún prompt, título, semilla ni nota nombra un producto de la competencia', () => {
    for (const c of CASES) expect([c.id, deniedTerms(visibleText(c))]).toEqual([c.id, []])
  })

  it('cada caso tiene su cassette (y ninguno sobra), dentro del presupuesto', () => {
    expect([...CASSETTES.keys()].sort()).toEqual(CASES.map((c) => c.id).sort())
    for (const c of CASES) {
      const k = CASSETTES.get(c.id)!
      expect(k.case).toBe(c.id)
      expect(k.interactions.length).toBeLessThanOrEqual(c.budget)
      expect(['synthetic', 'live']).toContain(k.source)
    }
  })

  it('los cassettes no llevan keys ni nombres de la competencia (pueden reproducirse en un video)', () => {
    for (const [id, k] of CASSETTES) {
      const text = JSON.stringify(k)
      expect([id, KEY_SHAPES.test(text)]).toEqual([id, false])
      expect([id, deniedTerms(text)]).toEqual([id, []])
    }
  })

  it('el system prompt prohíbe nombrar otros productos y ni él, ni las guías, ni las herramientas los nombran', () => {
    expect(SYSTEM_PROMPT).toContain('Never name other CAD programs or their makers')
    expect(deniedTerms(SYSTEM_PROMPT)).toEqual([])
    for (const [id, md] of Object.entries(GUIDES)) expect([id, deniedTerms(md)]).toEqual([id, []])
    expect(deniedTerms(JSON.stringify(AGENT_TOOLS))).toEqual([])
    expect(deniedTerms([DELEGATE_PROMPT, SUBAGENT_PROMPT, JSON.stringify(delegateTool(['fast']))].join('\n'))).toEqual([])
  })

  it('la corrida en vivo deja los casos de sub-agentes para otro día: sólo corren si se piden por id', () => {
    const subs = CASES.filter((c) => c.category === 'subagents').map((c) => c.id)
    expect(subs.length).toBeGreaterThan(0)
    expect(selectCases([]).some((c) => subs.includes(c.id))).toBe(false)
    expect(selectCases([]).length).toBe(CASES.length - subs.length)
    expect(selectCases(subs).map((c) => c.id)).toEqual(subs)
    for (const c of CASES) expect([c.id, !!c.profiles?.length]).toEqual([c.id, c.category === 'subagents'])
  })
})
