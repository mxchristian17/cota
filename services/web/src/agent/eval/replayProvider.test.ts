import { describe, expect, it } from 'vitest'
import { CassetteReplay, parseCassette, REPLAY_KEY, sentStatuses, type Cassette, type CassetteInteraction, type ReplayProviderId } from './replayProvider'
import { runEvalCase } from './harness'
import type { EvalCase } from './cases/types'

const base = (provider: ReplayProviderId, interactions: CassetteInteraction[], extra: Partial<Cassette> = {}): Cassette => ({
  version: 1,
  case: 'test',
  provider,
  model: 'm',
  source: 'synthetic',
  recordedAt: '2026-12-01',
  interactions,
  ...extra,
})

const twoScripts: EvalCase = {
  id: 'test',
  category: 'recovery',
  title: 'Two scripts',
  prompt: 'Draw a circle',
  checks: [{ kind: 'count', where: { type: 'CIRCLE' }, eq: 1 }, { kind: 'toolErrors', min: 1 }],
  budget: 5,
  video: false,
}

describe('Cassettes: formato', () => {
  it('parseCassette acepta uno válido y explica qué tiene mal uno roto', () => {
    const ok = base('gemini', [{ body: {} }])
    expect(parseCassette(ok)).toBe(ok)
    expect(() => parseCassette(null)).toThrow('Invalid cassette: not an object')
    expect(() => parseCassette({ ...ok, version: 2 })).toThrow('version 2 (expected 1)')
    expect(() => parseCassette({ ...ok, case: '' })).toThrow('missing case id')
    expect(() => parseCassette({ ...ok, provider: 'server' })).toThrow('unknown provider server')
    expect(() => parseCassette({ ...ok, interactions: [{ status: 200 }] })).toThrow('interactions must be objects with a body')
  })
})

describe('sentStatuses: resultados de herramientas que lleva cada API', () => {
  it('Gemini: los functionResponse del último mensaje; el primero no lleva', () => {
    expect(sentStatuses('gemini', JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'hi' }] }] }))).toEqual([])
    const body = { contents: [{ role: 'user', parts: [{ functionResponse: { response: { content: 'OK' } } }, { inlineData: {} }, { functionResponse: { response: { content: 'ERROR: bad' } } }] }] }
    expect(sentStatuses('gemini', JSON.stringify(body))).toEqual(['ok', 'error'])
    expect(sentStatuses('gemini', '')).toEqual([])
  })

  it('Anthropic: los tool_result del último mensaje, por is_error', () => {
    expect(sentStatuses('anthropic', JSON.stringify({ messages: [{ role: 'user', content: 'hi' }] }))).toEqual([])
    const body = { messages: [{ role: 'user', content: [{ type: 'tool_result', is_error: false }, { type: 'tool_result', is_error: true }] }] }
    expect(sentStatuses('anthropic', JSON.stringify(body))).toEqual(['ok', 'error'])
  })

  it('OpenAI-compatible: los mensajes tool después del último del asistente (aunque siga una imagen)', () => {
    const body = {
      messages: [
        { role: 'system', content: 's' },
        { role: 'user', content: 'u' },
        { role: 'assistant', content: null },
        { role: 'tool', content: 'ERROR: old' },
        { role: 'assistant', content: null },
        { role: 'tool', content: 'OK' },
        { role: 'tool', content: 'ERROR: rejected' },
        { role: 'user', content: [{ type: 'image_url' }] },
      ],
    }
    expect(sentStatuses('openrouter', JSON.stringify(body))).toEqual(['ok', 'error'])
    expect(sentStatuses('openai', JSON.stringify({ messages: [{ role: 'system' }, { role: 'user' }] }))).toEqual([])
  })
})

describe('CassetteReplay', () => {
  it('configura el proveedor con la key de mentira (y la base URL de un compatible)', () => {
    expect(new CassetteReplay(base('gemini', [])).cfg).toEqual({ provider: 'gemini', model: 'm', apiKey: REPLAY_KEY })
    expect(new CassetteReplay(base('compatible', [], { baseUrl: 'https://llm.example.test/v1' })).cfg.baseUrl).toBe('https://llm.example.test/v1')
  })

  it('responde en orden con el estado grabado; otra API o más llamadas que las grabadas → divergencia', async () => {
    const r = new CassetteReplay(base('gemini', [{ body: { a: 1 } }, { status: 429, body: { b: 2 } }]))
    const url = 'https://generativelanguage.googleapis.com/v1beta/models/m:generateContent'
    expect(r.divergence()).toBe('the turn ended after 0 of the 2 recorded call(s)')
    const first = await r.fetch(new URL(url), { body: '{}' })
    expect([first.status, await first.json()]).toEqual([200, { a: 1 }])
    const second = await r.fetch(new Request(url, { method: 'POST' }))
    expect(second.status).toBe(429)
    expect(r.divergence()).toBeNull()
    expect(r.respond(url, '{}').status).toBe(409)
    expect(r.divergence()).toBe('the model was called more than the 2 time(s) recorded')
    expect(r.used).toBe(3)

    const other = new CassetteReplay(base('anthropic', [{ body: {} }]))
    expect(JSON.parse(other.respond(url, '{}').body).error.message).toBe('Replay diverged: call 1 went to generativelanguage.googleapis.com, not to the anthropic API')
    const compat = new CassetteReplay(base('compatible', [{ body: {} }]))
    expect(compat.respond('https://llm.example.test/v1/embeddings', '{}').status).toBe(409)
  })

  it('con el adaptador real de Anthropic: resultados ok y error coinciden con lo grabado', async () => {
    const toolUse = (id: string, script: string) => ({ type: 'tool_use', id, name: 'run_commands', input: { script } })
    const usage = { input_tokens: 50, output_tokens: 5 }
    const c = base('anthropic', [
      { sent: [], body: { content: [toolUse('t1', 'CIRCLE 0,0 nope')], usage } },
      { sent: ['error'], body: { content: [{ type: 'text', text: 'Fixing.' }, toolUse('t2', 'CIRCLE 0,0 10')], usage } },
      { sent: ['ok'], body: { content: [{ type: 'text', text: 'Done.' }], usage } },
    ])
    const r = await runEvalCase(twoScripts, new CassetteReplay(c))
    expect({ status: r.status, detail: r.detail, tokens: r.tokens }).toEqual({ status: 'passed', detail: undefined, tokens: { input: 150, output: 15 } })
  })

  it('con el adaptador OpenAI-compatible (base URL propia)', async () => {
    const call = (id: string, script: string) => ({ id, type: 'function', function: { name: 'run_commands', arguments: JSON.stringify({ script }) } })
    const usage = { prompt_tokens: 40, completion_tokens: 4 }
    const c = base(
      'compatible',
      [
        { sent: [], body: { choices: [{ message: { content: null, tool_calls: [call('a', 'CIRCLE 0,0 nope')] } }], usage } },
        { sent: ['error'], body: { choices: [{ message: { content: null, tool_calls: [call('b', 'CIRCLE 0,0 10')] } }], usage } },
        { sent: ['ok'], body: { choices: [{ message: { content: 'Done.' } }], usage } },
      ],
      { baseUrl: 'https://llm.example.test/v1' },
    )
    const r = await runEvalCase(twoScripts, new CassetteReplay(c))
    expect({ status: r.status, detail: r.detail }).toEqual({ status: 'passed', detail: undefined })
  })
})
