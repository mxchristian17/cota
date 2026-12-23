import { runAgentTurn, type AgentEvent, type TurnOptions } from './loop'
import { AGENT_TOOLS, BAD_ARGS_HEAD, DELEGATE, WARNINGS_HEAD, type AgentHost, type ToolDef, type ToolResult } from './tools'
import type { ProviderConfig, ProviderId, ToolCall } from './providers'
import { SYSTEM_PROMPT } from './systemPrompt'
import { makeBoxes, MAX_BOXES, memoryContext, type BoxInput, type ContextBox } from './context'
import { validateArgs } from './validate'
import { warningLines } from './checks'

/**
 * Sub-agentes: `delegate({task, profile?, boxes?, tools?})` le pasa una parte del trabajo a otro
 * agente con su propia conversación y, con `profile`, su propio modelo. Hasta 3 a la vez (los `delegate` de una misma
 * respuesta corren en paralelo), profundidad 1 (un sub-agente no delega), con tope de pasos y de tokens; vuelve su
 * resumen y los ids de lo que creó o cambió. Todo pasa dentro del turno del agente principal: la cola de `scheduler.ts`
 * ordena las herramientas y las aprobaciones, Stop corta a todos y «Undo turn» deshace también lo de los sub-agentes.
 */

/** Sub-agentes que corren a la vez. */
export const MAX_SUBAGENTS = 3
/** Perfiles de modelo (en el navegador y en el servidor). */
export const MAX_PROFILES = 3
/** Llamadas al modelo de un sub-agente antes de cortarlo. */
export const SUBAGENT_MAX_STEPS = 12
/** Tokens (entrada + salida, sumados en todas sus llamadas) de un sub-agente antes de cortarlo. */
export const SUBAGENT_MAX_TOKENS = 150_000
/** Herramientas que un sub-agente nunca tiene: delegar (profundidad 1) y deshacer (la pila es la de todos). */
export const SUBAGENT_DENIED: readonly string[] = [DELEGATE, 'undo', 'render_image']

/** Un perfil de modelo del navegador: la key es la guardada para su proveedor. */
export interface ModelProfile {
  name: string
  provider: ProviderId
  model: string
  baseUrl?: string
}

/** El modelo de un perfil para un sub-agente, o por qué no se puede usar. */
export type ProfileResolution = { cfg: ProviderConfig; label: string } | { error: string }

export interface SubagentSetup {
  /** Config de un perfil (sin nombre: el modelo del agente principal). */
  resolve: (profile?: string) => Promise<ProfileResolution> | ProfileResolution
  /** Nombres de los perfiles (los acepta `delegate`). */
  profiles: readonly string[]
  maxSteps?: number
  maxTokens?: number
}

/** Lo que el ciclo necesita para ofrecer `delegate`: la herramienta, lo que suma al system prompt y cómo correrla. */
export interface SubagentRunner {
  tool: ToolDef
  prompt: string
  run(call: ToolCall, parent: TurnOptions): Promise<ToolResult>
}

/** Lo que pasa en el hilo de un sub-agente: su inicio, sus eventos y su fin. */
export type SubEvent = { kind: 'start'; label: string; task: string } | { kind: 'end'; ok: boolean; text: string } | AgentEvent

/** Herramientas que se le pueden dar a un sub-agente. */
export const SUBAGENT_TOOLS: readonly string[] = AGENT_TOOLS.map((t) => t.name).filter((n) => !SUBAGENT_DENIED.includes(n))

const vec = { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 }

