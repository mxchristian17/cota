import { afterEach, describe, expect, it, vi } from 'vitest'
import { callModel, NETWORK_RETRY_MS, OPENAI_BASE, PROVIDERS, type ChatMessage } from './providers'
import { classifyError } from './errors'

afterEach(() => vi.unstubAllGlobals())

/** Respuesta de una API compatible con OpenAI; guarda a dónde y qué se mandó. */
function fakeOpenAi() {
  const seen: Array<{ url: string; body: { model: string; messages: Array<{ role: string; content: unknown }> }; headers: Record<string, string> }> = []
  vi.stubGlobal('fetch', async (url: string, init: { body: string; headers: Record<string, string> }) => {
    seen.push({ url, body: JSON.parse(init.body), headers: init.headers })
    const reply = { choices: [{ message: { content: 'ok', tool_calls: [{ id: 'c1', function: { name: 'run_commands', arguments: '{"script":"LINE 0,0 10,0"}' } }] } }], usage: { prompt_tokens: 10, completion_tokens: 2 } }
    return new Response(JSON.stringify(reply), { status: 200 })
  })
  return seen
}

const history: ChatMessage[] = [
  { role: 'user', text: 'Draw a line' },
  { role: 'assistant', text: '', toolCalls: [{ id: 't1', name: 'look', args: {} }] },
  { role: 'tool', results: [{ id: 't1', name: 'look', text: '1 line', image: 'data:image/png;base64,AAAA' }] },
]

