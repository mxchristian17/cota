import { describe, expect, it, vi } from 'vitest'

vi.mock('../core/io/idb', () => ({ idbGet: vi.fn(async () => null), idbSet: vi.fn(async () => undefined), idbDelete: vi.fn(async () => undefined) }))
vi.mock('../store/store', () => ({ useStore: { getState: () => ({ email: null }), subscribe: () => () => undefined } }))
vi.mock('../ui/appWindow', () => ({ isPhone: () => false }))

const { serverProvider } = await import('./agentStore')

describe('provider of the panel to the server configuration', () => {
  it('presets with their own base send it, so AI_ALLOWED_BASE_URLS only needs these bases', () => {
    expect(serverProvider('deepseek', '')).toEqual({ provider: 'openai', api_base: 'https://api.deepseek.com/v1' })
    expect(serverProvider('kimi', '')).toEqual({ provider: 'openai', api_base: 'https://api.moonshot.ai/v1' })
    expect(serverProvider('glm', '')).toEqual({ provider: 'openai', api_base: 'https://api.z.ai/api/paas/v4' })
    expect(serverProvider('openrouter', '')).toEqual({ provider: 'openai', api_base: 'https://openrouter.ai/api/v1' })
  })

  it('a stale base URL left by another provider does not leak into a preset', () => {
    expect(serverProvider('glm', 'https://old.example/v1')).toEqual({ provider: 'openai', api_base: 'https://api.z.ai/api/paas/v4' })
    expect(serverProvider('compatible', ' https://api.example.com/v1 ')).toEqual({ provider: 'openai', api_base: 'https://api.example.com/v1' })
    expect(serverProvider('compatible', '')).toEqual({ provider: 'openai', api_base: null })
  })

  it('OpenAI, Anthropic and Gemini use the default base of their SDK', () => {
    expect(serverProvider('openai', 'https://ignored.example/v1')).toEqual({ provider: 'openai', api_base: null })
    expect(serverProvider('anthropic', '')).toEqual({ provider: 'anthropic', api_base: null })
    expect(serverProvider('gemini', '')).toEqual({ provider: 'google', api_base: null })
  })
})
