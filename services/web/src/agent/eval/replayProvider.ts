import type { ProviderConfig, ProviderId } from '../providers'

/**
 * Modo replay de la evaluación del agente: responde las llamadas al modelo con las respuestas grabadas
 * en un cassette, sin red ni keys. El cassette guarda el cuerpo de cada respuesta TAL COMO LA DA EL PROVEEDOR (sin
 * cabeceras), así el adaptador real de `providers.ts` la interpreta igual que en vivo y la misma grabación sirve para
 * reproducirla en el navegador interceptando la URL del proveedor.
 *
 * Si la app cambió y la conversación ya no es la grabada (otra cantidad de llamadas, otro proveedor, o resultados de
 * herramientas que fallan donde no fallaban), el replay se detiene y lo informa como divergencia.
 */

export const CASSETTE_VERSION = 1

/** Proveedores que se pueden grabar (el modo servidor pasa por el backend: se graba el proveedor de fondo). */
export type ReplayProviderId = Exclude<ProviderId, 'server'>

/** Estado de un resultado de herramienta que viajó en un pedido al modelo. */
export type ResultStatus = 'ok' | 'error'

export interface CassetteInteraction {
  /**
   * Hilo de la llamada: la tarea del sub-agente que la hizo; sin él, el agente principal. Los sub-agentes
   * llaman al modelo en paralelo: cada hilo se reproduce en su orden, sin importar cómo se crucen.
   */
  thread?: string
  /** Resultados de herramientas que llevó el pedido (los de la vuelta anterior); se comparan al reproducir. */
  sent?: ResultStatus[]
  /** Estado HTTP grabado (200 si falta). */
  status?: number
  /** Cuerpo de la respuesta del proveedor, tal cual. */
  body: unknown
}

export interface Cassette {
  version: number
  /** Id del caso de evaluación. */
  case: string
  provider: ReplayProviderId
  model: string
  /** Base URL de un proveedor `compatible`. */
  baseUrl?: string
  /** `synthetic` = escrita a mano como referencia; `live` = grabada de un modelo real (corrida en vivo). */
  source: 'synthetic' | 'live'
  /** Fecha de la grabación (AAAA-MM-DD). */
  recordedAt: string
  interactions: CassetteInteraction[]
}

const PROVIDERS: readonly ReplayProviderId[] = ['anthropic', 'openai', 'gemini', 'deepseek', 'kimi', 'glm', 'openrouter', 'compatible']

/** Key de mentira: el replay nunca la manda a ningún lado y ningún cassette lleva una real. */
export const REPLAY_KEY = 'replay-no-key'

function cassetteProblem(c: Partial<Cassette> | null): string | null {
  if (!c || typeof c !== 'object') return 'not an object'
  if (c.version !== CASSETTE_VERSION) return `version ${String(c.version)} (expected ${CASSETTE_VERSION})`
  if (typeof c.case !== 'string' || !c.case) return 'missing case id'
  if (!PROVIDERS.includes(c.provider as ReplayProviderId)) return `unknown provider ${String(c.provider)}`
  const ok = Array.isArray(c.interactions) && c.interactions.every((i) => !!i && typeof i === 'object' && 'body' in i)
  return ok ? null : 'interactions must be objects with a body'
}

/** Valida la forma de un cassette leído de JSON. */
export function parseCassette(data: unknown): Cassette {
  const problem = cassetteProblem(data as Partial<Cassette> | null)
  if (problem) throw new Error(`Invalid cassette: ${problem}`)
  return data as Cassette
}

type Json = Record<string, unknown>
type Part = { functionResponse?: { response?: { content?: unknown } } }
type Block = { type?: string; is_error?: boolean }
type OpenAiMsg = { role?: string; content?: unknown }

const errorText = (v: unknown): ResultStatus => (String(v ?? '').startsWith('ERROR: ') ? 'error' : 'ok')

/** Resultados de herramientas que lleva un pedido, en el formato de cada API (el mismo que arma `providers.ts`). */
export function sentStatuses(provider: ReplayProviderId, requestBody: string): ResultStatus[] {
  const b = JSON.parse(requestBody || '{}') as Json
  if (provider === 'gemini') {
    const last = (b.contents as Array<{ parts?: Part[] }> | undefined)?.at(-1)
    return (last?.parts ?? []).filter((p) => p.functionResponse).map((p) => errorText(p.functionResponse?.response?.content))
  }
  if (provider === 'anthropic') {
    const content = (b.messages as Array<{ content?: unknown }> | undefined)?.at(-1)?.content
    return Array.isArray(content) ? (content as Block[]).filter((x) => x.type === 'tool_result').map((x) => (x.is_error ? 'error' : 'ok')) : []
  }
  // OpenAI-compatible: los mensajes `tool` que siguen a la última respuesta del asistente.
  const msgs = (b.messages as OpenAiMsg[] | undefined) ?? []
  const lastAssistant = msgs.map((m) => m.role).lastIndexOf('assistant')
  return msgs
    .slice(lastAssistant + 1)
    .filter((m) => m.role === 'tool')
    .map((m) => errorText(m.content))
}

