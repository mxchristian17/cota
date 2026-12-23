import { runAgentTurn, type AgentEvent } from '../loop'
import { createSubagents } from '../subagents'
import { createScheduler } from '../scheduler'
import type { AgentError, AgentErrorClass } from '../errors'
import type { ProviderConfig } from '../providers'
import type { AgentHost } from '../tools'
import { approxTokens, memoryContext } from '../context'
import { makeEngine } from '../../test/engineHarness'
import { solidViewHooks } from '../../test/solidViews'
import { parseScript } from '../../core/commands/script'
import type { DocumentModel } from '../../core/document/DocumentModel'
import type { DocumentData } from '../../core/document/types'
import { runChecks, type Check, type CheckResult, type ToolTrace, type UndoReport } from './assert'
import type { CaseSeed, EvalCase } from './cases/types'

/**
 * Harness de la evaluación del agente: corre un caso con el ciclo real (`runAgentTurn`) sobre el motor de
 * comandos de los tests (`makeEngine`, sin navegador ni WebGL) y evalúa sus verificaciones. El modelo lo pone quien
 * llama: en CI, un cassette (`replayProvider.ts`).
 */

export type Engine = ReturnType<typeof makeEngine>

/** De dónde salen las respuestas del modelo. */
export interface ModelSource {
  cfg: ProviderConfig
  /** `fetch` que contesta por el proveedor (replay); sin él se usa la red. */
  fetch?: typeof fetch
  /** Por qué la conversación se apartó de lo grabado (replay). */
  divergence?: () => string | null
}

export interface HarnessOptions {
  /** Lee un `.cota` de `examples/` para las semillas que lo piden (sólo cota trae los ejemplos). */
  loadExample?: (name: string) => DocumentData | null
}

/** `diverged`: el replay ya no sigue lo grabado (la app cambió); `error`: el proveedor o la semilla fallaron. */
export type EvalStatus = 'passed' | 'failed' | 'diverged' | 'error'

export interface EvalOutcome {
  id: string
  status: EvalStatus
  checks: CheckResult[]
  /** Llamadas al modelo y tokens (entrada = contexto de cada llamada, sumado). */
  calls: number
  tokens: { input: number; output: number }
  tools: ToolTrace[]
  durationMs: number
  /** Último texto del asistente. */
  reply: string
  /** Divergencia, error o verificaciones que fallaron. */
  detail?: string
}

/** Todo caso termina verificando que deshacer el turno vuelve a la semilla. */
const UNDO_CHECK: Check = { kind: 'undo' }

function setOrClear(e: object, key: string, value: unknown, clear: boolean): void {
  const o = e as Record<string, unknown>
  if (clear) delete o[key]
  else o[key] = value
}

/** AgentHost sobre el motor de tests, con la pila de deshacer de la app: un paso por lote que cambia el dibujo. */
export function evalHost(h: Engine): { host: AgentHost; undoAll: (seed: DocumentData) => UndoReport } {
  const stack: DocumentData[] = []
  let batches = 0
  const record = (before: DocumentData, rev: number): void => {
    if (h.doc.revision === rev) return
    stack.push(before)
    batches++
  }
  const host: AgentHost = {
    doc: h.doc,
    async runScript(text, opts) {
      if (h.engine.isBusy()) h.engine.cancel()
      const [before, rev] = [h.doc.toJSON(), h.doc.revision]
      try {
        return await h.engine.runScript(parseScript(text), { finish: 'cancel', guard: opts?.guard })
      } finally {
        record(before, rev)
      }
    },
    select: (ids) => h.setSelection(ids),
    setProperties(ids, p) {
      const list = ids.map((id) => h.doc.getEntity(id)).filter((e) => !!e)
      if (!list.length) return 0
      const [before, rev] = [h.doc.toJSON(), h.doc.revision]
      const layer = p.layer ? h.doc.layers.find((l) => l.name.toLowerCase() === p.layer!.toLowerCase())?.id : undefined
      for (const e of list) {
        if (layer) e.layer = layer
        // Como el panel de propiedades: BYLAYER (o un grosor negativo) quita el valor propio del objeto.
        if (p.color !== undefined) setOrClear(e, 'color', p.color, p.color.toUpperCase() === 'BYLAYER')
        if (p.linetype !== undefined) setOrClear(e, 'lineType', p.linetype, p.linetype.toUpperCase() === 'BYLAYER')
        if (p.lineweight !== undefined) setOrClear(e, 'lineWeight', p.lineweight, p.lineweight < 0)
      }
      h.doc.touch()
      record(before, rev)
      return list.length
    },
    editRender(_label, _kind, fn) {
      const [before, rev] = [h.doc.toJSON(), h.doc.revision]
      fn(h.doc)
      record(before, rev)
    },
    undo(k) {
      for (let i = 0; i < k && stack.length; i++) {
        h.doc.load(stack.pop()!)
        batches--
      }
    },
    commands: () => h.engine.getCommands(),
    ucsName: () => h.ucsName(),
    // Cajas de contexto en memoria: duran lo que el caso.
    context: memoryContext(),
    // Sin captureView: no hay WebGL, `capture_view` devuelve una nota.
  }
  const undoAll = (seed: DocumentData): UndoReport => {
    const steps = stack.length
    while (stack.length) h.doc.load(stack.pop()!)
    return { steps, batches, restoresSeed: JSON.stringify(h.doc.toJSON()) === JSON.stringify(seed) }
  }
  return { host, undoAll }
}

