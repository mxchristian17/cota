import { describe, expect, it } from 'vitest'
import { AgentError, classifyError, ERROR_CLASSES, loopError, waitText } from './errors'
import { ProviderError } from './providers'

describe('taxonomía de errores del agente', () => {
  it('cada clase tiene mensaje y acción', () => {
    const made = new Map<string, AgentError>([
      ['auth', classifyError(new ProviderError('401: bad key', 401))],
      ['limit', classifyError(new ProviderError('Too many agent steps: the limit is 30 per minute. Try again in 40 s.', 429, 40_000, 'limit'))],
      ['quota', classifyError(new ProviderError('429: slow down', 429, 24_000))],
      ['context_overflow', classifyError(new ProviderError('400: maximum context length is 8192 tokens', 400))],
      ['network', classifyError(new ProviderError('Could not reach the provider'))],
      ['provider', classifyError(new ProviderError('500: internal', 500))],
      ['bad_args', loopError('bad_args', 'run_commands: script is required')],
      ['empty', loopError('empty')],
      ['max_steps', loopError('max_steps', '30')],
      ['loop', loopError('loop', 'run_commands')],
      ['aborted', loopError('aborted')],
    ])
    expect([...made.keys()].sort()).toEqual([...ERROR_CLASSES].sort())
    for (const [cls, e] of made) {
      expect(e.cls).toBe(cls)
      expect(e.message.length).toBeGreaterThan(10)
      expect(e.action.length).toBeGreaterThan(10)
    }
  })

  it('limit: el 429 del límite propio del servidor (no del proveedor), con su espera y Continue', () => {
    const e = classifyError(new ProviderError('The daily agent budget of 1000 tokens is used up. It resets at 00:00 UTC.', 429, 3_600_000, 'limit'))
    expect(e.cls).toBe('limit')
    expect(e.message).toMatch(/^The daily agent budget/)
    expect(e.action).toBe(`Wait ${waitText(3_600_000)} and press Continue.`)
    expect(e.remedy).toBe('continue')
    expect(classifyError(new ProviderError('', 429, 0, 'limit')).message).toMatch(/usage limit of this server/)
  })

  it('auth: 401 y 403, o la clase que manda el servidor (su 400)', () => {
    expect(classifyError(new ProviderError('403: forbidden', 403)).cls).toBe('auth')
    const e = classifyError(new ProviderError('No AI provider configured on the server.', 400, 0, 'auth'))
    expect(e.cls).toBe('auth')
    expect(e.remedy).toBe('settings')
  })

  it('quota: 429 y 402, con la espera pedida en el mensaje y la acción', () => {
    const e = classifyError(new ProviderError('429: RESOURCE_EXHAUSTED', 429, 24_000))
    expect(e.retryAfterMs).toBe(24_000)
    expect(e.action).toContain('24 s')
    expect(e.remedy).toBe('continue')
    expect(classifyError(new ProviderError('402: credits', 402)).action).toContain('Wait a moment')
  })

  it('context_overflow: 413 o el texto del proveedor; ofrece compactar', () => {
    expect(classifyError(new ProviderError('413', 413)).cls).toBe('context_overflow')
    expect(classifyError(new ProviderError('400: prompt is too long: 210000 tokens > 200000 maximum', 400)).remedy).toBe('compact')
    expect(classifyError(new ProviderError('x', 413, 0, 'context_overflow')).cls).toBe('context_overflow')
  })

  it('network: sin respuesta (estado 0) o la clase del servidor', () => {
    expect(classifyError(new ProviderError('x', 504, 0, 'network')).cls).toBe('network')
    expect(classifyError(new ProviderError('Set the base URL', 0, 0, 'provider')).cls).toBe('provider')
  })

  it('provider: acota el detalle y saca el estado del frente', () => {
    const e = classifyError(new ProviderError(`500: ${'x'.repeat(500)}`, 500))
    expect(e.message.startsWith('The provider returned an error: xxx')).toBe(true)
    expect(e.message.length).toBeLessThan(260)
    expect(classifyError(new Error('boom')).cls).toBe('provider')
    expect(classifyError(undefined).message).toBe('The provider returned an error.')
  })

  it('aborted: un AbortError; lo ya clasificado pasa tal cual', () => {
    expect(classifyError(new DOMException('Aborted', 'AbortError')).cls).toBe('aborted')
    const done = loopError('loop')
    expect(classifyError(done)).toBe(done)
    expect(done.remedy).toBeNull()
  })

  it('waitText: segundos, minutos u horas', () => {
    expect(waitText(4_200)).toBe('5 s')
    expect(waitText(10 * 60_000)).toBe('10 min')
    expect(waitText(3 * 3_600_000)).toBe('3 h')
  })
})