export function delegateTool(profiles: readonly string[]): ToolDef {
  return {
    name: DELEGATE,
    description:
      'Hand a self-contained part of the work to a sub-agent with its own conversation. Several delegate calls in one answer run in parallel (at most 3). It cannot delegate, undo or see this conversation. Returns its summary and the ids it created or changed.',
    parameters: {
      type: 'object',
      properties: {
        task: { type: 'string', description: 'The job, with every size, position and layer it needs.' },
        ...(profiles.length ? { profile: { type: 'string', enum: [...profiles], description: 'Model profile (default: your model).' } } : {}),
        boxes: { type: 'array', maxItems: MAX_BOXES, items: { type: 'object', properties: { min: vec, max: vec, name: { type: 'string' } }, required: ['min', 'max'] }, description: 'Its context boxes (default: yours).' },
        tools: { type: 'array', items: { type: 'string', enum: [...SUBAGENT_TOOLS] }, description: 'Only these tools.' },
      },
      required: ['task'],
    },
  }
}

/** Lo que suma al system prompt del agente principal cuando puede delegar. */
export const DELEGATE_PROMPT =
  '\n\nSub-agents: use delegate only for independent parts (separate parts of an assembly, a check of another area); do small jobs yourself. Give each task every size and position. Check the ids it returns before you finish.'

/** Lo que suma al system prompt de un sub-agente. */
export const SUBAGENT_PROMPT =
  '\n\nYou are a sub-agent: the main agent gave you one task and only reads your last answer; the user does not see you. Do only that task. You cannot delegate, undo or ask questions: fix mistakes with commands. End with a few lines: what you built or found, with object ids and sizes, and anything left undone.'

/** Comienzo del primer mensaje de un sub-agente; sigue su tarea (el replay de la eval reconoce así cada hilo). */
export const SUBAGENT_TASK = 'Task from the main agent:\n'

const STOPPED = 'Stopped by the user.'
const MAX_SUMMARY = 1500
const MAX_IDS = 40

/** Herramientas del sub-agente: las pedidas (o todas las permitidas). */
function toolsFor(only: readonly string[] | undefined): ToolDef[] {
  const names = new Set(only?.length ? only : SUBAGENT_TOOLS)
  return AGENT_TOOLS.filter((t) => names.has(t.name) && !SUBAGENT_DENIED.includes(t.name))
}

/** El AgentHost del sub-agente: el mismo dibujo, con sus propias cajas de contexto (las del usuario no cambian). */
function subHost(parent: AgentHost, boxes: ContextBox[]): AgentHost {
  return {
    get doc() {
      return parent.doc
    },
    runScript: (t, o) => parent.runScript(t, o),
    select: (ids) => parent.select(ids),
    setProperties: (ids, p) => parent.setProperties(ids, p),
    undo: (k) => parent.undo(k),
    commands: () => parent.commands(),
    ucsName: () => parent.ucsName(),
    ...(parent.captureView ? { captureView: (f) => parent.captureView!(f) } : {}),
    ...(parent.editRender ? { editRender: (l, k, f) => parent.editRender!(l, k, f) } : {}),
    ...(parent.environment ? { environment: (s) => parent.environment!(s) } : {}),
    ...(parent.renderPreview ? { renderPreview: (a, s) => parent.renderPreview!(a, s) } : {}),
    ...(parent.locked ? { locked: () => parent.locked!() } : {}),
    context: memoryContext(boxes),
  }
}

/** Último texto del sub-agente (su resumen). */
function lastText(messages: { role: string; text?: string }[]): string {
  const m = [...messages].reverse().find((x) => x.role === 'assistant' && x.text?.trim())
  const t = m?.text?.trim() ?? ''
  return t.length > MAX_SUMMARY ? `${t.slice(0, MAX_SUMMARY)}…` : t
}

interface DelegateArgs {
  task: string
  profile?: string
  boxes?: BoxInput[]
  tools?: string[]
}

/**
 * Los sub-agentes de un turno (se arma uno por turno: numera los hilos y cuenta los que corren). Sin perfiles igual
 * se puede delegar al mismo modelo; quien llama decide si ofrece la herramienta.
 */
