import { callModel, type ChatMessage, type ProviderConfig, type ToolCall, type ToolResultMsg } from './providers'
import { AGENT_TOOLS, DELEGATE, modelPart, runTool, toolScript, type AgentHost, type ToolDef, type ToolResult } from './tools'
import { SYSTEM_PROMPT } from './systemPrompt'
import { checkEntities, type GeometryWarning } from './checks'
import { validateArgs } from './validate'
import { classifyError, loopError, type AgentError } from './errors'
import { scriptPolicy } from './policy'
import { sceneProposal, type Proposal } from './sceneTools'
import type { Scheduler } from './scheduler'
import type { SubagentRunner, SubEvent } from './subagents'

/** Modos de aplicación: el agente ejecuta solo, o cada lote de comandos se aprueba antes (como los permisos de Claude Code). */
export type ApplyMode = 'auto' | 'ask'

export type AgentEvent =
  | { kind: 'assistant'; text: string }
  | { kind: 'tool'; name: string; args: Record<string, unknown>; result: string; isError?: boolean }
  | { kind: 'usage'; input: number; output: number }
  /** Advertencias de la geometría: de un lote (`batch`) o de todo lo tocado, al cerrar el turno (`turn`). */
  | { kind: 'check'; scope: 'batch' | 'turn'; warnings: GeometryWarning[] }
  /** Lo que pasa en el hilo del sub-agente `n`: su inicio, cada evento suyo y su fin. */
  | { kind: 'sub'; n: number; event: SubEvent }

export interface TurnOptions {
  cfg: ProviderConfig
  host: AgentHost
  mode: ApplyMode
  /**
   * Pide aprobación de un lote (modo `ask`); false = rechazado. `from`: el sub-agente que lo pide.
   * `what`: no es un lote de comandos sino un cambio de la escena o una imagen final, y `script` lo describe.
   */
  approve: (script: string, from?: string, what?: Proposal) => Promise<boolean>
  onEvent?: (e: AgentEvent) => void
  signal?: AbortSignal
  /** Máximo de llamadas al modelo por turno: al llegar, el turno se pausa (`max_steps`) y se puede continuar. */
  maxSteps?: number
  /** System prompt y herramientas del turno (un sub-agente tiene los suyos); sin ellos, los del agente principal. */
  system?: string
  tools?: ToolDef[]
  /** Sub-agentes: con ellos el modelo tiene `delegate`. Un sub-agente no los tiene (profundidad 1). */
  subagents?: SubagentRunner
  /** Cola que ordena las herramientas y las aprobaciones de los agentes del turno (`scheduler.ts`). */
  scheduler?: Scheduler
}

/** Llamadas al modelo por turno antes de pausar. */
export const MAX_STEPS = 30
/** Veces que la misma herramienta con los mismos argumentos puede fallar en un turno antes de cortarlo (`loop`). */
export const LOOP_FAILURES = 3

/** Lo que devuelve un turno. */
export interface TurnResult {
  /** La conversación completa (la que se guarda). */
  messages: ChatMessage[]
  /** Tokens de la última llamada (contexto). */
  context: number
  /** Por qué terminó antes de tiempo (clase, mensaje y acción, `errors.ts`); sin él, el modelo terminó de responder. */
  error?: AgentError
  /** Objetos creados o cambiados en el turno (los que siguen existiendo y los que se deshicieron después). */
  touched: string[]
  /** Chequeo de todo lo tocado que sigue en el dibujo, al cerrar el turno (lo usa la tarjeta del turno). */
  warnings: GeometryWarning[]
}

export const REJECTED = 'The user rejected this script. Do not run it again; ask what to change.'
export const REJECTED_CHANGE = 'The user rejected this. Do not repeat it; ask what to change.'
const STOPPED = 'Stopped by the user.'
const NO_DELEGATE = 'delegate is not available here: sub-agents cannot delegate. Do this part yourself.'

/** ¿El lote necesita el OK del usuario? En *Ask* siempre; en *Auto*, si tiene un comando sensible (`policy.ts`). */
export const needsApproval = (script: string, mode: TurnOptions['mode'], host: AgentHost): boolean =>
  mode === 'ask' || scriptPolicy(script, host.commands()).approve.length > 0

