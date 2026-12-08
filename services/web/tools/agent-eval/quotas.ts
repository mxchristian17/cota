import { readFile, writeFile } from 'node:fs/promises'
import { retryDelayOf } from '../../src/agent/providers'
import { createScheduler } from '../../src/agent/scheduler'

/**
 * Cuotas de los niveles gratuitos para la corrida en vivo de la eval del agente: espaciado de pedidos según RPM/TPM,
 * contador diario persistido con la hora de reinicio de cada proveedor y corte limpio cuando la cuota del día se
 * agota o la espera sería demasiado larga. Valores por defecto: relevamiento del 2026-12-01; cada
 * cuenta puede tener otros (se ven en la consola del proveedor) y se cambian por la línea de comandos.
 */

/** Proveedores con nivel gratuito que usa la eval del proyecto. */
export type EvalProvider = 'gemini' | 'zai' | 'openrouter'
export const EVAL_PROVIDERS: readonly EvalProvider[] = ['gemini', 'zai', 'openrouter']

/** 0 = sin límite conocido. */
export interface Limits {
  /** Pedidos por minuto. */
  rpm: number
  /** Pedidos por día. */
  rpd: number
  /** Tokens (de entrada) por minuto. */
  tpm: number
  /** Tokens por día. */
  tpd: number
  /** Zona horaria en la que el proveedor reinicia la cuota diaria. */
  resetTz: string
}

/** Más que esto no se espera: el caso queda interrumpido y la corrida se retoma después. */
export const MAX_WAIT_MS = 10 * 60_000

/** Límites por defecto de un proveedor y modelo, y de dónde salen. */
export function defaultLimits(provider: EvalProvider, model: string): Limits & { note: string } {
  if (provider === 'gemini') {
    const tz = 'America/Los_Angeles'
    if (/flash-lite/i.test(model)) return { rpm: 15, rpd: 500, tpm: 250_000, tpd: 0, resetTz: tz, note: 'Gemini Flash-Lite free tier as reported by users; check AI Studio ▸ Rate limits' }
    if (/flash/i.test(model)) return { rpm: 10, rpd: 20, tpm: 250_000, tpd: 0, resetTz: tz, note: 'Gemini Flash free tier as reported by users; check AI Studio ▸ Rate limits' }
    return { rpm: 5, rpd: 20, tpm: 125_000, tpd: 0, resetTz: tz, note: 'unknown Gemini model: conservative defaults' }
  }
  if (provider === 'openrouter') return { rpm: 20, rpd: 50, tpm: 0, tpd: 0, resetTz: 'UTC', note: 'OpenRouter :free models without purchased credits (shared by all free models)' }
  return { rpm: 10, rpd: 0, tpm: 0, tpd: 0, resetTz: 'UTC', note: 'Z.ai free models: limits only shown in the console; pass --rpm/--rpd' }
}

/** Contador que comparten todas las corridas: Gemini cuenta por modelo; OpenRouter, todos los `:free` juntos. */
export function quotaKey(provider: EvalProvider, model: string): string {
  if (provider === 'openrouter' && model.endsWith(':free')) return 'openrouter/free'
  return `${provider}/${model}`
}

/** Fecha (AAAA-MM-DD) en una zona horaria. */
export function dayIn(tz: string, at: number): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(at).map((x) => [x.type, x.value]))
  return `${p.year}-${p.month}-${p.day}`
}

/** Próxima medianoche en la zona horaria (aproximada en ±1 h los días de cambio de horario). */
export function nextMidnight(tz: string, at: number): number {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
      .formatToParts(at)
      .map((x) => [x.type, Number(x.value)]),
  )
  const elapsed = ((p.hour * 60 + p.minute) * 60 + p.second) * 1000 + (at % 1000)
  return at + 24 * 3600_000 - elapsed
}

/** Uso del día de un contador (persistido entre corridas y días). */
export interface DayUsage {
  day: string
  requests: number
  tokens: number
  /** Cuota del día agotada (lo dijo el proveedor) hasta esta hora (ISO). */
  exhaustedUntil?: string
}

export interface UsageStore {
  get: (key: string) => DayUsage | undefined
  set: (key: string, u: DayUsage) => Promise<void>
}

/** Contadores en un JSON (`quota-usage.json` en la carpeta de grabaciones, compartido por todas las corridas). */
export async function fileUsageStore(path: string): Promise<UsageStore> {
  const data = JSON.parse(await readFile(path, 'utf8').catch(() => '{}')) as Record<string, DayUsage>
  return {
    get: (k) => data[k],
    set: async (k, u) => {
      data[k] = u
      await writeFile(path, JSON.stringify(data, null, 2) + '\n')
    },
  }
}

export function memoryUsageStore(init: Record<string, DayUsage> = {}): UsageStore {
  const data = { ...init }
  return { get: (k) => data[k], set: async (k, u) => void (data[k] = u) }
}

export interface Clock {
  now: () => number
  sleep: (ms: number) => Promise<void>
}

export const realClock: Clock = { now: () => Date.now(), sleep: (ms) => new Promise((r) => setTimeout(r, ms)) }

/** Resultado de pedir turno: seguir, o cortar (cuota del día agotada o espera demasiado larga). */
export type Acquire = { ok: true; waitedMs: number } | { ok: false; reason: 'daily' | 'wait'; resumeAt: number }