/** Arma el dibujo inicial del caso: el ejemplo (si lo pide) y el script encima. */
export async function plantSeed(h: Engine, seed: CaseSeed | undefined, opts: HarnessOptions): Promise<void> {
  if (seed?.example) {
    const data = opts.loadExample?.(seed.example)
    if (!data) throw new Error(`seed example ${seed.example} is not available`)
    h.doc.load(data)
  }
  seed?.build?.(h.doc)
  if (!seed?.script) return
  const r = await h.engine.runScript(parseScript(seed.script), { finish: 'cancel' })
  if (!r.ok) throw new Error(`seed script stopped at input ${(r.failedAt ?? 0) + 1}: ${r.error ?? 'rejected'}`)
}

/** Usa `f` como `fetch` global mientras dura el turno; devuelve cómo restaurar el original. */
function useFetch(f: typeof fetch | undefined): () => void {
  if (!f) return () => undefined
  const original = globalThis.fetch
  globalThis.fetch = f
  return () => {
    globalThis.fetch = original
  }
}

interface TurnLog {
  tools: ToolTrace[]
  texts: string[]
  calls: number
  tokens: { input: number; output: number }
}

function turnLog(): { log: TurnLog; onEvent: (e: AgentEvent) => void } {
  const log: TurnLog = { tools: [], texts: [], calls: 0, tokens: { input: 0, output: 0 } }
  const onEvent = (e: AgentEvent): void => {
    // Lo de los sub-agentes cuenta en el turno: sus llamadas, tokens y herramientas; no su texto.
    if (e.kind === 'sub') {
      if (e.event.kind === 'usage' || e.event.kind === 'tool') onEvent(e.event)
      return
    }
    if (e.kind === 'usage') {
      log.calls++
      log.tokens.input += e.input
      log.tokens.output += e.output
    } else if (e.kind === 'assistant') log.texts.push(e.text)
    else if (e.kind === 'tool') log.tools.push({ name: e.name, args: e.args, isError: !!e.isError, tokens: approxTokens(e.result) })
  }
  return { log, onEvent }
}

/**
 * Del corte del turno sólo es `error` lo del proveedor (key, cupo, red, contexto…). El tope de pasos y el bucle son
 * del agente: el caso falla. Una respuesta vacía al final no corta nada: deciden las verificaciones.
 */
const AGENT_SIDE: ReadonlySet<AgentErrorClass> = new Set(['max_steps', 'loop', 'empty'])

function verdict(c: EvalCase, checks: CheckResult[], diverged: string | null, error: AgentError | undefined): { status: EvalStatus; detail?: string } {
  if (diverged) return { status: 'diverged', detail: diverged }
  if (error && !AGENT_SIDE.has(error.cls)) return { status: 'error', detail: error.message }
  if (error?.cls === 'max_steps') return { status: 'failed', detail: `the agent was still working after ${c.budget} model calls` }
  if (error?.cls === 'loop') return { status: 'failed', detail: error.message }
  const failed = checks.filter((r) => !r.pass)
  return failed.length ? { status: 'failed', detail: failed.map((r) => `${r.check.kind}: ${r.detail}`).join(' | ') } : { status: 'passed' }
}

/** Corre un caso: semilla, un turno del agente con el pedido y las verificaciones. */
export async function runEvalCase(c: EvalCase, source: ModelSource, opts: HarnessOptions = {}): Promise<EvalOutcome> {
  const started = Date.now()
  let doc: DocumentModel | null = null
  const h = makeEngine(solidViewHooks(() => doc!))
  doc = h.doc
  const { log, onEvent } = turnLog()
  const outcome = (status: EvalStatus, checks: CheckResult[], detail?: string): EvalOutcome => ({
    id: c.id,
    status,
    checks,
    calls: log.calls,
    tokens: log.tokens,
    tools: log.tools,
    durationMs: Date.now() - started,
    reply: log.texts.at(-1) ?? '',
    ...(detail ? { detail } : {}),
  })
  try {
    await plantSeed(h, c.seed, opts)
  } catch (err) {
    return outcome('error', [], (err as Error).message)
  }
  const seed = h.doc.toJSON()
  const { host, undoAll } = evalHost(h)
  const restore = useFetch(source.fetch)
  let turn: Awaited<ReturnType<typeof runAgentTurn>>
  try {
    // Con perfiles hay `delegate`: los sub-agentes usan el mismo modelo, cada uno su hilo del cassette.
    const subagents = c.profiles ? { subagents: createSubagents({ profiles: c.profiles, resolve: (p?: string) => ({ cfg: source.cfg, label: p ?? source.cfg.model }) }), scheduler: createScheduler() } : {}
    turn = await runAgentTurn([], c.prompt, { cfg: source.cfg, host, mode: 'auto', approve: async () => true, onEvent, maxSteps: c.budget, ...subagents })
  } finally {
    restore()
  }
  const checks = runChecks([...c.checks, UNDO_CHECK], { doc: h.doc, seed, tools: log.tools, reply: log.texts.join('\n'), undoAll: () => undoAll(seed), turnTokens: log.tokens.input + log.tokens.output })
  const v = verdict(c, checks, source.divergence?.() ?? null, turn.error)
  return outcome(v.status, checks, v.detail)
}
