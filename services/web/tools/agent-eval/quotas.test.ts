import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { dayIn, defaultLimits, estimateCalls, fileUsageStore, isDailyQuota, memoryUsageStore, nextMidnight, QuotaTracker, quotaKey, retryAfterMs, type Clock, type Limits } from './quotas'

/** Reloj de mentira: `sleep` avanza el tiempo y registra cuánto se esperó. */
function fakeClock(start = Date.parse('2026-12-01T15:00:00Z')): Clock & { slept: number[]; t: number } {
  const c = {
    t: start,
    slept: [] as number[],
    now: () => c.t,
    sleep: async (ms: number) => {
      c.slept.push(ms)
      c.t += ms
    },
  }
  return c
}

const LIMITS: Limits = { rpm: 10, rpd: 3, tpm: 1000, tpd: 0, resetTz: 'America/Los_Angeles' }

describe('Cuotas: límites por defecto y contadores', () => {
  it('valores del Anexo A por proveedor y modelo', () => {
    expect(defaultLimits('gemini', 'gemini-3.5-flash-lite')).toMatchObject({ rpm: 15, rpd: 500, resetTz: 'America/Los_Angeles' })
    expect(defaultLimits('gemini', 'gemini-3.5-flash')).toMatchObject({ rpm: 10, rpd: 20 })
    expect(defaultLimits('gemini', 'gemini-3-pro')).toMatchObject({ rpm: 5, rpd: 20 })
    expect(defaultLimits('openrouter', 'x/y:free')).toMatchObject({ rpm: 20, rpd: 50, resetTz: 'UTC' })
    expect(defaultLimits('zai', 'glm-4.7-flash')).toMatchObject({ rpm: 10, rpd: 0 })
  })

  it('OpenRouter comparte un contador para todos los modelos gratuitos', () => {
    expect(quotaKey('openrouter', 'a/b:free')).toBe('openrouter/free')
    expect(quotaKey('openrouter', 'a/b')).toBe('openrouter/a/b')
    expect(quotaKey('gemini', 'm')).toBe('gemini/m')
  })

  it('el día y la medianoche se cuentan en la zona horaria del proveedor (Gemini: Pacífico)', () => {
    const at = Date.parse('2026-12-02T05:30:00Z') // 21:30 del 1 en Los Ángeles
    expect(dayIn('America/Los_Angeles', at)).toBe('2026-12-01')
    expect(dayIn('UTC', at)).toBe('2026-12-02')
    expect(new Date(nextMidnight('America/Los_Angeles', at)).toISOString()).toBe('2026-12-02T08:00:00.000Z')
    expect(new Date(nextMidnight('UTC', at)).toISOString()).toBe('2026-12-03T00:00:00.000Z')
  })

  it('estimación de llamadas: lo medido o la mitad del tope (mínimo 2)', () => {
    expect(estimateCalls(25)).toBe(13)
    expect(estimateCalls(3)).toBe(2)
    expect(estimateCalls(25, 7)).toBe(7)
  })
})