/** Qué hacer ante un 429 o un 503 del proveedor. */
export interface Throttle {
  cut: boolean
  reason?: 'daily' | 'wait'
  resumeAt?: number
}

export class QuotaTracker {
  private last = 0
  private window: Array<{ at: number; tokens: number }> = []
  /**
   * Los sub-agentes llaman al modelo en paralelo: los pedidos que llegan juntos esperan turno de a uno,
   * así comparten la cuota (cada uno espaciado del anterior) en vez de salir todos a la vez.
   */
  private readonly turns = createScheduler()

  constructor(
    readonly key: string,
    readonly limits: Limits,
    private readonly store: UsageStore,
    private readonly clock: Clock = realClock,
    private readonly maxWaitMs = MAX_WAIT_MS,
  ) {}

  /** Uso de hoy (en el día del proveedor). */
  today(): DayUsage {
    const day = dayIn(this.limits.resetTz, this.clock.now())
    const u = this.store.get(this.key)
    return u && u.day === day ? u : { day, requests: 0, tokens: 0 }
  }

  nextReset(): number {
    return nextMidnight(this.limits.resetTz, this.clock.now())
  }

  /** Pedidos que quedan hoy (null si el proveedor no publica un límite diario). */
  remainingToday(): number | null {
    const u = this.today()
    if (this.exhausted(u)) return 0
    return this.limits.rpd ? Math.max(0, this.limits.rpd - u.requests) : null
  }

  private exhausted(u: DayUsage): boolean {
    return !!u.exhaustedUntil && Date.parse(u.exhaustedUntil) > this.clock.now()
  }

  /** Espera necesaria antes del próximo pedido de `tokens` tokens estimados (RPM como espaciado parejo, TPM en 60 s). */
  waitFor(tokens: number): number {
    const now = this.clock.now()
    let wait = this.limits.rpm ? Math.max(0, this.last + 60_000 / this.limits.rpm - now) : 0
    if (this.limits.tpm) {
      const recent = this.window.filter((w) => w.at > now - 60_000)
      let used = recent.reduce((s, w) => s + w.tokens, 0)
      for (const w of recent) {
        if (used + tokens <= this.limits.tpm) break
        used -= w.tokens
        wait = Math.max(wait, w.at + 60_000 - now)
      }
    }
    return Math.ceil(wait)
  }

  /** Pide turno para un pedido: espera lo que haga falta o dice por qué hay que cortar. */
  acquire(tokens = 0): Promise<Acquire> {
    return this.turns.run(() => this.take(tokens))
  }

  private async take(tokens: number): Promise<Acquire> {
    const u = this.today()
    if (this.exhausted(u)) return { ok: false, reason: 'daily', resumeAt: Date.parse(u.exhaustedUntil!) }
    if ((this.limits.rpd && u.requests >= this.limits.rpd) || (this.limits.tpd && u.tokens + tokens > this.limits.tpd)) return { ok: false, reason: 'daily', resumeAt: this.nextReset() }
    const wait = this.waitFor(tokens)
    if (wait > this.maxWaitMs) return { ok: false, reason: 'wait', resumeAt: this.clock.now() + wait }
    if (wait > 0) await this.clock.sleep(wait)
    this.last = this.clock.now()
    this.window = [...this.window.filter((w) => w.at > this.last - 60_000), { at: this.last, tokens }]
    await this.store.set(this.key, { ...this.today(), requests: this.today().requests + 1 })
    return { ok: true, waitedMs: wait }
  }

  /** Tokens reales del pedido que acaba de volver (reemplazan la estimación). */
  async record(tokens: number): Promise<void> {
    const w = this.window.at(-1)
    if (w) w.tokens = tokens
    const u = this.today()
    await this.store.set(this.key, { ...u, tokens: u.tokens + tokens })
  }

  /** Un 429/503: si es la cuota del día o pide esperar más de lo admitido, se corta; si no, la app reintenta sola. */
  async throttled(status: number, retryAfterMs: number, daily: boolean): Promise<Throttle> {
    if (daily) {
      const until = this.nextReset()
      await this.store.set(this.key, { ...this.today(), exhaustedUntil: new Date(until).toISOString() })
      return { cut: true, reason: 'daily', resumeAt: until }
    }
    if ((status === 429 || status === 503) && retryAfterMs > this.maxWaitMs) return { cut: true, reason: 'wait', resumeAt: this.clock.now() + retryAfterMs }
    return { cut: false }
  }
}

/** Espera que pide el proveedor: cabecera `Retry-After` (segundos) o `RetryInfo` de Google en el cuerpo. */
export function retryAfterMs(headers: Record<string, string>, body: unknown): number {
  const after = Number(headers['retry-after'])
  if (Number.isFinite(after) && after > 0) return after * 1000
  return body && typeof body === 'object' ? retryDelayOf(body as Record<string, unknown>) : 0
}

/** ¿El 429 dice que se terminó la cuota del día? (Gemini: `quotaId` …PerDay…; OpenRouter: «per-day»/«daily»). */
export function isDailyQuota(status: number, body: unknown): boolean {
  if (status !== 429) return false
  const text = typeof body === 'string' ? body : JSON.stringify(body ?? '')
  return /per[\s_-]?day|daily/i.test(text)
}

/** Llamadas estimadas de un caso: lo medido en una corrida anterior o la mitad de su tope. */
export const estimateCalls = (budget: number, measured?: number): number => (measured && measured > 0 ? measured : Math.max(2, Math.ceil(budget / 2)))