/** Comienzo del primer mensaje de un sub-agente (`subagents.ts`): lo que sigue es su tarea. */
export const SUBAGENT_TASK = 'Task from the main agent:\n'

/** Primer mensaje del usuario de un pedido, en el formato de cada API. */
function firstUserText(provider: ReplayProviderId, requestBody: string): string {
  const b = JSON.parse(requestBody || '{}') as Json
  if (provider === 'gemini') return String((b.contents as Array<{ parts?: Array<{ text?: string }> }> | undefined)?.[0]?.parts?.[0]?.text ?? '')
  const first = (b.messages as OpenAiMsg[] | undefined)?.find((m) => m.role === 'user')
  return typeof first?.content === 'string' ? first.content : ''
}

/** Hilo de un pedido: la tarea del sub-agente que lo hizo, o undefined si es del agente principal. */
export function threadOf(provider: ReplayProviderId, requestBody: string): string | undefined {
  const t = firstUserText(provider, requestBody)
  return t.startsWith(SUBAGENT_TASK) ? t.slice(SUBAGENT_TASK.length) : undefined
}

const API_HOSTS: Partial<Record<ReplayProviderId, string>> = { anthropic: 'api.anthropic.com', gemini: 'generativelanguage.googleapis.com' }

function urlMatches(provider: ReplayProviderId, url: string): boolean {
  const host = API_HOSTS[provider]
  return host ? new URL(url).host === host : new URL(url).pathname.endsWith('/chat/completions')
}

function urlOf(input: string | URL | Request): string {
  if (typeof input === 'string') return input
  return input instanceof URL ? input.href : input.url
}

export interface ReplayReply {
  status: number
  body: string
}

/** HTTP que no reintenta `providers.ts` (sólo reintenta 429 y 5xx): el turno se corta y el harness lo reporta. */
const DIVERGED_STATUS = 409

/** Reproductor de un cassette: responde los pedidos de cada hilo en orden y registra la primera divergencia. */
export class CassetteReplay {
  private calls = 0
  private diverged: string | null = null
  /** Llamadas respondidas por hilo ('' = el agente principal). */
  private readonly served = new Map<string, number>()

  constructor(readonly cassette: Cassette) {}

  /** Configuración del proveedor para `runAgentTurn` (con la key de mentira). */
  get cfg(): ProviderConfig {
    const c = this.cassette
    return { provider: c.provider, model: c.model, apiKey: REPLAY_KEY, ...(c.baseUrl ? { baseUrl: c.baseUrl } : {}) }
  }

  /** Respuesta al pedido `requestBody` enviado a `url` (también sirve para el replay en el navegador). */
  respond(url: string, requestBody: string): ReplayReply {
    const thread = threadOf(this.cassette.provider, requestBody) ?? ''
    const k = this.served.get(thread) ?? 0
    const all = this.cassette.interactions
    const mine = all.flatMap((x, i) => ((x.thread ?? '') === thread ? [i] : []))
    const i = mine[k]
    if (!this.diverged) this.diverged = this.problemWith(url, requestBody, i, thread ? `sub-agent "${thread.slice(0, 60)}"` : null, mine.length)
    this.served.set(thread, k + 1)
    this.calls++
    const rec = i === undefined ? undefined : all[i]
    if (this.diverged || !rec) return { status: DIVERGED_STATUS, body: JSON.stringify({ error: { message: `Replay diverged: ${this.diverged}` } }) }
    return { status: rec.status ?? 200, body: JSON.stringify(rec.body) }
  }

  private problemWith(url: string, requestBody: string, i: number | undefined, sub: string | null, recorded: number): string | null {
    const rec = i === undefined ? undefined : this.cassette.interactions[i]
    if (i === undefined || !rec) return sub ? `${sub} called the model more than the ${recorded} time(s) recorded` : `the model was called more than the ${recorded} time(s) recorded`
    if (!urlMatches(this.cassette.provider, url)) return `call ${i + 1} went to ${new URL(url).host}, not to the ${this.cassette.provider} API`
    const sent = sentStatuses(this.cassette.provider, requestBody)
    if (rec.sent && rec.sent.join() !== sent.join()) return `call ${i + 1} carried tool results [${sent.join(', ')}], recorded [${rec.sent.join(', ')}]`
    return null
  }

  /** `fetch` para el modo replay: lo que el adaptador del proveedor manda, el cassette lo contesta. */
  readonly fetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const r = this.respond(urlOf(input), typeof init?.body === 'string' ? init.body : '')
    return new Response(r.body, { status: r.status, headers: { 'content-type': 'application/json' } })
  }

  /** Llamadas al modelo respondidas hasta ahora. */
  get used(): number {
    return this.calls
  }

  /** Por qué la conversación se apartó de lo grabado (null si siguió el cassette entero). */
  divergence(): string | null {
    if (this.diverged) return this.diverged
    const total = this.cassette.interactions.length
    return this.calls < total ? `the turn ended after ${this.calls} of the ${total} recorded call(s)` : null
  }
}