describe('proveedores del agente', () => {
  it('la imagen viaja con su tipo: PNG la vista, JPEG el render', async () => {
    const sent: string[] = []
    vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
      sent.push(init.body)
      return new Response(JSON.stringify({ content: [{ type: 'text', text: 'ok' }], candidates: [{ content: { parts: [{ text: 'ok' }] } }], usage: {} }), { status: 200 })
    })
    const render: ChatMessage[] = [...history.slice(0, 2), { role: 'tool', results: [{ id: 't1', name: 'look', text: '', image: 'data:image/jpeg;base64,QUJD' }] }]
    for (const provider of ['anthropic', 'gemini'] as const) for (const msgs of [history, render]) await callModel({ provider, model: PROVIDERS[provider].model, apiKey: 'k' }, 'system', msgs, [])
    expect(sent.map((x) => /"(?:media_type|mimeType)":"([^"]+)","data":"([^"]+)"/.exec(x)?.slice(1))).toEqual([['image/png', 'AAAA'], ['image/jpeg', 'QUJD'], ['image/png', 'AAAA'], ['image/jpeg', 'QUJD']])
  })

  it('DeepSeek: su API, su key, y sin imágenes (sólo lee texto): la captura se cambia por una nota', async () => {
    const seen = fakeOpenAi()
    const r = await callModel({ provider: 'deepseek', model: PROVIDERS.deepseek.model, apiKey: 'k' }, 'system', history, [])
    expect(seen[0].url).toBe('https://api.deepseek.com/v1/chat/completions')
    expect(seen[0].headers.authorization).toBe('Bearer k')
    expect(seen[0].body.model).toBe('deepseek-flash')
    const sent = JSON.stringify(seen[0].body.messages)
    expect(sent).not.toContain('image_url')
    expect(seen[0].body.messages.find((m) => m.role === 'tool')?.content).toContain('reads text only')
    expect(r.toolCalls).toEqual([{ id: 'c1', name: 'run_commands', args: { script: 'LINE 0,0 10,0' } }])
  })

  it('DeepSeek por OpenRouter tampoco recibe imágenes; un modelo que ve, sí', async () => {
    const seen = fakeOpenAi()
    await callModel({ provider: 'openrouter', model: 'deepseek/deepseek-chat', apiKey: 'k' }, 'system', history, [])
    await callModel({ provider: 'openai', model: 'gpt-5', apiKey: 'k' }, 'system', history, [])
    expect(JSON.stringify(seen[0].body.messages)).not.toContain('image_url')
    expect(JSON.stringify(seen[1].body.messages)).toContain('image_url')
  })

  it('modo servidor: la clase y la espera que manda el backend llegan a la taxonomía', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ detail: "The AI provider's rate limit or quota was reached." }), { status: 429, headers: { 'retry-after': '12', 'x-agent-error': 'quota' } }))
    const err = await callModel({ provider: 'server', model: '', apiKey: '' }, 'system', history, []).catch((e: unknown) => e)
    const c = classifyError(err)
    expect(c.cls).toBe('quota')
    expect(c.retryAfterMs).toBe(12_000)
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch')
    })
    expect(classifyError(await callModel({ provider: 'server', model: '', apiKey: '' }, 'system', history, []).catch((e: unknown) => e)).cls).toBe('network')
  })

  it('Kimi y GLM: presets OpenAI-compatibles con su base, su modelo por defecto y su enlace a la key', async () => {
    const seen = fakeOpenAi()
    await callModel({ provider: 'kimi', model: PROVIDERS.kimi.model, apiKey: 'k' }, 'system', history, [])
    await callModel({ provider: 'glm', model: PROVIDERS.glm.model, apiKey: 'z' }, 'system', history, [])
    expect(seen.map((x) => x.url)).toEqual(['https://api.moonshot.ai/v1/chat/completions', 'https://api.z.ai/api/paas/v4/chat/completions'])
    expect(seen.map((x) => x.body.model)).toEqual(['kimi-k3', 'glm-4.7-flash'])
    expect(seen[1].headers.authorization).toBe('Bearer z')
    expect(PROVIDERS.kimi.keyUrl).toBe('https://platform.kimi.ai/console/api-keys')
    expect(PROVIDERS.glm.keyUrl).toBe('https://z.ai/manage-apikey/apikey-list')
    expect(OPENAI_BASE.glm).toBe('https://api.z.ai/api/paas/v4')
  })

  it('visión según el modelo: Kimi K3 y GLM-4.6V-Flash reciben la captura; GLM-4.7-Flash (sólo texto), una nota', async () => {
    const seen = fakeOpenAi()
    await callModel({ provider: 'kimi', model: 'kimi-k3', apiKey: 'k' }, 'system', history, [])
    await callModel({ provider: 'glm', model: 'glm-4.6v-flash', apiKey: 'k' }, 'system', history, [])
    await callModel({ provider: 'glm', model: 'glm-4.7-flash', apiKey: 'k' }, 'system', history, [])
    expect(seen.map((x) => JSON.stringify(x.body.messages).includes('image_url'))).toEqual([true, true, false])
    expect(seen[2].body.messages.find((m) => m.role === 'tool')?.content).toContain('reads text only')
  })

  it('GLM: una falla de red (preflight CORS de Z.ai) se reintenta con esperas cortas y después sigue', async () => {
    vi.useFakeTimers()
    try {
      let calls = 0
      vi.stubGlobal('fetch', async () => {
        if (++calls < 3) throw new TypeError('Failed to fetch')
        return new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), { status: 200 })
      })
      const pending = callModel({ provider: 'glm', model: 'glm-4.7-flash', apiKey: 'k' }, 'system', history, [])
      await vi.runAllTimersAsync()
      expect((await pending).text).toBe('ok')
      expect(calls).toBe(3)
    } finally {
      vi.useRealTimers()
    }
  })

  it('GLM: sin respuesta tras todos los reintentos queda como red; los demás proveedores no reintentan la red', async () => {
    vi.useFakeTimers()
    try {
      let calls = 0
      vi.stubGlobal('fetch', async () => {
        calls++
        throw new TypeError('Failed to fetch')
      })
      const pending = callModel({ provider: 'glm', model: 'glm-4.7-flash', apiKey: 'k' }, 'system', history, []).catch((e: unknown) => e)
      await vi.runAllTimersAsync()
      expect(classifyError(await pending).cls).toBe('network')
      expect(calls).toBe(1 + NETWORK_RETRY_MS.length)
      calls = 0
      const other = await callModel({ provider: 'deepseek', model: 'deepseek-flash', apiKey: 'k' }, 'system', history, []).catch((e: unknown) => e)
      expect(classifyError(other).cls).toBe('network')
      expect(calls).toBe(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('GLM: cancelar durante la espera corta el reintento', async () => {
    let calls = 0
    vi.stubGlobal('fetch', async () => {
      calls++
      throw new TypeError('Failed to fetch')
    })
    const ctrl = new AbortController()
    const pending = callModel({ provider: 'glm', model: 'glm-4.7-flash', apiKey: 'k' }, 'system', history, [], ctrl.signal).catch((e: unknown) => e)
    ctrl.abort()
    expect((await pending as Error).name).toBe('AbortError')
    expect(calls).toBe(1)
  })

  it('un 401 del proveedor no se reintenta y queda como auth', async () => {
    let calls = 0
    vi.stubGlobal('fetch', async () => {
      calls++
      return new Response(JSON.stringify({ error: { message: 'invalid x-api-key' } }), { status: 401 })
    })
    const err = await callModel({ provider: 'anthropic', model: 'claude-x', apiKey: 'bad' }, 'system', history, []).catch((e: unknown) => e)
    expect(calls).toBe(1)
    expect(classifyError(err).cls).toBe('auth')
  })
})
