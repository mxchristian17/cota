import { ProviderError } from './providers'

/**
 * Taxonomía de errores del agente: cada falla del turno cae en una clase con un mensaje claro y una acción concreta
 * para el usuario. Las de la API vienen de `ProviderError` (estado HTTP, espera pedida, código del servidor); las del
 * ciclo (`bad_args`, `empty`, `max_steps`, `loop`, `aborted`) las arma `loop.ts`.
 */
export type AgentErrorClass = 'auth' | 'limit' | 'quota' | 'context_overflow' | 'network' | 'provider' | 'bad_args' | 'empty' | 'max_steps' | 'loop' | 'aborted'

export const ERROR_CLASSES: readonly AgentErrorClass[] = ['auth', 'limit', 'quota', 'context_overflow', 'network', 'provider', 'bad_args', 'empty', 'max_steps', 'loop', 'aborted']

/** Qué ofrece el panel junto al error: seguir el turno, compactar la conversación o nada (el usuario escribe). */
export type ErrorRemedy = 'continue' | 'compact' | 'settings' | null

export class AgentError extends Error {
  constructor(
    readonly cls: AgentErrorClass,
    message: string,
    /** Qué puede hacer el usuario (una oración). */
    readonly action: string,
    /** Espera sugerida antes de reintentar (cupo agotado), en ms; 0 = sin dato. */
    readonly retryAfterMs = 0,
  ) {
    super(message)
    this.name = 'AgentError'
  }

  /** El botón que acompaña al error en el panel. */
  get remedy(): ErrorRemedy {
    return REMEDY[this.cls]
  }
}

const REMEDY: Record<AgentErrorClass, ErrorRemedy> = {
  auth: 'settings',
  limit: 'continue',
  quota: 'continue',
  context_overflow: 'compact',
  network: 'continue',
  provider: 'continue',
  bad_args: null,
  empty: 'continue',
  max_steps: 'continue',
  loop: null,
  aborted: 'continue',
}

/** Mensajes de los proveedores cuando la conversación no entra en la ventana del modelo. */
const CONTEXT_RE = /context[ _-]?(length|window)|maximum context|too many tokens|prompt is too long|exceeds the maximum number of tokens|input token count|request too large|reduce the length/i

/** "24 s", "3 min", "2 h": la espera en palabras. */
export function waitText(ms: number): string {
  const s = Math.ceil(ms / 1000)
  if (s < 90) return `${s} s`
  if (s < 90 * 60) return `${Math.round(s / 60)} min`
  return `${Math.round(s / 3600)} h`
}

/** El texto del proveedor sin el estado al frente ("401: …") y acotado: nunca vuelve un cuerpo entero. */
const detailOf = (msg: string) => msg.replace(/^\d{3}:\s*/, '').slice(0, 200)

/** Una de las clases del ciclo, con su mensaje y su acción. */
export function loopError(cls: 'bad_args' | 'empty' | 'max_steps' | 'loop' | 'aborted', detail = ''): AgentError {
  switch (cls) {
    case 'bad_args':
      return new AgentError(cls, `The model called a tool with invalid arguments${detail ? `: ${detail}` : ''}.`, 'The agent gets the error and corrects the call; if it keeps failing, rephrase the request.')
    case 'empty':
      return new AgentError(cls, 'The model returned an empty answer.', 'Press Continue to ask again, or switch to another model.')
    case 'max_steps':
      return new AgentError(cls, `Paused after ${detail || 'the maximum number of'} steps.`, 'Press Continue to let the agent go on, or send a new message.')
    case 'loop':
      return new AgentError(cls, `Stopped: the agent repeated the same failing call 3 times${detail ? ` (${detail})` : ''}.`, 'Rephrase the request or fix the drawing, then send again.')
    default:
      return new AgentError('aborted', 'Stopped by the user.', 'Press Continue to resume the turn, or send a new message.')
  }
}

/** Cualquier falla de una llamada al modelo → su clase (lo ya clasificado pasa tal cual). */
export function classifyError(err: unknown): AgentError {
  if (err instanceof AgentError) return err
  const e = err as { name?: string; message?: string } | undefined
  if (e?.name === 'AbortError') return loopError('aborted')
  const msg = String(e?.message ?? err ?? '')
  const pe = err instanceof ProviderError ? err : null
  const status = pe?.status ?? 0
  const code = pe?.code
  if (code === 'auth' || status === 401 || status === 403)
    return new AgentError('auth', 'The provider rejected the API key.', 'Check the key in the agent settings (or get a new one) and send again.')
  if (code === 'context_overflow' || status === 413 || CONTEXT_RE.test(msg))
    return new AgentError('context_overflow', 'The conversation no longer fits in the model’s context.', 'Press Compact to summarize it and continue, or start a new conversation.')
  if (code === 'limit') {
    // Límite de uso propio del servidor: pasos por minuto o presupuesto diario de tokens.
    const after = pe?.retryAfterMs ?? 0
    return new AgentError('limit', detailOf(msg) || 'The agent usage limit of this server was reached.', after ? `Wait ${waitText(after)} and press Continue.` : 'Wait a moment and press Continue.', after)
  }
  if (code === 'quota' || status === 429 || status === 402) {
    const after = pe?.retryAfterMs ?? 0
    return new AgentError('quota', `The provider’s rate limit or quota was reached${after ? ` (it asks to wait ${waitText(after)})` : ''}.`, after ? `Wait ${waitText(after)} and press Continue, or switch to another model.` : 'Wait a moment and press Continue, or switch to another model.', after)
  }
  if (code === 'network' || (pe && status === 0 && code === undefined))
    return new AgentError('network', 'Could not reach the provider (network or CORS).', 'Check the connection; if the provider blocks browsers, use OpenRouter or the server mode.')
  return new AgentError('provider', `The provider returned an error${msg ? `: ${detailOf(msg)}` : '.'}`, 'Press Continue to try again, or switch to another model.')
}