/**
 * Pide el OK de una llamada si le hace falta: los lotes de comandos según `needsApproval`; los cambios de la escena, en
 * *Ask*; una imagen final, siempre. Devuelve qué responderle al modelo si la persona dijo que no.
 */
export async function askFirst(name: string, args: Record<string, unknown>, mode: ApplyMode, host: AgentHost, approve: (text: string, what?: Proposal) => Promise<boolean>): Promise<string | null> {
  // `run_commands` y `set_params` cambian el dibujo por comandos.
  const script = toolScript(name, args, host.doc)
  if (script !== null) return !needsApproval(script, mode, host) || (await approve(script)) ? null : REJECTED
  // Con argumentos que no sirven no se pregunta: el error vuelve solo.
  const def = AGENT_TOOLS.find((t) => t.name === name)
  const what = def && !validateArgs(def.parameters, args).length ? sceneProposal(name, args) : null
  if (!what || (mode !== 'ask' && !what.always)) return null
  return (await approve(what.text, what)) ? null : REJECTED_CHANGE
}

/**
 * Una llamada a herramienta: detenido, rechazado por el usuario (en *Ask*, o con un comando sensible también en *Auto*),
 * o su resultado (un error de la herramienta es texto).
 */
async function execTool(c: ToolCall, o: TurnOptions): Promise<ToolResult> {
  // `delegate` no entra en la cola: lo que hace el sub-agente sí, herramienta por herramienta.
  if (c.name === DELEGATE) return o.subagents ? o.subagents.run(c, o) : { text: NO_DELEGATE, isError: true }
  if (o.tools && !o.tools.some((t) => t.name === c.name)) return { text: `The tool ${c.name} is not available to you.`, isError: true }
  const work = async (): Promise<ToolResult> => {
    if (o.signal?.aborted) return { text: STOPPED, isError: true }
    const no = await askFirst(c.name, c.args, o.mode, o.host, (text, what) => (what ? o.approve(text, undefined, what) : o.approve(text)))
    if (no) return { text: no, isError: true }
    if (o.signal?.aborted) return { text: STOPPED, isError: true }
    try {
      return await runTool(o.host, c.name, c.args, o.signal)
    } catch (err) {
      return { text: `Tool error: ${(err as Error).message}`, isError: true }
    }
  }
  return o.scheduler ? o.scheduler.run(work) : work()
}

/** Lo que se acumula en un turno: objetos tocados y fallas por llamada (herramienta + argumentos). */
interface TurnState {
  touched: Set<string>
  failures: Map<string, number>
}

/** Clave de una llamada: herramienta y argumentos con las claves ordenadas (el mismo pedido, escrito igual o no). */
const callKey = (c: ToolCall): string => `${c.name} ${JSON.stringify(c.args, (_k, v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) : v))}`

/**
 * Corre las herramientas que pidió el modelo, en orden. Devuelve los resultados y, si una misma llamada ya falló
 * `LOOP_FAILURES` veces en el turno, su nombre (el ciclo corta: `loop`). Ni los rechazos del usuario ni lo detenido
 * cuentan como fallas.
 */
async function runToolCalls(calls: ToolCall[], o: TurnOptions, st: TurnState): Promise<{ results: ToolResultMsg[]; looped?: string }> {
  const results: ToolResultMsg[] = []
  let looped: string | undefined
  // Los `delegate` de una respuesta arrancan juntos (sub-agentes en paralelo); los resultados vuelven en orden.
  const started = new Map(o.subagents ? calls.filter((c) => c.name === DELEGATE).map((c) => [c, execTool(c, o)] as const) : [])
  for (const c of calls) {
    const res = await (started.get(c) ?? execTool(c, o))
    for (const id of res.touched ?? []) st.touched.add(id)
    o.onEvent?.({ kind: 'tool', name: c.name, args: c.args, result: res.text, isError: res.isError })
    if (res.warnings?.length) o.onEvent?.({ kind: 'check', scope: 'batch', warnings: res.warnings })
    results.push({ id: c.id, name: c.name, ...modelPart(res) })
    if (res.isError && ![REJECTED, REJECTED_CHANGE, STOPPED].includes(res.text)) {
      const k = callKey(c)
      const n = (st.failures.get(k) ?? 0) + 1
      st.failures.set(k, n)
      if (n >= LOOP_FAILURES) looped ??= c.name
    }
  }
  return { results, ...(looped ? { looped } : {}) }
}

