import type { ToolDef } from './tools'
import { api, ApiError } from '../core/io/apiClient'
import { modelInfo } from './models'

/**
 * Proveedores de LLM llamados DESDE EL NAVEGADOR con la key del usuario (modo demo, sin backend). Formato neutro de
 * mensajes y un adaptador por API: Anthropic, Gemini y OpenAI-compatible (OpenAI, DeepSeek, Kimi de Moonshot, GLM de
 * Z.ai, OpenRouter —que da acceso a muchos más sin problemas de CORS— o cualquier `baseUrl`).
 */
export type ProviderId = 'anthropic' | 'openai' | 'gemini' | 'deepseek' | 'kimi' | 'glm' | 'openrouter' | 'compatible' | 'server'

export interface ProviderConfig {
  provider: ProviderId
  model: string
  apiKey: string
  /** Sólo `compatible` (y opcional en `openai`): p. ej. https://api.deepseek.com/v1 */
  baseUrl?: string
  /** Modo servidor: el perfil de modelo de un sub-agente, que el backend resuelve con su key. */
  profile?: string
}

export interface ProviderPreset {
  label: string
  /** Modelo por defecto al elegir el proveedor. */
  model: string
  keyUrl?: string
  /** Aviso del panel junto a la key (p. ej. un CORS que falla a veces). */
  note?: string
  /**
   * Reintentos ante una falla de red antes de responder (el navegador no llegó al proveedor): Z.ai contesta el preflight
   * CORS con sus cabeceras sólo a veces (2 de 10 preflights) y el éxito queda en la caché del navegador una hora.
   */
  networkRetries?: number
}

export const PROVIDERS: Record<ProviderId, ProviderPreset> = {
  anthropic: { label: 'Anthropic', model: 'claude-sonnet-5-5', keyUrl: 'https://console.anthropic.com/settings/keys' },
  openai: { label: 'OpenAI', model: 'gpt-5', keyUrl: 'https://platform.openai.com/api-keys' },
  gemini: { label: 'Google Gemini (free tier: Flash models)', model: 'gemini-3.5-flash', keyUrl: 'https://aistudio.google.com/apikey' },
  deepseek: { label: 'DeepSeek', model: 'deepseek-flash', keyUrl: 'https://platform.deepseek.com/api_keys' },
  kimi: { label: 'Kimi (Moonshot)', model: 'kimi-k3', keyUrl: 'https://platform.kimi.ai/console/api-keys' },
  glm: {
    label: 'GLM by Z.ai (free tier: Flash models)',
    model: 'glm-4.7-flash',
    keyUrl: 'https://z.ai/manage-apikey/apikey-list',
    note: 'Z.ai lets the browser in only some of the time, so a failed call is retried. If it keeps failing, use server mode or OpenRouter. To send pictures, use glm-4.6v-flash (also free).',
    networkRetries: 5,
  },
  openrouter: { label: 'OpenRouter (DeepSeek, Kimi, GLM…)', model: 'deepseek/deepseek-chat', keyUrl: 'https://openrouter.ai/keys' },
  compatible: { label: 'OpenAI-compatible (base URL)', model: '' },
  server: { label: 'Server (your account)', model: '' },
}

export interface ToolCall {
  id: string
  name: string
  args: Record<string, unknown>
  /** Firma de razonamiento de Gemini 3: hay que devolverla tal cual con la llamada en las vueltas siguientes. */
  signature?: string
  /** Modelo que firmó (una firma sólo vale para su modelo). */
  signedBy?: string
}

export interface ToolResultMsg {
  id: string
  name: string
  text: string
  image?: string
  isError?: boolean
}

export type ChatMessage =
  | { role: 'user'; text: string }
  | { role: 'assistant'; text: string; toolCalls: ToolCall[]; raw?: unknown }
  | { role: 'tool'; results: ToolResultMsg[] }

export interface ModelReply {
  text: string
  toolCalls: ToolCall[]
  /** Respuesta tal como la guarda el servidor (modo Docker): vuelve en la próxima llamada sin perder nada. */
  raw?: unknown
  /** Tokens de entrada de esta llamada (el tamaño del contexto) y de salida. */
  usage: { input: number; output: number }
}

export class ProviderError extends Error {
  constructor(
    message: string,
    readonly status = 0,
    readonly retryAfterMs = 0,
    /** Clase que ya decidió el servidor (modo servidor: cabecera `X-Agent-Error`). */
    readonly code?: string,
  ) {
    super(message)
  }
}

