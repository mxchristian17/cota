import { CASSETTE_VERSION, sentStatuses, SUBAGENT_TASK, threadOf, type Cassette, type CassetteInteraction, type ReplayProviderId, type ResultStatus } from '../../src/agent/eval/replayProvider'

/**
 * Graba el cassette de un caso mientras corre en el navegador: cada respuesta del modelo tal como la dio el
 * proveedor (sin cabeceras ni keys) y el estado de los resultados de herramientas que llevaba el pedido. En modo
 * servidor el navegador no ve la respuesta del proveedor sino la de `/api/agent/step`: se guarda convertida al formato
 * OpenAI-compatible, así el harness la reproduce con el adaptador `compatible`.
 */

export interface CaptureMeta {
  case: string
  provider: ReplayProviderId
  model: string
  baseUrl?: string
  recordedAt: string
}

export interface Usage {
  input: number
  output: number
}

type Json = Record<string, unknown>

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)

/** Tokens de una respuesta del proveedor (o del paso del servidor). */
export function usageOf(provider: ReplayProviderId | 'server', body: unknown): Usage {
  const b = (body && typeof body === 'object' ? body : {}) as Json
  if (provider === 'server') {
    const u = (b.usage ?? {}) as Json
    return { input: num(u.input), output: num(u.output) }
  }
  if (provider === 'gemini') {
    const u = (b.usageMetadata ?? {}) as Json
    return { input: num(u.promptTokenCount), output: num(u.candidatesTokenCount) }
  }
  if (provider === 'anthropic') {
    const u = (b.usage ?? {}) as Json
    return { input: num(u.input_tokens) + num(u.cache_read_input_tokens), output: num(u.output_tokens) }
  }
  const u = (b.usage ?? {}) as Json
  return { input: num(u.prompt_tokens), output: num(u.completion_tokens) }
}

function parseBody(text: string): unknown {
  try {
    return JSON.parse(text) as unknown
  } catch {
    return { error: { message: `Non-JSON response: ${text.slice(0, 200)}` } }
  }
}

/** Respuesta de `/api/agent/step` → cuerpo de chat.completions (o el error con el formato de OpenAI). */
export function serverStepToOpenAi(status: number, body: unknown): unknown {
  const b = (body && typeof body === 'object' ? body : {}) as Json
  if (status >= 400) return { error: { message: typeof b.detail === 'string' ? b.detail : JSON.stringify(b.detail ?? b.error ?? 'server error') } }
  const calls = (Array.isArray(b.tool_calls) ? b.tool_calls : []) as Array<{ id: string; name: string; args?: Json }>
  const usage = usageOf('server', b)
  return {
    choices: [
      {
        message: {
          role: 'assistant',
          content: typeof b.text === 'string' && b.text ? b.text : null,
          ...(calls.length ? { tool_calls: calls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args ?? {}) } })) } : {}),
        },
      },
    ],
    usage: { prompt_tokens: usage.input, completion_tokens: usage.output },
  }
}

/** Resultados de herramientas que lleva un pedido a `/api/agent/step` (mensajes en el formato neutro de la app). */
/** Hilo de un pedido a `/api/agent/step` (formato neutro): la tarea del sub-agente, o undefined. */
export function serverThread(requestBody: string): string | undefined {
  try {
    const first = String((JSON.parse(requestBody || '{}') as { messages?: Array<{ text?: unknown }> }).messages?.[0]?.text ?? '')
    return first.startsWith(SUBAGENT_TASK) ? first.slice(SUBAGENT_TASK.length) : undefined
  } catch {
    return undefined
  }
}

export function serverSent(requestBody: string): ResultStatus[] {
  try {
    const last = ((JSON.parse(requestBody || '{}') as { messages?: Array<{ role?: string; results?: Array<{ isError?: boolean }> }> }).messages ?? []).at(-1)
    return last?.role === 'tool' ? (last.results ?? []).map((r) => (r.isError ? 'error' : 'ok')) : []
  } catch {
    return []
  }
}

export class CassetteCapture {
  private readonly interactions: CassetteInteraction[] = []
  private lastUsage: Usage = { input: 0, output: 0 }
  /** Se encontró una key en una respuesta (se reemplazó). */
  redacted = false

  constructor(
    readonly meta: CaptureMeta,
    private readonly secrets: readonly string[] = [],
  ) {}

  private scrub(body: unknown): unknown {
    let text = JSON.stringify(body)
    for (const s of this.secrets.filter((x) => x.length >= 8)) {
      if (!text.includes(s)) continue
      text = text.split(s).join('[redacted]')
      this.redacted = true
    }
    return JSON.parse(text) as unknown
  }

  private push(sent: ResultStatus[], status: number, body: unknown, usage: Usage, thread?: string): Usage {
    // Con sub-agentes cada llamada lleva su hilo: el replay los reproduce por separado.
    this.interactions.push({ ...(thread === undefined ? {} : { thread }), sent, ...(status === 200 ? {} : { status }), body: this.scrub(body) })
    if (status < 400) this.lastUsage = usage
    return usage
  }

  /** Pedido y respuesta del proveedor vistos en el navegador (modo navegador). */
  addProvider(requestBody: string, status: number, responseText: string): Usage {
    const body = parseBody(responseText)
    return this.push(sentStatuses(this.meta.provider, requestBody), status, body, usageOf(this.meta.provider, body), threadOf(this.meta.provider, requestBody))
  }

  /** Pedido y respuesta de `/api/agent/step` (modo servidor). */
  addServerStep(requestBody: string, status: number, responseText: string): Usage {
    const body = parseBody(responseText)
    return this.push(serverSent(requestBody), status, serverStepToOpenAi(status, body), usageOf('server', body), serverThread(requestBody))
  }

  get calls(): number {
    return this.interactions.length
  }

  /** Tokens de entrada de la última llamada: estimación del próximo pedido (el contexto sólo crece). */
  get contextTokens(): number {
    return this.lastUsage.input
  }

  toCassette(): Cassette {
    const { case: id, provider, model, baseUrl, recordedAt } = this.meta
    return { version: CASSETTE_VERSION, case: id, provider, model, ...(baseUrl ? { baseUrl } : {}), source: 'live', recordedAt, interactions: [...this.interactions] }
  }
}