/**
 * Un turno del agente: el pedido del usuario y las vueltas modelo → herramientas hasta que el modelo responde sin
 * pedir más. Con `userText` null retoma la conversación tal como quedó (Continue, tras una pausa o un error). Al
 * cerrar (también con error o detenido) chequea la geometría de todo lo que tocó.
 */
export async function runAgentTurn(history: ChatMessage[], userText: string | null, o: TurnOptions): Promise<TurnResult> {
  const messages: ChatMessage[] = userText === null ? [...history] : [...history, { role: 'user', text: userText }]
  const st: TurnState = { touched: new Set(), failures: new Map() }
  let context = 0
  const end = (error?: AgentError): TurnResult => {
    const warnings = checkEntities(o.host.doc, st.touched)
    if (warnings.length) o.onEvent?.({ kind: 'check', scope: 'turn', warnings })
    return { messages, context, touched: [...st.touched], warnings, ...(error ? { error } : {}) }
  }
  const max = o.maxSteps ?? MAX_STEPS
  const tools = [...(o.tools ?? AGENT_TOOLS), ...(o.subagents ? [o.subagents.tool] : [])]
  const system = (o.system ?? SYSTEM_PROMPT) + (o.subagents?.prompt ?? '')
  for (let step = 0; step < max; step++) {
    if (o.signal?.aborted) return end(loopError('aborted'))
    let r: Awaited<ReturnType<typeof callModel>>
    try {
      r = await callModel(o.cfg, system, messages, tools, o.signal)
    } catch (err) {
      // El turno se corta (cupo agotado, red…) pero lo hecho queda en la conversación: con otro modelo o más tarde,
      // Continue retoma desde acá.
      return end(classifyError(err))
    }
    context = r.usage.input + r.usage.output
    o.onEvent?.({ kind: 'usage', input: r.usage.input, output: r.usage.output })
    // Una respuesta vacía no se guarda (varias API rechazan un mensaje del asistente sin contenido): se puede reintentar.
    if (!r.text.trim() && !r.toolCalls.length) return end(loopError('empty'))
    messages.push({ role: 'assistant', text: r.text, toolCalls: r.toolCalls, ...(r.raw !== undefined ? { raw: r.raw } : {}) })
    if (r.text) o.onEvent?.({ kind: 'assistant', text: r.text })
    if (!r.toolCalls.length) return end()
    const { results, looped } = await runToolCalls(r.toolCalls, o, st)
    messages.push({ role: 'tool', results })
    if (looped) return end(loopError('loop', looped))
  }
  return end(o.signal?.aborted ? loopError('aborted') : loopError('max_steps', String(max)))
}

const COMPACT_PROMPT =
  'Summarize this CAD modeling conversation so it can continue from the summary alone: what the user wants, what was built (object ids, positions, sizes, layers), decisions taken, problems found and what is left. Be concise and exact; no greetings.'

/** COMPACT: reemplaza la conversación por un resumen hecho por el mismo modelo (libera contexto). */
export async function compactConversation(messages: ChatMessage[], cfg: ProviderConfig, signal?: AbortSignal): Promise<ChatMessage[]> {
  if (!messages.length) return messages
  const transcript = messages
    .map((m) => (m.role === 'user' ? `USER: ${m.text}` : m.role === 'assistant' ? `AGENT: ${m.text}${m.toolCalls.map((c) => `\n[${c.name} ${JSON.stringify(c.args)}]`).join('')}` : m.results.map((r) => `[result ${r.name}] ${r.text.slice(0, 1500)}`).join('\n')))
    .join('\n')
  const r = await callModel(cfg, COMPACT_PROMPT, [{ role: 'user', text: transcript }], [], signal)
  return [
    { role: 'user', text: `Summary of our conversation so far (the drawing keeps everything that was built):\n${r.text}` },
    { role: 'assistant', text: 'Understood. I will continue from this summary.', toolCalls: [] },
  ]
}