/** Tipo y datos de una imagen: la vista sale en PNG y el render, en JPEG. */
const picture = (dataUrl: string): { mime: string; data: string } => {
  const m = /^data:(image\/[a-z]+);base64,/.exec(dataUrl)
  return { mime: m?.[1] ?? 'image/png', data: m ? dataUrl.slice(m[0].length) : dataUrl }
}

/** Esperas ante 429/5xx (cupo por minuto o demanda alta del proveedor, comunes en los niveles gratis). */
const RETRY_MS = [2000, 6000, 15000, 30000, 45000, 60000]
/** Más que esto (p. ej. el cupo diario de un nivel gratis) no se espera: se avisa. */
const MAX_WAIT_MS = 90_000

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException('Aborted', 'AbortError'))
    const t = setTimeout(resolve, ms)
    signal?.addEventListener('abort', () => {
      clearTimeout(t)
      reject(new DOMException('Aborted', 'AbortError'))
    })
  })

/** Esperas ante una falla de red en los proveedores con `networkRetries` (un preflight CORS que falló no llegó a mandar el pedido). */
export const NETWORK_RETRY_MS = [300, 600, 1200, 2000, 3000]

/** Falla de red de `postOnce` (no un abort ni una respuesta HTTP). */
const isNetworkFailure = (err: unknown): boolean => err instanceof ProviderError && err.status === 0 && !err.code

async function post(url: string, headers: Record<string, string>, body: unknown, signal?: AbortSignal, networkRetries = 0): Promise<Record<string, unknown>> {
  let attempt = 0
  let netAttempt = 0
  for (;;) {
    try {
      return await postOnce(url, headers, body, signal)
    } catch (err) {
      if (isNetworkFailure(err) && netAttempt < Math.min(networkRetries, NETWORK_RETRY_MS.length)) {
        await sleep(NETWORK_RETRY_MS[netAttempt++], signal)
        continue
      }
      const status = err instanceof ProviderError ? err.status : 0
      if (!(status === 429 || status >= 500) || attempt >= RETRY_MS.length) throw err
      const wait = err instanceof ProviderError && err.retryAfterMs ? err.retryAfterMs + 500 : RETRY_MS[attempt]
      if (wait > MAX_WAIT_MS) throw err
      await sleep(wait, signal)
      attempt++
    }
  }
}

async function postOnce(url: string, headers: Record<string, string>, body: unknown, signal?: AbortSignal): Promise<Record<string, unknown>> {
  let res: Response
  try {
    res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal })
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err
    throw new ProviderError('Could not reach the provider from the browser (network or CORS). OpenRouter works from the browser for most models.')
  }
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>
  if (!res.ok) {
    const e = json.error as { message?: string } | string | undefined
    const after = Number(res.headers.get('retry-after'))
    throw new ProviderError(`${res.status}: ${typeof e === 'string' ? e : (e?.message ?? res.statusText)}`, res.status, Number.isFinite(after) && after > 0 ? after * 1000 : retryDelayOf(json))
  }
  return json
}

/** Espera que pide Google en el cuerpo del 429 (`RetryInfo.retryDelay`, p. ej. "24.4s" o "10h48m15s"), en ms. */
export function retryDelayOf(json: Record<string, unknown>): number {
  const details = ((json.error as { details?: Array<{ retryDelay?: string }> } | undefined)?.details ?? []).map((d) => d.retryDelay).find(Boolean)
  const m = details ? /^(?:(\d+)h)?(?:(\d+)m)?(?:([\d.]+)s)?$/.exec(details) : null
  return m ? ((Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0)) * 60 + Number(m[3] ?? 0)) * 1000 : 0
}

/** Una llamada al modelo con las herramientas; devuelve texto y pedidos de herramientas. */
export async function callModel(cfg: ProviderConfig, system: string, messages: ChatMessage[], tools: ToolDef[], signal?: AbortSignal): Promise<ModelReply> {
  if (cfg.provider === 'server') return server(system, messages, tools, cfg.profile)
  if (cfg.provider === 'anthropic') return anthropic(cfg, system, messages, tools, signal)
  if (cfg.provider === 'gemini') return gemini(cfg, system, messages, tools, signal)
  return openaiCompatible(cfg, system, messages, tools, signal)
}

