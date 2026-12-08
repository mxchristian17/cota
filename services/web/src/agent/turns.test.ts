import { describe, expect, it } from 'vitest'
import { makeEngine } from '../test/engineHarness'
import { parseScript } from '../core/commands/script'
import type { ChatMessage } from './providers'
import { EXPORT_FORMAT, exportConversation, slug, spaceTypes, summarizeTurn, summaryLines, usageLine, usageTitle, type ConversationExport } from './turns'

describe('summarizeTurn', () => {
  it('counts what the turn created, changed and deleted by type, and keeps only what is still there', async () => {
    const h = makeEngine()
    await h.engine.runScript(parseScript('CIRCLE 0,0 5 LINE 0,0 10,0 ""'), { finish: 'cancel' })
    const before = spaceTypes(h.doc)
    const [circle] = h.doc.entities
    await h.engine.runScript(parseScript('RECTANGLE 20,0 30,10 ERASE C 8,-1 9,1 "" MOVE W -6,-6 6,6 "" 0,0 5,0'), { finish: 'cancel' })
    const rect = h.doc.entities.find((e) => e.type === 'RECTANGLE')!
    const warning = { id: rect.id, type: 'RECTANGLE', rule: 'hidden_layer' as const, message: 'is on a layer that is off' }
    const t = summarizeTurn(h.doc, before, [rect.id, circle.id, rect.id, 'e99'], [warning], { calls: 3, input: 1200, output: 34 }, 1530)
    expect(t.created).toEqual({ RECTANGLE: 1 })
    expect(t.changed).toEqual({ CIRCLE: 1 })
    expect(t.deleted).toBe(1)
    expect(t.touched).toEqual([rect.id, circle.id])
    expect(t.warnings).toHaveLength(1)
    expect(t.warnings[0]).toContain(rect.id)
    expect(summaryLines(t)).toEqual(['Created: 1 RECTANGLE', 'Changed: 1 CIRCLE', 'Deleted: 1'])
    expect(usageLine(t)).toBe('3 calls · 1.5 s · 1,234 tokens')
    expect(usageTitle(t)).toBe('3 model calls: 1,200 input + 34 output tokens, 1.53 s')
  })

  it('says when the turn did not touch the drawing', () => {
    const h = makeEngine()
    const t = summarizeTurn(h.doc, spaceTypes(h.doc), [], [], { calls: 1, input: 0, output: 0 }, 12345)
    expect(summaryLines(t)).toEqual(['No changes to the drawing.'])
    expect(usageLine(t)).toBe('1 call · 12 s · 0 tokens')
  })

  it('counts the sub-agents of the turn; their calls and tokens are already in the totals', () => {
    const h = makeEngine()
    const t = summarizeTurn(h.doc, spaceTypes(h.doc), [], [], { calls: 7, input: 5000, output: 200, subagents: 2 }, 3000)
    expect(t.subagents).toBe(2)
    expect(usageLine(t)).toBe('7 calls · 3.0 s · 5,200 tokens · 2 sub-agents')
    expect(usageLine({ ...t, subagents: 1 })).toBe('7 calls · 3.0 s · 5,200 tokens · 1 sub-agent')
  })
})

describe('exportConversation', () => {
  const KEY = 'sk-test-0123456789abcdef'
  const messages: ChatMessage[] = [
    { role: 'user', text: 'A 100x60 plate with four holes' },
    { role: 'assistant', text: `Using ${KEY} by mistake`, toolCalls: [{ id: 't1', name: 'capture_view', args: {} }] },
    { role: 'tool', results: [{ id: 't1', name: 'capture_view', text: 'View captured.', image: 'data:image/png;base64,AAAA' }] },
    { role: 'assistant', text: 'Done.', toolCalls: [] },
  ]

  it('is JSON without keys or images, with a draft evaluation case', () => {
    const json = exportConversation({ title: 'Placa con agujeros', messages }, { provider: 'gemini', model: 'gemini-2.5-flash' }, [KEY, 'short'], new Date('2026-12-02T10:00:00Z'))
    expect(json).not.toContain(KEY)
    expect(json).not.toContain('data:image')
    const out = JSON.parse(json) as ConversationExport
    expect(out.format).toBe(EXPORT_FORMAT)
    expect(out.exportedAt).toBe('2026-12-02T10:00:00.000Z')
    expect(out.model).toBe('gemini-2.5-flash')
    expect(out.messages).toHaveLength(4)
    expect(out.messages[1]).toMatchObject({ text: 'Using [redacted] by mistake' })
    expect(out.evalCase).toMatchObject({ id: 'placa-con-agujeros', prompt: 'A 100x60 plate with four holes', checks: [], budget: 2, video: false })
    expect(messages[2]).toHaveProperty('results.0.image') // la conversación guardada no cambia
  })

  it('makes kebab-case ids from any title', () => {
    expect(slug('  ¿Tapa Ø8 — v2?  ')).toBe('tapa-8-v2')
    expect(slug('***')).toBe('conversation')
  })
})