describe('QuotaTracker', () => {
  it('espacia los pedidos según RPM', async () => {
    const clock = fakeClock()
    const q = new QuotaTracker('k', LIMITS, memoryUsageStore(), clock)
    expect(await q.acquire()).toEqual({ ok: true, waitedMs: 0 })
    expect(await q.acquire()).toEqual({ ok: true, waitedMs: 6000 })
    clock.t += 10_000
    expect(await q.acquire()).toEqual({ ok: true, waitedMs: 0 })
    expect(q.today().requests).toBe(3)
  })

  it('sub-agentes en paralelo: los pedidos que llegan juntos se reparten la cuota, de a uno', async () => {
    const clock = fakeClock()
    const q = new QuotaTracker('k', { ...LIMITS, rpd: 0 }, memoryUsageStore(), clock)
    const got = await Promise.all([q.acquire(), q.acquire(), q.acquire()])
    expect(got).toEqual([
      { ok: true, waitedMs: 0 },
      { ok: true, waitedMs: 6000 },
      { ok: true, waitedMs: 6000 },
    ])
    expect(clock.slept).toEqual([6000, 6000])
    expect(q.today().requests).toBe(3)
  })

  it('respeta TPM en una ventana de 60 s con los tokens reales', async () => {
    const clock = fakeClock()
    const q = new QuotaTracker('k', { ...LIMITS, rpm: 0, rpd: 0 }, memoryUsageStore(), clock)
    await q.acquire(100)
    await q.record(900)
    expect(q.waitFor(200)).toBe(60_000)
    clock.t += 30_000
    expect(q.waitFor(50)).toBe(0)
    expect((await q.acquire(200)).ok).toBe(true)
    expect(clock.slept).toEqual([30_000])
    expect(q.today().tokens).toBe(900)
  })

  it('cuota diaria agotada: corte con la hora de reinicio; al otro día vuelve a contar', async () => {
    const clock = fakeClock()
    const store = memoryUsageStore()
    const q = new QuotaTracker('k', { ...LIMITS, rpm: 0 }, store, clock)
    for (let i = 0; i < 3; i++) expect((await q.acquire()).ok).toBe(true)
    expect(q.remainingToday()).toBe(0)
    const cut = await q.acquire()
    expect(cut).toEqual({ ok: false, reason: 'daily', resumeAt: q.nextReset() })
    clock.t = q.nextReset() + 1000
    expect(q.remainingToday()).toBe(3)
    expect((await q.acquire()).ok).toBe(true)
  })

  it('el contador persiste entre corridas (mismo almacén) y TPD también corta', async () => {
    const clock = fakeClock()
    const store = memoryUsageStore()
    await new QuotaTracker('k', LIMITS, store, clock).acquire()
    expect(new QuotaTracker('k', LIMITS, store, clock).remainingToday()).toBe(2)
    const q = new QuotaTracker('t', { ...LIMITS, rpd: 0, tpd: 100 }, store, clock)
    await q.acquire()
    await q.record(90)
    expect(await q.acquire(20)).toMatchObject({ ok: false, reason: 'daily' })
    expect(q.remainingToday()).toBeNull()
  })

  it('una espera de más de 10 minutos corta en vez de esperar', async () => {
    const clock = fakeClock()
    const q = new QuotaTracker('k', { ...LIMITS, rpm: 0.05 }, memoryUsageStore(), clock)
    await q.acquire()
    expect(await q.acquire()).toEqual({ ok: false, reason: 'wait', resumeAt: clock.t + 1_200_000 })
    expect(clock.slept).toEqual([])
  })

  it('429 diario: queda agotado hasta el reinicio; un 429 corto no corta (la app reintenta); uno largo sí', async () => {
    const clock = fakeClock()
    const q = new QuotaTracker('k', LIMITS, memoryUsageStore(), clock)
    expect(await q.throttled(429, 5000, false)).toEqual({ cut: false })
    expect(await q.throttled(429, 3600_000, false)).toEqual({ cut: true, reason: 'wait', resumeAt: clock.t + 3600_000 })
    expect(await q.throttled(500, 3600_000, false)).toEqual({ cut: false })
    expect(await q.throttled(429, 0, true)).toEqual({ cut: true, reason: 'daily', resumeAt: q.nextReset() })
    expect(q.remainingToday()).toBe(0)
    expect(await q.acquire()).toMatchObject({ ok: false, reason: 'daily' })
  })
})

describe('Lectura de los 429', () => {
  it('Retry-After en segundos o RetryInfo de Google', () => {
    expect(retryAfterMs({ 'retry-after': '30' }, {})).toBe(30_000)
    expect(retryAfterMs({}, { error: { details: [{ retryDelay: '1h2m3s' }] } })).toBe(3_723_000)
    expect(retryAfterMs({}, 'not json')).toBe(0)
  })

  it('cuota diaria según el cuerpo', () => {
    expect(isDailyQuota(429, { error: { details: [{ violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }] }] } })).toBe(true)
    expect(isDailyQuota(429, 'Rate limit exceeded: free-models-per-day')).toBe(true)
    expect(isDailyQuota(429, { error: { message: 'per minute' } })).toBe(false)
    expect(isDailyQuota(500, 'daily')).toBe(false)
    expect(isDailyQuota(429, undefined)).toBe(false)
  })
})

describe('Almacén en archivo', () => {
  let dir = ''
  afterEach(async () => dir && rm(dir, { recursive: true, force: true }))

  it('guarda y vuelve a leer los contadores', async () => {
    dir = await mkdtemp(join(tmpdir(), 'quota-'))
    const path = join(dir, 'quota-usage.json')
    const a = await fileUsageStore(path)
    expect(a.get('k')).toBeUndefined()
    await a.set('k', { day: '2026-12-01', requests: 2, tokens: 10 })
    expect(JSON.parse(await readFile(path, 'utf8'))).toEqual({ k: { day: '2026-12-01', requests: 2, tokens: 10 } })
    expect((await fileUsageStore(path)).get('k')).toEqual({ day: '2026-12-01', requests: 2, tokens: 10 })
  })
})