async function anthropic(cfg: ProviderConfig, system: string, messages: ChatMessage[], tools: ToolDef[], signal?: AbortSignal): Promise<ModelReply> {
  const msgs = messages.map((m) => {
    if (m.role === 'user') return { role: 'user', content: m.text }
    if (m.role === 'assistant')
      return { role: 'assistant', content: [...(m.text ? [{ type: 'text', text: m.text }] : []), ...m.toolCalls.map((c) => ({ type: 'tool_use', id: c.id, name: c.name, input: c.args }))] }
    return {
      role: 'user',
      content: m.results.map((r) => ({
        type: 'tool_result',
        tool_use_id: r.id,
        is_error: !!r.isError,
        content: r.image ? [{ type: 'text', text: r.text }, { type: 'image', source: { type: 'base64', media_type: picture(r.image).mime, data: picture(r.image).data } }] : r.text,
      })),
    }
  })
  const json = await post(
    'https://api.anthropic.com/v1/messages',
    { 'x-api-key': cfg.apiKey, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
    { model: cfg.model, max_tokens: 8192, system, messages: msgs, ...(tools.length ? { tools: tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters })) } : {}) },
    signal,
  )
  const blocks = (json.content as Array<{ type: string; text?: string; id?: string; name?: string; input?: Record<string, unknown> }>) ?? []
  const usage = json.usage as { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number } | undefined
  return {
    text: blocks.filter((b) => b.type === 'text').map((b) => b.text).join('\n'),
    toolCalls: blocks.filter((b) => b.type === 'tool_use').map((b) => ({ id: b.id!, name: b.name!, args: b.input ?? {} })),
    usage: { input: (usage?.input_tokens ?? 0) + (usage?.cache_read_input_tokens ?? 0), output: usage?.output_tokens ?? 0 },
  }
}

export const OPENAI_BASE: Partial<Record<ProviderId, string>> = {
  openai: 'https://api.openai.com/v1',
  deepseek: 'https://api.deepseek.com/v1',
  kimi: 'https://api.moonshot.ai/v1',
  glm: 'https://api.z.ai/api/paas/v4',
  openrouter: 'https://openrouter.ai/api/v1',
}

/** Proveedores con campo de base URL en el panel; en los demás la base es la del preset (una vieja no se cuela). */
export const usesBaseUrl = (p: ProviderId): boolean => p === 'compatible' || p === 'openai'

/** Modelos que sólo leen texto (`models.ts`; DeepSeek, directo o por OpenRouter): las capturas no se les mandan. */
const textOnly = (cfg: ProviderConfig): boolean => cfg.provider === 'deepseek' || !modelInfo(cfg.model).vision

/** Modo servidor (Docker): el backend llama al modelo con pydantic-ai y la key guardada del usuario. */
async function server(system: string, messages: ChatMessage[], tools: ToolDef[], profile?: string): Promise<ModelReply> {
  try {
    const r = await api.agentStep({ system, messages, tools, ...(profile ? { profile } : {}) })
    return { text: r.text, toolCalls: r.tool_calls, usage: r.usage, raw: r.raw }
  } catch (err) {
    // El servidor ya clasificó la falla (estado, `Retry-After` y `X-Agent-Error`): se conserva para `errors.ts`.
    if (err instanceof ApiError) throw new ProviderError(err.message, err.status, err.retryAfterMs, err.code)
    throw new ProviderError(err instanceof Error ? err.message : String(err), 0, 0, 'network')
  }
}

async function openaiCompatible(cfg: ProviderConfig, system: string, messages: ChatMessage[], tools: ToolDef[], signal?: AbortSignal): Promise<ModelReply> {
  const base = (cfg.baseUrl?.trim() || OPENAI_BASE[cfg.provider] || '').replace(/\/+$/, '')
  if (!base) throw new ProviderError('Set the base URL of the OpenAI-compatible API.', 0, 0, 'provider')
  const msgs: unknown[] = [{ role: 'system', content: system }]
  for (const m of messages) {
    if (m.role === 'user') msgs.push({ role: 'user', content: m.text })
    else if (m.role === 'assistant')
      msgs.push({
        role: 'assistant',
        content: m.text || null,
        ...(m.toolCalls.length ? { tool_calls: m.toolCalls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args) } })) } : {}),
      })
    else {
      const blind = textOnly(cfg)
      for (const r of m.results) {
        const note = blind && r.image ? '\n(The tool also returned a picture of the drawing; this model reads text only, so check the result with the data above.)' : ''
        msgs.push({ role: 'tool', tool_call_id: r.id, content: (r.isError ? `ERROR: ${r.text}` : r.text) + note })
      }
      // Las imágenes no van en mensajes de herramienta: siguen como un mensaje del usuario (si el modelo ve imágenes).
      const imgs = blind ? [] : m.results.filter((r) => r.image)
      if (imgs.length) msgs.push({ role: 'user', content: imgs.map((r) => ({ type: 'image_url', image_url: { url: r.image } })) })
    }
  }
  const json = await post(
    `${base}/chat/completions`,
    { authorization: `Bearer ${cfg.apiKey}`, ...(cfg.provider === 'openrouter' ? { 'x-title': 'Cota' } : {}) },
    { model: cfg.model, messages: msgs, ...(tools.length ? { tools: tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } })) } : {}) },
    signal,
    PROVIDERS[cfg.provider].networkRetries,
  )
  const msg = ((json.choices as Array<{ message: { content?: string | null; tool_calls?: Array<{ id: string; function: { name: string; arguments: string } }> } }>) ?? [])[0]?.message
  const usage = json.usage as { prompt_tokens?: number; completion_tokens?: number } | undefined
  return {
    text: msg?.content ?? '',
    toolCalls: (msg?.tool_calls ?? []).map((c) => ({ id: c.id, name: c.function.name, args: safeJson(c.function.arguments) })),
    usage: { input: usage?.prompt_tokens ?? 0, output: usage?.completion_tokens ?? 0 },
  }
}

