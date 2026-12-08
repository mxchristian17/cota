import { version } from '../../package.json'
import { warningLines } from './checks'
import { needsApproval, type ApplyMode } from './loop'
import { createScheduler } from './scheduler'
import { AGENT_TOOLS, BAD_ARGS_HEAD, runTool, toolScript, type AgentHost, type ToolDef, type ToolResult } from './tools'
import { validateArgs } from './validate'

/**
 * API de scripting: `window.cota` maneja el dibujo abierto desde un script de la página (la consola, un
 * bookmarklet, una extensión) con el catálogo del agente. Corre como lo que pide el agente externo por el puente MCP:
 * - los argumentos se copian como JSON y se validan contra el esquema de la herramienta antes de hacer nada;
 * - `runTool` aplica la política de comandos (`commandGuard`: los `block` no corren nunca) y, antes, el lote pasa por
 *   el modo de aprobación del agente (`needsApproval`: en *Ask* siempre, en *Auto* sólo los sensibles);
 * - cada llamada que cambia el dibujo es un paso de deshacer, y las de lectura no agregan ninguno;
 * - de a una llamada por vez (cola), y ninguna mientras corre un turno del agente o espera una aprobación;
 * - no ve ni cambia las cajas de contexto ni la conversación del agente, y lo que devuelve no lleva keys.
 */
export const SCRIPTING_API_VERSION = 1

/** Las cajas de contexto son de la conversación del agente: un script ve y trabaja sobre todo el dibujo. */
const NOT_FOR_SCRIPTS = new Set(['set_context_boxes'])

/** Catálogo de `window.cota`: el del agente, sin lo que es de su conversación. */
export const SCRIPT_TOOLS: readonly ToolDef[] = AGENT_TOOLS.filter((t) => !NOT_FOR_SCRIPTS.has(t.name))

/** Lo que devuelve cada llamada (datos planos, nunca referencias al dibujo ni al panel). */
export interface ScriptCallResult {
  ok: boolean
  /** El mismo texto que recibe el agente. */
  text: string
  /** Objetos que la llamada creó o cambió; en `query`, los que listó. */
  ids: string[]
  /** Advertencias de la geometría de lo creado o cambiado, una por línea. */
  warnings: string[]
  /** PNG de la vista (data URL), sólo en `capture_view`. */
  image?: string
}

export type ScriptEvent =
  | { type: 'call'; tool: string; ok: boolean; ids: string[] }
  | { type: 'change'; revision: number }
  | { type: 'selection'; ids: string[] }

export type ScriptEventName = ScriptEvent['type']
export type ScriptListener = (e: ScriptEvent) => void

const EVENTS: readonly ScriptEventName[] = ['call', 'change', 'selection']

/** Lo que la API necesita de la app (el navegador lo arma en `agentStore`; los tests, sobre el motor). */
export interface ScriptingDeps {
  /** El dibujo abierto, sin cajas de contexto. */
  host(): AgentHost
  /** Modo de aprobación del agente (*Ask* o *Auto*). */
  mode(): ApplyMode
  /** Pide el OK del usuario para un lote (la tarjeta del panel del agente). */
  approve(script: string): Promise<boolean>
  /** Por qué no puede correr ahora (un turno del agente, una aprobación pendiente) o null. */
  busy(): string | null
  /**
   * Avisa los cambios del dibujo y de la selección hechos por cualquiera (el usuario, el agente, un script). Se llama
   * con el primer oyente de `change` o `selection` y devuelve cómo dejar de escuchar (sin oyentes no cuesta nada).
   */
  watch?(emit: (e: ScriptEvent) => void): () => void
  /** Registro de cada llamada (TRACEBACK). */
  trace?(tool: string, ok: boolean, text: string): void
}

export interface QueryFilter {
  box?: { min: number[]; max: number[] }
  types?: string[]
  layer?: string
  limit?: number
  offset?: number
}

export interface CotaApi {
  /** Versión de Cota. */
  readonly version: string
  /** Versión de esta API (cambia si un método cambia de forma incompatible). */
  readonly apiVersion: number
  /** El catálogo: nombre, descripción y JSON Schema de cada herramienta (una copia). */
  tools(): ToolDef[]
  /** Cualquier herramienta del catálogo. */
  call(tool: string, args?: Record<string, unknown>): Promise<ScriptCallResult>
  /** `run_commands`: un lote de comandos y entradas. */
  run(script: string): Promise<ScriptCallResult>
  /** `query_objects`. */
  query(filter?: QueryFilter): Promise<ScriptCallResult>
  /** `describe_object`. */
  describe(ids: string | string[]): Promise<ScriptCallResult>
  /** `set_params`: un parámetro de un sólido por su ruta. */
  setParams(id: string, path: string, value: number): Promise<ScriptCallResult>
  /** `undo`: deshace los últimos pasos (cada llamada que cambió el dibujo es uno). */
  undo(steps?: number): Promise<ScriptCallResult>
  /** Escucha un evento; devuelve cómo dejar de escucharlo. */
  on(event: ScriptEventName, fn: ScriptListener): () => void
  off(event: ScriptEventName, fn: ScriptListener): void
}

/** Lo que vuelve cuando el usuario rechaza el lote en la tarjeta del panel. */
export const SCRIPT_REJECTED = 'The user rejected this script in the agent panel. Nothing was run.'

const failed = (text: string): ScriptCallResult => ({ ok: false, text, ids: [], warnings: [] })

