import { describe, expect, it } from 'vitest'
import { CASES } from '../../src/agent/eval/cases'
import { judgeCassette, seedDocument } from '../../src/agent/eval/live.eval'
import { CassetteCapture, serverSent, serverStepToOpenAi, serverThread, usageOf } from './capture'
import { containsSecret } from './screenGuards'

const KEY = 'live-key-0123456789abcdef'
const meta = { case: 'test', provider: 'gemini' as const, model: 'gemini-x', recordedAt: '2026-12-01' }

const geminiReply = (text: string, calls: Array<[string, Record<string, unknown>]> = []) =>
  JSON.stringify({
    candidates: [{ content: { role: 'model', parts: [...(text ? [{ text }] : []), ...calls.map(([name, args], i) => ({ functionCall: { id: `c${i}`, name, args } }))] } }],
    usageMetadata: { promptTokenCount: 1200, candidatesTokenCount: 30 },
  })

describe('Grabación de cassettes en vivo', () => {
  it('modo navegador: la respuesta tal cual, el estado de lo enviado y los tokens', () => {
    const cap = new CassetteCapture(meta, [KEY])
    expect(cap.addProvider('{"contents":[{"role":"user","parts":[{"text":"hi"}]}]}', 200, geminiReply('', [['run_commands', { script: 'CIRCLE 0,0 5' }]]))).toEqual({ input: 1200, output: 30 })
    const sent = JSON.stringify({ contents: [{ role: 'user', parts: [{ functionResponse: { response: { content: 'ERROR: nope' } } }] }] })
    cap.addProvider(sent, 429, '{"error":{"message":"quota"}}')
    cap.addProvider(sent, 503, '<html>busy</html>')
    expect(cap.calls).toBe(3)
    expect(cap.contextTokens).toBe(1200)
    const k = cap.toCassette()
    expect(k).toMatchObject({ version: 1, case: 'test', provider: 'gemini', model: 'gemini-x', source: 'live', recordedAt: '2026-12-01' })
    expect(k.interactions.map((i) => [i.sent, i.status])).toEqual([
      [[], undefined],
      [['error'], 429],
      [['error'], 503],
    ])
    expect(k.interactions[2].body).toEqual({ error: { message: 'Non-JSON response: <html>busy</html>' } })
  })

  it('una key que aparezca en una respuesta se reemplaza: ningún cassette la lleva', () => {
    const cap = new CassetteCapture(meta, [KEY, 'short'])
    cap.addProvider('{}', 200, geminiReply(`your key is ${KEY}`))
    expect(cap.redacted).toBe(true)
    const text = JSON.stringify(cap.toCassette())
    expect(text).toContain('[redacted]')
    expect(containsSecret(text, [KEY])).toBe(false)
  })

  it('con sub-agentes, cada llamada guarda su hilo', () => {
    const cap = new CassetteCapture(meta)
    const task = 'Task from the main agent:\nDraw the plate.'
    cap.addProvider(JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'two parts' }] }] }), 200, geminiReply('', [['delegate', { task: 'Draw the plate.' }]]))
    cap.addProvider(JSON.stringify({ contents: [{ role: 'user', parts: [{ text: task }] }] }), 200, geminiReply('Plate done.'))
    expect(cap.toCassette().interactions.map((i) => i.thread)).toEqual([undefined, 'Draw the plate.'])
    expect(serverThread(JSON.stringify({ messages: [{ role: 'user', text: task }] }))).toBe('Draw the plate.')
    expect(serverThread(JSON.stringify({ messages: [{ role: 'user', text: 'two parts' }] }))).toBeUndefined()
    expect(serverThread('not json')).toBeUndefined()
  })

  it('modo servidor: /api/agent/step se guarda como chat.completions', () => {
    const cap = new CassetteCapture({ ...meta, provider: 'compatible', baseUrl: 'https://api.example.test/v4' })
    const req = JSON.stringify({ messages: [{ role: 'user', text: 'x' }, { role: 'assistant', text: '', toolCalls: [] }, { role: 'tool', results: [{ isError: false }, { isError: true }] }] })
    expect(cap.addServerStep(req, 200, JSON.stringify({ text: 'Done', tool_calls: [{ id: 't1', name: 'get_drawing', args: {} }], usage: { input: 900, output: 12 }, raw: [] }))).toEqual({ input: 900, output: 12 })
    cap.addServerStep('{}', 429, '{"detail":"Rate limited"}')
    const k = cap.toCassette()
    expect(k.baseUrl).toBe('https://api.example.test/v4')
    expect(k.interactions[0]).toEqual({
      sent: ['ok', 'error'],
      body: {
        choices: [{ message: { role: 'assistant', content: 'Done', tool_calls: [{ id: 't1', type: 'function', function: { name: 'get_drawing', arguments: '{}' } }] } }],
        usage: { prompt_tokens: 900, completion_tokens: 12 },
      },
    })
    expect(k.interactions[1]).toEqual({ sent: [], status: 429, body: { error: { message: 'Rate limited' } } })
  })

  it('conversiones con datos incompletos', () => {
    expect(serverStepToOpenAi(200, null)).toEqual({ choices: [{ message: { role: 'assistant', content: null } }], usage: { prompt_tokens: 0, completion_tokens: 0 } })
    expect(serverStepToOpenAi(500, { error: 'boom' })).toEqual({ error: { message: '"boom"' } })
    expect(serverSent('not json')).toEqual([])
    expect(serverSent('{"messages":[{"role":"user"}]}')).toEqual([])
    expect(usageOf('anthropic', { usage: { input_tokens: 5, cache_read_input_tokens: 2, output_tokens: 1 } })).toEqual({ input: 7, output: 1 })
    expect(usageOf('openrouter', { usage: { prompt_tokens: 3, completion_tokens: 'x' } })).toEqual({ input: 3, output: 0 })
    expect(usageOf('gemini', 'x')).toEqual({ input: 0, output: 0 })
  })

  it('lo grabado en el navegador se juzga con el harness, igual que en CI', async () => {
    const c = { ...CASES[0], id: 'test', checks: [{ kind: 'count' as const, where: { type: 'CIRCLE', radius: 5 }, eq: 1 }], seed: undefined }
    const cap = new CassetteCapture(meta)
    cap.addProvider('{}', 200, geminiReply('', [['run_commands', { script: 'CIRCLE 0,0 5' }]]))
    cap.addProvider(JSON.stringify({ contents: [{ parts: [{ functionResponse: { response: { content: 'ok' } } }] }] }), 200, geminiReply('Done.'))
    const r = await judgeCassette(c, cap.toCassette())
    expect(r).toMatchObject({ status: 'passed', calls: 2, reply: 'Done.' })
    const seeded = CASES.find((x) => x.seed?.script)!
    expect((await seedDocument(seeded)).entities.length).toBeGreaterThan(0)
    expect((await seedDocument(c)).entities).toEqual([])
  })
})