const safeJson = (s: string): Record<string, unknown> => {
  try {
    return JSON.parse(s || '{}') as Record<string, unknown>
  } catch {
    return {}
  }
}

/** Firma que Gemini acepta para llamadas de otro modelo (docs de "thought signatures"). */
const FOREIGN_SIGNATURE = 'skip_thought_signature_validator'

/** Gemini acepta un subconjunto de JSON Schema: se quitan las claves que no conoce. */
function geminiSchema(s: unknown): unknown {
  if (Array.isArray(s)) return s.map(geminiSchema)
  if (!s || typeof s !== 'object') return s
  return Object.fromEntries(Object.entries(s).filter(([k]) => k !== 'minItems' && k !== 'maxItems').map(([k, v]) => [k, geminiSchema(v)]))
}

async function gemini(cfg: ProviderConfig, system: string, messages: ChatMessage[], tools: ToolDef[], signal?: AbortSignal): Promise<ModelReply> {
  const contents = messages.map((m) => {
    if (m.role === 'user') return { role: 'user', parts: [{ text: m.text }] }
    if (m.role === 'assistant')
      return {
        role: 'model',
        // La firma vuelve tal cual al modelo que la dio; si la conversación cambió de modelo (cupo agotado, otro
        // proveedor), va la firma comodín que Gemini acepta para historial ajeno.
        parts: [
          ...(m.text ? [{ text: m.text }] : []),
          ...m.toolCalls.map((c) => ({ functionCall: { id: c.id, name: c.name, args: c.args }, thoughtSignature: c.signature && c.signedBy === cfg.model ? c.signature : FOREIGN_SIGNATURE })),
        ],
      }
    return {
      role: 'user',
      parts: m.results.flatMap((r) => [
        { functionResponse: { id: r.id, name: r.name, response: { content: r.isError ? `ERROR: ${r.text}` : r.text } } },
        ...(r.image ? [{ inlineData: { mimeType: picture(r.image).mime, data: picture(r.image).data } }] : []),
      ]),
    }
  })
  const json = await post(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cfg.model)}:generateContent`,
    { 'x-goog-api-key': cfg.apiKey },
    { systemInstruction: { parts: [{ text: system }] }, contents, ...(tools.length ? { tools: [{ functionDeclarations: tools.map((t) => ({ name: t.name, description: t.description, parameters: geminiSchema(t.parameters) })) }] } : {}) },
    signal,
  )
  const parts =
    ((json.candidates as Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean; thoughtSignature?: string; functionCall?: { id?: string; name: string; args?: Record<string, unknown> } }> } }>) ?? [])[0]?.content?.parts ?? []
  const usage = json.usageMetadata as { promptTokenCount?: number; candidatesTokenCount?: number } | undefined
  let k = 0
  return {
    text: parts.filter((p) => p.text && !p.thought).map((p) => p.text).join('\n'),
    toolCalls: parts
      .filter((p) => p.functionCall)
      .map((p) => ({ id: p.functionCall!.id ?? `call_${Date.now()}_${k++}`, name: p.functionCall!.name, args: p.functionCall!.args ?? {}, ...(p.thoughtSignature ? { signature: p.thoughtSignature, signedBy: cfg.model } : {}) })),
    usage: { input: usage?.promptTokenCount ?? 0, output: usage?.candidatesTokenCount ?? 0 },
  }
}