/** Ids de las líneas de objetos de `query_objects` (`id | capa | caja | descripción`) que existen en el dibujo. */
function listedIds(text: string, host: AgentHost): string[] {
  const out: string[] = []
  for (const line of text.split('\n')) {
    const id = /^([^\s|]+) \| /.exec(line)?.[1]
    if (id && host.doc.getEntity(id)) out.push(id)
  }
  return out
}

function toResult(tool: string, r: ToolResult, host: AgentHost): ScriptCallResult {
  const ids = tool === 'query_objects' ? listedIds(r.text, host) : [...(r.touched ?? [])]
  return { ok: !r.isError, text: r.text, ids, warnings: r.warnings ? warningLines(r.warnings, 50) : [], ...(r.image ? { image: r.image } : {}) }
}

/** Los argumentos como datos JSON: lo que se valida es lo que corre (sin getters, funciones ni referencias vivas). */
function plainArgs(args: unknown): { args: unknown } | null {
  try {
    const json = JSON.stringify(args ?? {})
    return json === undefined ? null : { args: JSON.parse(json) as unknown }
  } catch {
    return null
  }
}

export function createScriptingApi(deps: ScriptingDeps): CotaApi {
  const queue = createScheduler()
  const listeners = new Map<ScriptEventName, Set<ScriptListener>>(EVENTS.map((e) => [e, new Set()]))
  let stopWatch: (() => void) | null = null

  const emit = (e: ScriptEvent): void => {
    for (const fn of [...listeners.get(e.type)!]) {
      try {
        fn(e.type === 'call' || e.type === 'selection' ? { ...e, ids: [...e.ids] } : { ...e })
      } catch (err) {
        // Un oyente que falla no corta a los demás ni a la llamada.
        console.error('window.cota: an event listener failed', err)
      }
    }
  }
  const watched = () => listeners.get('change')!.size + listeners.get('selection')!.size > 0
  const done = (tool: string, r: ScriptCallResult): ScriptCallResult => {
    deps.trace?.(tool, r.ok, r.text)
    emit({ type: 'call', tool, ok: r.ok, ids: r.ids })
    return r
  }

  const exec = async (tool: string, args: Record<string, unknown>): Promise<ScriptCallResult> => {
    const why = deps.busy()
    if (why) return failed(why)
    const host = deps.host()
    // `run_commands` y `set_params` cambian el dibujo por comandos: en *Ask* (o con un comando sensible) piden el OK.
    const script = toolScript(tool, args, host.doc)
    if (script !== null && needsApproval(script, deps.mode(), host) && !(await deps.approve(script))) return failed(SCRIPT_REJECTED)
    try {
      return toResult(tool, await runTool(host, tool, args), host)
    } catch (err) {
      return failed(`Tool error: ${(err as Error).message}`)
    }
  }

  const call = async (tool: string, args: Record<string, unknown> = {}): Promise<ScriptCallResult> => {
    const name = String(tool)
    const def = SCRIPT_TOOLS.find((t) => t.name === name)
    if (!def) return done(name, failed(`Unknown tool ${name}. Tools: ${SCRIPT_TOOLS.map((t) => t.name).join(', ')}.`))
    const plain = plainArgs(args)
    if (!plain) return done(name, failed(`${BAD_ARGS_HEAD} ${name}: the arguments must be plain JSON data.`))
    const problems = validateArgs(def.parameters, plain.args)
    if (problems.length) return done(name, failed(`${BAD_ARGS_HEAD} ${name}: ${problems.join('; ')}.`))
    return done(name, await queue.run(() => exec(name, plain.args as Record<string, unknown>)))
  }

  const listenersOf = (event: ScriptEventName, fn: unknown): Set<ScriptListener> => {
    const set = listeners.get(event)
    if (!set) throw new TypeError(`window.cota: unknown event "${String(event)}". Events: ${EVENTS.join(', ')}.`)
    if (typeof fn !== 'function') throw new TypeError('window.cota: the listener must be a function.')
    return set
  }
  const off = (event: ScriptEventName, fn: ScriptListener): void => {
    listenersOf(event, fn).delete(fn)
    if (stopWatch && !watched()) {
      stopWatch()
      stopWatch = null
    }
  }

  return {
    version,
    apiVersion: SCRIPTING_API_VERSION,
    tools: () => JSON.parse(JSON.stringify(SCRIPT_TOOLS)) as ToolDef[],
    call,
    run: (script) => call('run_commands', { script }),
    query: (filter = {}) => call('query_objects', filter as Record<string, unknown>),
    describe: (ids) => call('describe_object', { ids: typeof ids === 'string' ? [ids] : ids }),
    setParams: (id, path, value) => call('set_params', { id, path, value }),
    undo: (steps = 1) => call('undo', { steps }),
    on: (event, fn) => {
      listenersOf(event, fn).add(fn)
      if (!stopWatch && event !== 'call' && deps.watch) stopWatch = deps.watch(emit)
      return () => off(event, fn)
    },
    off,
  }
}

/**
 * Publica la API como `target.cota` (en la app, `window.cota`): congelada, de sólo lectura y no reconfigurable, así
 * otro script no puede reemplazar sus métodos para ver lo que pasa por ellos. Una segunda vez no hace nada.
 */
export function installScriptingApi(target: object, api: CotaApi): boolean {
  if (Object.prototype.hasOwnProperty.call(target, 'cota')) return false
  Object.defineProperty(target, 'cota', { value: Object.freeze(api), enumerable: true, writable: false, configurable: false })
  return true
}
