import { describe, expect, it } from 'vitest'
import { AUTO_COMPACT_AT, contextPct, FALLBACK_CONTEXT, modelInfo, shouldCompact } from './models'
import { PROVIDERS } from './providers'

describe('tabla de modelos', () => {
  it('ventana, visión y herramientas de los modelos por defecto de cada proveedor', () => {
    expect(modelInfo(PROVIDERS.anthropic.model)).toEqual({ context: 200_000, vision: true, tools: true })
    expect(modelInfo(PROVIDERS.gemini.model).context).toBe(1_048_576)
    expect(modelInfo(PROVIDERS.openai.model).context).toBe(400_000)
    expect(modelInfo(PROVIDERS.deepseek.model)).toEqual({ context: 1_000_000, vision: false, tools: true })
    expect(modelInfo(PROVIDERS.kimi.model)).toEqual({ context: 1_000_000, vision: true, tools: true })
    expect(modelInfo(PROVIDERS.glm.model)).toEqual({ context: 128_000, vision: false, tools: true })
  })

  it('DeepSeek V4, Kimi y GLM: ventanas y visión por familia, también por OpenRouter', () => {
    expect(modelInfo('deepseek-v4-pro').context).toBe(1_000_000)
    expect(modelInfo('deepseek/deepseek-v4.1-flash-20260910').context).toBe(1_000_000)
    expect(modelInfo('deepseek-chat')).toEqual({ context: 128_000, vision: false, tools: true })
    expect(modelInfo('kimi-k2.5')).toEqual({ context: 262_144, vision: true, tools: true })
    expect(modelInfo('moonshotai/kimi-k3').context).toBe(1_000_000)
    expect(modelInfo('kimi-k2-turbo-preview').vision).toBe(false)
    expect(modelInfo('moonshot-v1-128k').vision).toBe(false)
    expect(modelInfo('glm-4.6v-flash')).toEqual({ context: 128_000, vision: true, tools: true })
    expect(modelInfo('glm-4.5v')).toEqual({ context: 64_000, vision: true, tools: true })
    expect(modelInfo('z-ai/glm-4.7-flash:free')).toEqual({ context: 128_000, vision: false, tools: true })
    expect(modelInfo('glm-4.7')).toEqual({ context: 200_000, vision: false, tools: true })
    expect(modelInfo('GLM-4.5-Air').vision).toBe(false)
  })

  it('con prefijo de OpenRouter, sufijo :free o mayúsculas, y el más específico primero', () => {
    expect(modelInfo('deepseek/deepseek-chat').vision).toBe(false)
    expect(modelInfo('google/gemini-2.5-flash:free').context).toBe(1_048_576)
    expect(modelInfo('GPT-4.1-mini').context).toBe(1_047_576)
    expect(modelInfo('gpt-4o').context).toBe(128_000)
    expect(modelInfo('gemma-3-27b-it').tools).toBe(false)
  })

  it('desconocido: 128k con visión y herramientas; el override reemplaza la ventana', () => {
    expect(modelInfo('my-local-model')).toEqual({ context: FALLBACK_CONTEXT, vision: true, tools: true })
    expect(modelInfo('my-local-model', 32_768.4).context).toBe(32_768)
    expect(modelInfo('claude-x', 0).context).toBe(200_000)
    expect(modelInfo('claude-x', -5).context).toBe(200_000)
  })

  it('porcentaje del medidor y auto-compact al 85 %', () => {
    expect(contextPct(64_000, 128_000)).toBe(50)
    expect(contextPct(300_000, 128_000)).toBe(100)
    expect(contextPct(10, 0)).toBe(0)
    expect(AUTO_COMPACT_AT).toBe(0.85)
    expect(shouldCompact(108_799, 128_000)).toBe(false)
    expect(shouldCompact(108_800, 128_000)).toBe(true)
    expect(shouldCompact(1, 0)).toBe(false)
  })
})