export function createSubagents(setup: SubagentSetup): SubagentRunner {
  const tool = delegateTool(setup.profiles)
  const maxSteps = setup.maxSteps ?? SUBAGENT_MAX_STEPS
  const maxTokens = setup.maxTokens ?? SUBAGENT_MAX_TOKENS
  let active = 0
  let count = 0
  return {
    tool,
    prompt: DELEGATE_PROMPT,
    async run(call, parent) {
      if (parent.signal?.aborted) return { text: STOPPED, isError: true }
      const problems = validateArgs(tool.parameters, call.args)
      if (problems.length) return { text: `${BAD_ARGS_HEAD} ${DELEGATE}: ${problems.join('; ')}. Call it again with arguments that match its schema.`, isError: true }
      const a = call.args as unknown as DelegateArgs
      if (!a.task.trim()) return { text: 'Give the sub-agent a task.', isError: true }
      const boxes = a.boxes?.length ? makeBoxes(a.boxes) : [...(parent.host.context?.boxes() ?? [])]
      if (typeof boxes === 'string') return { text: boxes, isError: true }
      // Se cuenta antes de cualquier espera: los `delegate` de una respuesta arrancan juntos.
      if (active >= MAX_SUBAGENTS) return { text: `At most ${MAX_SUBAGENTS} sub-agents run at a time: delegate this part when one of them finishes.`, isError: true }
      active++
      const n = ++count
      try {
        return await runOne(n, a, boxes, parent)
      } finally {
        active--
      }
    },
  }

  async function runOne(n: number, a: DelegateArgs, boxes: ContextBox[], parent: TurnOptions): Promise<ToolResult> {
    const model = await setup.resolve(a.profile)
    if ('error' in model) return { text: model.error, isError: true }
    const label = `Sub-agent ${n} · ${model.label}`
    const emit = (event: SubEvent) => parent.onEvent?.({ kind: 'sub', n, event })
    emit({ kind: 'start', label, task: a.task })
    // Stop del usuario corta también al sub-agente; el tope de tokens, sólo a él.
    const own = new AbortController()
    const stop = () => own.abort()
    parent.signal?.addEventListener('abort', stop)
    let [steps, tokens, capped] = [0, 0, false]
    const onEvent = (e: AgentEvent) => {
      if (e.kind === 'usage') {
        steps++
        tokens += e.input + e.output
        if (tokens >= maxTokens && !capped) {
          capped = true
          own.abort()
        }
      }
      emit(e)
    }
    try {
      const turn = await runAgentTurn([], `${SUBAGENT_TASK}${a.task.trim()}`, {
        cfg: model.cfg,
        host: subHost(parent.host, boxes),
        mode: parent.mode,
        approve: (script, _from, what) => (what ? parent.approve(script, label, what) : parent.approve(script, label)),
        onEvent,
        signal: own.signal,
        maxSteps,
        system: SYSTEM_PROMPT + SUBAGENT_PROMPT,
        tools: toolsFor(a.tools),
        ...(parent.scheduler ? { scheduler: parent.scheduler } : {}),
      })
      const ids = turn.touched.filter((id) => parent.host.doc.getEntity(id))
      const why = capped ? `stopped at its cap of ${maxTokens.toLocaleString('en-US')} tokens` : turn.error ? `stopped: ${turn.error.message}` : 'finished'
      const lines = [
        `${label} ${why} (${steps} model call(s), ${tokens.toLocaleString('en-US')} tokens).`,
        lastText(turn.messages) || '(no summary)',
        ids.length ? `Created or changed (${ids.length}): ${ids.slice(0, MAX_IDS).join(', ')}${ids.length > MAX_IDS ? ', …' : ''}` : 'Nothing created or changed.',
        ...(turn.warnings.length ? [WARNINGS_HEAD, ...warningLines(turn.warnings, 10)] : []),
      ]
      const ok = !capped && !turn.error
      emit({ kind: 'end', ok, text: lines[0] })
      // Lo que tocó cuenta en el turno principal (su tarjeta, el resaltado y el chequeo final).
      return { text: lines.join('\n'), isError: !ok, touched: turn.touched }
    } finally {
      parent.signal?.removeEventListener('abort', stop)
    }
  }
}
