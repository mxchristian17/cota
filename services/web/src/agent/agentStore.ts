import { create } from 'zustand'
import { useStore } from '../store/store'
import { agentVisible } from '../core/ui/phone'
import { isPhone, mobileActive } from '../ui/appWindow'
import { idbGet, idbSet } from '../core/io/idb'
import { agentBridge } from '../core/agentBridge'
import { OPENAI_BASE, PROVIDERS, usesBaseUrl, type ChatMessage, type ProviderConfig, type ProviderId } from './providers'
import { api, ApiError, type ServerProfile } from '../core/io/apiClient'
import { CLOUD_ENABLED } from '../core/io/backend'
import { askFirst, compactConversation, runAgentTurn, type AgentEvent, type ApplyMode } from './loop'
import type { Proposal } from './sceneTools'
import { useRender } from '../store/render'
import { DELEGATE, modelPart, runTool, WARNINGS_HEAD, type AgentHost, type ToolResult } from './tools'
import { warningLines, type GeometryWarning } from './checks'
import { connectExternal, EXTERNAL_PORT, type BridgeInfo, type BridgeTokens, type ExternalStatus } from './external'
import { AGENT_STORAGE } from './storage'
import { classifyError, type AgentError, type ErrorRemedy } from './errors'
import { modelInfo, shouldCompact, type ModelInfo } from './models'
import { previewLine, type BatchPreview } from './preview'
import { scriptPolicy } from './policy'
import { exportConversation, sceneState, spaceTypes, summarizeTurn, type TurnSummary } from './turns'
import type { AgentUndoMark } from '../store/store'
import { showContextBoxes, viewportsHeld } from '../render/agentOverlay'
import { boxAround, boxText, inBoxes, makeBoxes, windowBox, type BoxInput, type ContextBox } from './context'
import { traceAgent, traceLog } from '../core/session/traceLog'
import { createScheduler } from './scheduler'
import { createSubagents, MAX_PROFILES, type ModelProfile, type ProfileResolution, type SubagentSetup, type SubEvent } from './subagents'
import type { ScriptEvent, ScriptingDeps } from './scriptingApi'

/**
 * Estado del panel del agente (modo navegador): ajustes, conversaciones guardadas en IndexedDB (no se pierden al
 * recargar), la key del usuario (guardada o sólo en memoria, según lo que eligió UNA vez) y el turno en curso.
 */
export interface Conversation {
  id: string
  title: string
  updatedAt: number
  messages: ChatMessage[]
  /** Tokens de la última llamada: el contexto usado. */
  context: number
  /** Lo que no son mensajes: las cajas de contexto. En el servidor, la columna `meta`. */
  meta?: ConversationMeta
}

export interface ConversationMeta {
  boxes?: ContextBox[]
}

export interface AgentSettings {
  provider: ProviderId
  model: string
  baseUrl: string
  mode: ApplyMode
  /** Ventana de contexto fijada a mano (tokens); 0 = la de la tabla de modelos (`models.ts`). */
  contextWindow: number
  /** Perfiles de modelo de los sub-agentes en el navegador: la key es la guardada para su proveedor. */
  profiles: ModelProfile[]
}

/**
 * Lo que se muestra de cada paso: texto del agente, herramientas usadas y advertencias de la geometría (de un lote, o
 * las que quedan al cerrar el turno).
 */
export type FeedItem =
  | { kind: 'user' | 'assistant'; text: string }
  /** Un error con su acción (`errors.ts`) y el botón que lo resuelve (Continue, Compact o los ajustes). */
  | { kind: 'error'; text: string; action?: string; remedy?: ErrorRemedy }
  /** Aviso del panel que no es un error (p. ej. la compactación automática). */
  | { kind: 'note'; text: string }
  | { kind: 'tool'; name: string; summary: string; isError?: boolean }
  | { kind: 'check'; scope: 'batch' | 'turn'; lines: string[] }
  /** Tarjeta del turno: resumen, advertencias, uso y el paso para deshacerlo entero. Sólo en esta sesión. */
  | { kind: 'turn'; turn: TurnSummary; undo: AgentUndoMark | null; undone?: boolean }
  /** Hilo plegable de un sub-agente: sus pasos y cómo terminó. Sólo en esta sesión. */
  | ThreadItem

export interface ThreadItem {
  kind: 'thread'
  /** Número del sub-agente en el turno. */
  n: number
  label: string
  task: string
  status: 'running' | 'done' | 'stopped'
  items: FeedItem[]
  /** Primera línea de lo que devolvió (modelo, llamadas y tokens). */
  result?: string
}

const toolItem = (name: string, text: string, isError?: boolean): FeedItem => ({ kind: 'tool', name, summary: text.split('\n')[0].slice(0, 120), isError })
const checkItem = (scope: 'batch' | 'turn', ws: GeometryWarning[]): FeedItem => ({ kind: 'check', scope, lines: warningLines(ws, 5) })
const errorItem = (e: AgentError, prefix = ''): FeedItem => ({ kind: 'error', text: `${prefix}${e.message}`, action: e.action, remedy: e.remedy })

/** Las advertencias que trae el texto de un resultado guardado (para rearmar el panel al abrir una conversación). */
function storedWarnings(text: string): FeedItem[] {
  const at = text.indexOf(`\n${WARNINGS_HEAD}\n`)
  return at < 0 ? [] : [{ kind: 'check', scope: 'batch', lines: text.slice(at + WARNINGS_HEAD.length + 2).split('\n').slice(0, 5) }]
}

type KeyDecision = 'remember' | 'session'

const SETTINGS_KEY = AGENT_STORAGE.settings
const DECISION_KEY = AGENT_STORAGE.keyDecision
const CONV_KEY = AGENT_STORAGE.conversations
const KEYS_KEY = AGENT_STORAGE.keys

const read = <T,>(k: string, def: T): T => {
  try {
    const v = localStorage.getItem(k)
    return v ? (JSON.parse(v) as T) : def
  } catch {
    return def
  }
}
const write = (k: string, v: unknown) => {
  try {
    localStorage.setItem(k, JSON.stringify(v))
  } catch {
    /* almacenamiento bloqueado: queda en memoria */
  }
}

/**
 * Modo servidor (Docker): hay backend y sesión iniciada. La key vive en el servidor (nunca vuelve al navegador), el
 * modelo lo llama el backend con pydantic-ai y las conversaciones se guardan en su base de datos.
 */
export const serverMode = (): boolean => CLOUD_ENABLED && !!useStore.getState().email

/**
 * Proveedor del panel → configuración del backend: OpenRouter, DeepSeek, Kimi, GLM y los compatibles van por la API de
 * OpenAI con su base (que el servidor exige en `AI_ALLOWED_BASE_URLS`); OpenAI, con la suya por defecto.
 */
export const serverProvider = (p: ProviderId, baseUrl: string): { provider: string; api_base: string | null } => {
  if (p === 'anthropic') return { provider: 'anthropic', api_base: null }
  if (p === 'gemini') return { provider: 'google', api_base: null }
  if (p === 'compatible') return { provider: 'openai', api_base: baseUrl.trim() || null }
  return { provider: 'openai', api_base: p === 'openai' ? null : (OPENAI_BASE[p] ?? null) }
}

/** Keys sólo en memoria (si el usuario eligió no guardarlas). */
const sessionKeys = new Map<ProviderId, string>()

interface AgentState {
  settings: AgentSettings
  /** null = todavía no eligió si guarda la key (se pregunta una sola vez). */
  keyDecision: KeyDecision | null
  /** Hay key para el proveedor actual. */
  hasKey: boolean
  /** Modelo configurado en el servidor (modo servidor): de él salen la ventana y la visión. */
  serverModel: string
  /** Perfiles de modelo de los sub-agentes guardados en el servidor (modo servidor), sin sus keys. */
  serverProfiles: ServerProfile[]
  /** Perfiles del navegador (se guardan con los ajustes). */
  setProfiles: (profiles: ModelProfile[]) => void
  /** Modo servidor: guarda los perfiles (con las keys nuevas; sin key, cada uno conserva la suya). */
  saveServerProfiles: (profiles: Array<Omit<ServerProfile, 'has_key'> & { api_key?: string }>) => Promise<void>
  /** Texto de la caja del mensaje (PROMPT lo deja escrito al abrir el panel). */
  draft: string
  /** Sube con cada PROMPT: el panel lleva el foco a la caja del mensaje. */
  promptSeq: number
  setDraft: (text: string) => void
  /** Ventana, visión y herramientas del modelo en uso (con el override de los ajustes). */
  model: () => ModelInfo
  conversations: Conversation[]
  currentId: string | null
  feed: FeedItem[]
  running: boolean
  /**
   * Lote esperando aprobación (en *Ask*, o con un comando sensible también en *Auto*), con su vista previa cuando está
   * lista (`preview` null: calculándose) y `sensitive`: los comandos que siempre piden OK (`policy.ts`). Con `what` no es un
   * lote sino un cambio de la escena del render o una imagen final, y `script` lo cuenta.
   */
  pending: { script: string; what?: Proposal; resolve: (ok: boolean) => void; preview: BatchPreview | null; line: string | null; sensitive: string[]; from?: string } | null
  /** Lotes y herramientas de los sub-agentes esperando su turno en la cola. */
  queued: number
  /** Key escrita esperando la decisión de guardarla o no. */
  keyAwaitingDecision: string | null
  /** Ya se leyó el aviso de privacidad (qué se envía al proveedor); no bloquea el uso. */
  privacyOk: boolean
  ackPrivacy: () => void
  /** Agente externo (OpenCode, Claude Code…) por el puente MCP: encendido, puerto y estado de la conexión. */
  external: { on: boolean; port: number; status: ExternalStatus; pair: BridgeInfo | null }
  /** Respuesta del usuario al pedido de emparejamiento del puente (`external.pair`); «no» apaga el agente externo. */
  answerPair: (ok: boolean) => void
  setExternal: (p: { on?: boolean; port?: number }) => void
  toggle: (open?: boolean) => void
  load: () => Promise<void>
  setSettings: (p: Partial<AgentSettings>) => void
  setKey: (key: string) => Promise<void>
  decideKey: (d: KeyDecision) => Promise<void>
  forgetKey: () => Promise<void>
  /**
   * Manda un mensaje. `onAccepted` corre en cuanto se acepta (hay clave y no hay otro turno en curso): recién ahí se
   * vacía la caja del mensaje. Devuelve 'no-key' sin clave (el mensaje queda escrito) e 'ignored' si no se manda.
   */
  send: (text: string, onAccepted?: () => void) => Promise<'sent' | 'no-key' | 'ignored'>
  /** Retoma el turno cortado (pausa por tope de pasos, cupo, red, respuesta vacía o detenido) sin un mensaje nuevo. */
  resume: () => Promise<void>
  stop: () => void
  answer: (ok: boolean) => void
  /**
   * Pide el OK de un lote que llega de afuera del panel (el puente MCP, `window.cota`): abre el panel si no se ve y
   * muestra la tarjeta de aprobación, con `from` como quién lo pide.
   */
  askOutside: (script: string, from?: string, what?: Proposal) => Promise<boolean>
  newChat: () => void
  openChat: (id: string) => void
  renameChat: (id: string, title: string) => void
  /** Borra la conversación (en el navegador o en el servidor). */
  deleteChat: (id: string) => Promise<void>
  /** La conversación en JSON, sin keys (sirve de borrador de caso de la eval). */
  exportChat: (id: string) => Promise<string | null>
  /** Muestra en la vista lo que tocó un turno (resaltado temporal). */
  showTurn: (ids: string[]) => void
  /** Deshace el turno de la tarjeta `index` del panel, en un paso. */
  undoTurn: (index: number) => void
  compact: () => Promise<boolean>
  /**
   * Cajas de contexto de la conversación abierta (o de la próxima, en un chat nuevo): acotan lo que el agente ve del
   * dibujo. Se guardan en el `meta` de la conversación y las vistas las dibujan.
   */
  boxes: ContextBox[]
  setBoxes: (boxes: ContextBox[]) => void
}

let abort: AbortController | null = null
/** Vista previa en curso: la respuesta a la aprobación espera a que termine (el lote no corre sobre la copia). */
let previewDone: Promise<unknown> = Promise.resolve()
let highlightTimer: ReturnType<typeof setTimeout> | undefined
/** Turnos de esta pestaña, para TRACEBACK: `undo-turn` dice qué turno se deshizo. */
let traceTurns = 0
const traceTurnOf = new WeakMap<AgentUndoMark, number>()
/** La primera línea de un resultado (TRACEBACK guarda un resumen, no el texto entero). */
const firstLine = (text: string): string => text.split('\n', 1)[0] ?? ''
const total = (rec: Record<string, number>): number => Object.values(rec).reduce((a, b) => a + b, 0)
/** Cuánto dura el resaltado de lo que tocó un turno. */
const HIGHLIGHT_MS = 4000
/** Conversaciones cuyo último turno se deshizo: el próximo mensaje se lo dice al modelo. */
const undoneIn = new Set<string>()
export const UNDONE_NOTE = '(I undid your last turn: the drawing is back to how it was before it.)'
let stopExternal: (() => void) | null = null
/** Pedido de emparejamiento del puente esperando al usuario. */
let pairAnswer: ((ok: boolean) => void) | null = null

/**
 * Token del puente en sessionStorage: sobrevive a recargar la pestaña (no vuelve a preguntar) pero no pasa
 * a otras pestañas ni queda al cerrarla. Uno solo: el de la última sesión del puente.
 */
const BRIDGE_KEY = 'cota.agent.bridge'
const bridgeTokens: BridgeTokens = {
  get: (session) => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(BRIDGE_KEY) ?? 'null') as { session?: string; token?: string } | null
      return saved?.session === session && saved.token ? saved.token : null
    } catch {
      return null
    }
  },
  set: (session, token) => {
    try {
      sessionStorage.setItem(BRIDGE_KEY, JSON.stringify({ session, token }))
    } catch {
      /* almacenamiento bloqueado: el token vive mientras dure la conexión */
    }
  },
  clear: () => {
    try {
      sessionStorage.removeItem(BRIDGE_KEY)
    } catch {
      /* nada que borrar */
    }
  },
}
const EXTERNAL_KEY = 'cota.agent.external'

const DEFAULT: AgentSettings = { provider: 'anthropic', model: PROVIDERS.anthropic.model, baseUrl: '', mode: 'ask', contextWindow: 0, profiles: [] }

async function storedKey(p: ProviderId): Promise<string | null> {
  if (sessionKeys.has(p)) return sessionKeys.get(p)!
  return ((await idbGet<Record<string, string>>(KEYS_KEY)) ?? {})[p] ?? null
}

/**
 * El AgentHost del navegador: las herramientas actúan sobre el dibujo abierto. Sin `withContext` (`window.cota`), sin
 * las cajas de contexto de la conversación: el script ve todo el dibujo y no las cambia.
 */
function browserHost(withContext = true): AgentHost {
  const s = () => useStore.getState()
  return {
    get doc() {
      return s().doc
    },
    // Con la guarda (siempre, desde las herramientas) el lote es `runAgentScript`, que aplica la misma `commandGuard`:
    // así TRACEBACK lo registra con su texto y el replay lo repite igual.
    runScript: (t, o) => (o?.guard ? s().runAgentScript(t) : s().runScript(t, { finish: 'cancel', fresh: true })),
    select: (ids) => useStore.setState({ selection: ids }),
    setProperties: (ids, p) => s().setObjectProps(ids, p),
    undo: (k) => {
      for (let i = 0; i < k; i++) s().undo()
    },
    commands: () => s().engine.getCommands(),
    ucsName: () => s().ucsName,
    captureView: (frame) => s().activeViewport?.captureImage(1024, frame) ?? null,
    editRender: (label, kind, fn) => s().editRender(label, kind, fn),
    environment: async (source) => (await import('../ui/render/actions')).fetchIncluded(source),
    // El motor de render se baja recién cuando se pide una imagen.
    renderPreview: async (a, signal) => (await import('../ui/render/agentRender')).renderPreview(a, signal),
    renderImage: async (a, signal) => (await import('../ui/render/agentRender')).renderImage(a, signal),
    locked: () => (useRender.getState().status.mode === 'film' ? 'An animation is being rendered: the drawing cannot change until it ends or the user stops it.' : null),
    ...(withContext ? { context: { boxes: () => useAgentStore.getState().boxes, setBoxes: (b: ContextBox[]) => useAgentStore.getState().setBoxes(b) } } : {}),
  }
}

/** Pantalla chica, o la vista de celular elegida a mano: ahí el agente arranca cerrado. */
const small = (): boolean => {
  const { viewForce, viewMode } = useStore.getState()
  return isPhone() || (viewForce ?? mobileActive(viewMode))
}
/** Abre el panel si no se ve: lo que se pregunta ahí tiene que verse, también desde la vista de Render. */
function revealPanel(): void {
  const r = useRender.getState()
  if (r.open) r.set({ agent: true })
  else if (!agentVisible(useStore.getState(), small())) useStore.getState().setAgentPanel({ open: true })
}

/** Las cajas de una conversación (las vistas las dibujan). */
const boxesOf = (c: Conversation | undefined): ContextBox[] => {
  const boxes = c?.meta?.boxes ?? []
  showContextBoxes(boxes)
  return boxes
}

/** Pasos de una conversación para mostrar (sin el detalle de las herramientas). */
function feedOf(messages: ChatMessage[]): FeedItem[] {
  const out: FeedItem[] = []
  for (const m of messages) {
    if (m.role === 'user') out.push({ kind: 'user', text: m.text.startsWith(UNDONE_NOTE) ? m.text.slice(UNDONE_NOTE.length).trimStart() : m.text })
    else if (m.role === 'assistant') {
      if (m.text) out.push({ kind: 'assistant', text: m.text })
    } else for (const r of m.results) out.push(toolItem(r.name, r.text, r.isError), ...storedWarnings(r.text))
  }
  return out
}

export const useAgentStore = create<AgentState>((set, get) => {
  /** Conversaciones que el servidor no guardó por el tope (para avisar una sola vez). */
  const unsaved = new Set<string>()
  /** Conversaciones que se están borrando: ninguna escritura local las vuelve a guardar mientras tanto. */
  const deleting = new Set<string>()
  const saveConvs = (list: Conversation[], changed?: Conversation) => {
    set({ conversations: list })
    if (!serverMode()) return void idbSet(CONV_KEY, list.filter((x) => !deleting.has(x.id)))
    const c = changed ?? list[0]
    // El tope de conversaciones del servidor (409) se avisa una vez por conversación; lo demás se ignora.
    if (!c) return
    const notSaved = (err: unknown) => {
      if (!(err instanceof ApiError) || err.status !== 409 || unsaved.has(c.id)) return
      unsaved.add(c.id)
      const action = 'Delete old conversations from the list; the next message saves it again.'
      set({ feed: [...get().feed, { kind: 'error', text: `This conversation is not saved on the server: ${err.message}`, action }] })
    }
    void api.putAgentConversation(c.id, { title: c.title, messages: c.messages, context: c.context, meta: c.meta ?? null }).then(() => void unsaved.delete(c.id), notSaved)
  }
  const current = (): Conversation | undefined => get().conversations.find((c) => c.id === get().currentId)
  /** La versión guardada de una conversación: lo que cambió mientras corría un turno (título, cajas) no se pisa. */
  const latest = (conv: Conversation): Conversation => get().conversations.find((c) => c.id === conv.id) ?? conv
  const refreshKey = async () => {
    if (serverMode()) {
      const c = await api.getAiConfig().catch(() => null)
      return set({ hasKey: !!c?.has_key && !!c.model, serverModel: c?.model ?? '', serverProfiles: c?.profiles ?? [] })
    }
    set({ hasKey: !!(await storedKey(get().settings.provider)) })
  }
  const cfg = async (): Promise<ProviderConfig | null> => {
    if (serverMode()) return get().hasKey ? { provider: 'server', model: '', apiKey: '' } : null
    const { provider, model, baseUrl } = get().settings
    const apiKey = await storedKey(provider)
    return apiKey ? { provider, model, baseUrl: usesBaseUrl(provider) ? baseUrl : undefined, apiKey } : null
  }

  const push = (...items: FeedItem[]) => set({ feed: [...get().feed, ...items] })
  /** Cambia el hilo del sub-agente `n` del turno en curso (el último con ese número). */
  const updateThread = (n: number, f: (t: ThreadItem) => ThreadItem) => {
    const feed = get().feed
    for (let i = feed.length - 1; i >= 0; i--) {
      const t = feed[i]
      if (t.kind === 'thread' && t.n === n) return set({ feed: feed.map((x, j) => (j === i ? f(t) : x)) })
    }
  }
  /**
   * Sub-agentes del turno: sólo con al menos un perfil de modelo (sin perfiles el agente no tiene
   * `delegate` y cada llamada cuesta lo mismo que antes). Sin perfil, un sub-agente usa el modelo del principal.
   */
  const subagentSetup = (main: ProviderConfig): SubagentSetup | null => {
    const server = serverMode()
    // Sólo perfiles con nombre y modelo, sin nombres repetidos (los nombres van en el esquema de `delegate`).
    const all = server ? get().serverProfiles.filter((p) => p.has_key) : get().settings.profiles
    const names = [...new Set(all.filter((p) => p.name.trim() && p.model.trim()).map((p) => p.name))]
    if (!names.length) return null
    const resolve = async (name?: string): Promise<ProfileResolution> => {
      if (name === undefined) return { cfg: main, label: server ? get().serverModel || 'server model' : main.model }
      if (server) {
        const p = get().serverProfiles.find((x) => x.name === name)
        return p ? { cfg: { provider: 'server', model: '', apiKey: '', profile: p.name }, label: `${p.name} (${p.model})` } : { error: `There is no model profile named ${name} on the server.` }
      }
      const p = get().settings.profiles.find((x) => x.name === name)
      if (!p) return { error: `There is no model profile named ${name}.` }
      const apiKey = await storedKey(p.provider)
      if (!apiKey) return { error: `The profile ${p.name} cannot run: there is no ${PROVIDERS[p.provider].label} key in this browser. Do this part yourself, or tell the user to save that key.` }
      return { cfg: { provider: p.provider, model: p.model, apiKey, ...(usesBaseUrl(p.provider) && p.baseUrl ? { baseUrl: p.baseUrl } : {}) }, label: `${p.name} (${p.model})` }
    }
    return { profiles: names, resolve }
  }
  /** Resaltado temporal de objetos del dibujo (lo que tocó un turno). */
  const highlight = (ids: string[]) => {
    clearTimeout(highlightTimer)
    useStore.getState().setAgentOverlay(ids.length ? { ghosts: [], marks: ids, tone: 'touched' } : null)
    if (ids.length) highlightTimer = setTimeout(() => useStore.getState().agentOverlay?.tone === 'touched' && useStore.getState().setAgentOverlay(null), HIGHLIGHT_MS)
  }
  /**
   * Pide aprobación de un lote (*Ask*) y, mientras, lo prueba: la vista muestra el fantasma de lo que haría. Si la
   * vista previa no puede (lote pesado, comando sensible…), la tarjeta dice por qué y queda sólo el texto.
   */
  const ask = (script: string, from?: string, what?: Proposal): Promise<boolean> =>
    new Promise<boolean>((resolve) => {
      if (what) return set({ pending: { script, what, resolve, preview: null, line: null, sensitive: [], ...(from ? { from } : {}) } })
      set({ pending: { script, resolve, preview: null, line: null, sensitive: scriptPolicy(script, useStore.getState().engine.getCommands()).approve, ...(from ? { from } : {}) } })
      const run = useStore
        .getState()
        .previewScript(script)
        .catch((err: unknown): BatchPreview => ({ kind: 'text', reason: `The preview failed (${(err as Error).message}).` }))
        .then((preview) => {
          const p = get().pending
          if (p?.resolve !== resolve) return // ya se respondió
          set({ pending: { ...p, preview, line: previewLine(preview) } })
          if (preview.kind === 'ghost') useStore.getState().setAgentOverlay({ ghosts: [...preview.created, ...preview.changed], marks: [...preview.deleted, ...preview.changed.map((e) => e.id)], tone: 'preview' })
        })
      previewDone = run
    })
  /** Compacta la conversación con el mismo modelo; devuelve la nueva (o null si falló, con el error en el panel). */
  const compactConv = async (conv: Conversation, c: ProviderConfig): Promise<Conversation | null> => {
    try {
      const messages = await compactConversation(conv.messages, c)
      const done = { ...latest(conv), messages, context: 0, updatedAt: Date.now() }
      saveConvs(get().conversations.map((x) => (x.id === conv.id ? done : x)), done)
      return done
    } catch (err) {
      push(errorItem(classifyError(err), 'COMPACT failed: '))
      return null
    }
  }
  /** Un turno (mensaje nuevo, o null para retomar) sobre la conversación; guarda el resultado y muestra su error. */
  const runTurn = async (conv: Conversation, text: string | null, c: ProviderConfig) => {
    abort = new AbortController()
    set({ running: true })
    const app = useStore.getState()
    const start = app.agentTurnBegin()
    // TRACEBACK: dónde empieza y termina el turno (el replay lo vuelve un paso de deshacer), sus resultados
    // y su error. Los lotes quedan como `runAgentScript`. Nunca la key.
    const turn = ++traceTurns
    const { mode } = get().settings
    traceAgent('turn-start', { turn, provider: c.provider, model: serverMode() ? get().serverModel : c.model, mode, prompt: text ?? '(continue)' })
    const before = spaceTypes(app.doc)
    const sceneBefore = sceneState(app.doc)
    const t0 = Date.now()
    const usage = { calls: 0, input: 0, output: 0, subagents: 0 }
    /** Lo de un sub-agente va a su hilo; su uso suma en el del turno. */
    const onSub = (n: number, ev: SubEvent) => {
      if (ev.kind === 'usage') {
        usage.calls++
        usage.input += ev.input
        usage.output += ev.output
        return
      }
      if (ev.kind === 'start') {
        usage.subagents++
        return push({ kind: 'thread', n, label: ev.label, task: ev.task, status: 'running', items: [] })
      }
      if (ev.kind === 'end') return updateThread(n, (t) => ({ ...t, status: ev.ok ? 'done' : 'stopped', result: ev.text }))
      if (ev.kind === 'tool') traceAgent('result', { turn, sub: n, tool: ev.name, ok: !ev.isError, text: firstLine(ev.result) })
      const item: FeedItem | null = ev.kind === 'assistant' ? { kind: 'assistant', text: ev.text } : ev.kind === 'tool' ? toolItem(ev.name, ev.result, ev.isError) : ev.kind === 'check' ? checkItem(ev.scope, ev.warnings) : null
      if (item) updateThread(n, (t) => ({ ...t, items: [...t.items, item] }))
    }
    const onEvent = (e: AgentEvent) => {
      if (e.kind === 'assistant') push({ kind: 'assistant', text: e.text })
      else if (e.kind === 'sub') onSub(e.n, e.event)
      else if (e.kind === 'tool') {
        // El resultado de `delegate` ya está en el hilo del sub-agente.
        if (e.name !== DELEGATE) push(toolItem(e.name, e.result, e.isError))
        traceAgent('result', { turn, tool: e.name, ok: !e.isError, text: firstLine(e.result) })
      } else if (e.kind === 'check' && e.scope === 'batch') push(checkItem(e.scope, e.warnings)) // las del turno van en su tarjeta
      else if (e.kind === 'usage') {
        usage.calls++
        usage.input += e.input
        usage.output += e.output
      }
    }
    const traceEnd = (summary: TurnSummary | null, error?: AgentError) => {
      if (error) traceAgent('error', { turn, class: error.cls })
      const counts: Record<string, number> = summary ? { created: total(summary.created), changed: total(summary.changed), deleted: summary.deleted } : {}
      traceAgent('turn-end', { turn, calls: usage.calls, tokens: usage.input + usage.output, ms: Date.now() - t0, ...counts })
    }
    try {
      let base = conv
      // Auto-compact: con el contexto al 85 % de la ventana, se resume antes de seguir (el dibujo conserva todo).
      if (base.messages.length && shouldCompact(base.context, get().model().context)) {
        push({ kind: 'note', text: 'The context is almost full: compacting the conversation first…' })
        base = (await compactConv(base, c)) ?? base
      }
      const setup = subagentSetup(c)
      const r = await runAgentTurn(base.messages, text, {
        cfg: c,
        host: browserHost(),
        mode,
        approve: ask,
        onEvent,
        signal: abort.signal,
        // Las herramientas y las aprobaciones de todos los agentes del turno, de a una.
        scheduler: createScheduler((queued) => set({ queued })),
        ...(setup ? { subagents: createSubagents(setup) } : {}),
      })
      const done = { ...latest(base), messages: r.messages, context: r.context || base.context, updatedAt: Date.now() }
      saveConvs(get().conversations.map((x) => (x.id === base.id ? done : x)), done)
      // El turno entero es un paso de deshacer; su tarjeta lo resume y resalta un momento lo que tocó.
      const undo = useStore.getState().agentTurnEnd(start)
      const summary = summarizeTurn(useStore.getState().doc, before, r.touched, r.warnings, usage, Date.now() - t0, sceneBefore)
      if (undo) traceTurnOf.set(undo, turn)
      traceEnd(summary, r.error)
      push({ kind: 'turn', turn: summary, undo })
      highlight(summary.touched)
      if (r.error) push(errorItem(r.error))
    } catch (err) {
      useStore.getState().agentTurnEnd(start)
      const error = classifyError(err)
      traceEnd(null, error)
      push(errorItem(error))
    } finally {
      abort = null
      set({ running: false, pending: null, queued: 0 })
    }
  }

  return {
    settings: { ...DEFAULT, ...read<Partial<AgentSettings>>(SETTINGS_KEY, {}) },
    keyDecision: read<KeyDecision | null>(DECISION_KEY, null),
    external: { on: false, port: EXTERNAL_PORT, ...read<{ on?: boolean; port?: number }>(EXTERNAL_KEY, {}), status: 'off', pair: null },
    answerPair: (ok) => {
      const answer = pairAnswer
      pairAnswer = null
      set({ external: { ...get().external, pair: null } })
      answer?.(ok)
      if (answer && !ok) get().setExternal({ on: false })
    },
    setExternal: (p) => {
      const next = { ...get().external, ...p }
      write(EXTERNAL_KEY, { on: next.on, port: next.port })
      set({ external: { ...next, pair: null } })
      pairAnswer?.(false)
      pairAnswer = null
      stopExternal?.()
      stopExternal = null
      if (!next.on) return
      // Lo que pide el agente externo corre como lo del propio: con "Ask before running", cada script espera el OK, y
      // un lote con un comando sensible lo espera siempre.
      stopExternal = connectExternal(next.port, {
        onStatus: (status) => {
          if (get().external.status !== status) set({ external: { ...get().external, status } })
        },
        // Primera conexión de cada sesión del puente: el usuario la aprueba en el panel (tarjeta `agent-pair`).
        approve: (info) =>
          new Promise<boolean>((resolve) => {
            pairAnswer?.(false)
            pairAnswer = resolve
            revealPanel()
            set({ external: { ...get().external, pair: info } })
          }),
        tokens: bridgeTokens,
        run: async (name, args): Promise<ToolResult> => {
          const no = await askFirst(name, args, get().settings.mode, browserHost(), (text, what) => (what ? get().askOutside(text, undefined, what) : get().askOutside(text)))
          if (no) {
            set({ feed: [...get().feed, { kind: 'tool', name: `external ${name}`, summary: 'rejected by the user', isError: true }] })
            traceAgent('result', { source: 'external', tool: name, ok: false, text: 'rejected by the user' })
            return { text: no, isError: true }
          }
          const r = await runTool(browserHost(), name, args)
          traceAgent('result', { source: 'external', tool: name, ok: !r.isError, text: firstLine(r.text) })
          set({ feed: [...get().feed, toolItem(`external ${name}`, r.text, r.isError), ...(r.warnings?.length ? [checkItem('batch', r.warnings)] : [])] })
          return modelPart(r)
        },
      })
    },
    hasKey: false,
    serverModel: '',
    serverProfiles: [],
    setProfiles: (profiles) => get().setSettings({ profiles: profiles.slice(0, MAX_PROFILES) }),
    saveServerProfiles: async (profiles) => {
      set({ serverProfiles: await api.putAiProfiles(profiles.slice(0, MAX_PROFILES)) })
    },
    queued: 0,
    draft: '',
    promptSeq: 0,
    setDraft: (draft) => set({ draft }),
    model: () => (serverMode() ? modelInfo(get().serverModel, get().settings.contextWindow) : modelInfo(get().settings.model, get().settings.contextWindow)),
    conversations: [],
    currentId: null,
    feed: [],
    running: false,
    pending: null,
    keyAwaitingDecision: null,
    privacyOk: read(AGENT_STORAGE.privacy, false),
    ackPrivacy: () => {
      write(AGENT_STORAGE.privacy, true)
      set({ privacyOk: true })
    },
    // Abierto/cerrado es una preferencia de la interfaz (se guarda con las demás, por usuario): vive en el store.
    toggle: (open) => {
      const next = open ?? !agentVisible(useStore.getState(), small())
      useStore.getState().setAgentPanel({ open: next })
    },
    load: async () => {
      const list = serverMode()
        ? ((await api.agentConversations().catch(() => [])) as Array<Conversation & { updated_at: string }>).map((c) => ({ ...c, updatedAt: Date.parse(c.updated_at) || Date.now() }))
        : ((await idbGet<Conversation[]>(CONV_KEY)) ?? [])
      const cur = list.find((c) => c.id === get().currentId) ?? list[0]
      set({ conversations: list, currentId: cur?.id ?? null, feed: cur ? feedOf(cur.messages) : [], boxes: boxesOf(cur) })
      await refreshKey()
    },
    setSettings: (p) => {
      const settings = { ...get().settings, ...p }
      if (p.provider && !p.model) settings.model = PROVIDERS[p.provider].model
      set({ settings })
      write(SETTINGS_KEY, settings)
      void refreshKey()
    },
    setKey: async (key) => {
      const k = key.trim()
      if (serverMode()) {
        const { provider, model, baseUrl } = get().settings
        if (!k || !model.trim()) return
        await api.putAiConfig({ ...serverProvider(provider, baseUrl), model: model.trim(), api_key: k })
        return refreshKey()
      }
      if (!k) return
      // La primera vez se pregunta si se guarda; la decisión queda para las próximas keys.
      if (!get().keyDecision) return set({ keyAwaitingDecision: k })
      await storeKey(get().settings.provider, k, get().keyDecision!)
      await refreshKey()
    },
    decideKey: async (d) => {
      write(DECISION_KEY, d)
      const k = get().keyAwaitingDecision
      set({ keyDecision: d, keyAwaitingDecision: null })
      if (k) await storeKey(get().settings.provider, k, d)
      await refreshKey()
    },
    forgetKey: async () => {
      const p = get().settings.provider
      sessionKeys.delete(p)
      const all = (await idbGet<Record<string, string>>(KEYS_KEY)) ?? {}
      delete all[p]
      await idbSet(KEYS_KEY, all)
      await refreshKey()
    },
    send: async (text, onAccepted) => {
      const t = text.trim()
      if (!t || get().running) return 'ignored'
      const c = await cfg()
      if (!c) {
        // El campo de la clave queda a la vista (el panel abre los ajustes): el aviso dice dónde está, sin remitir a un ícono.
        push({ kind: 'error', text: 'Add your API key in the field above and press Save, then send again: your message is kept.' })
        return 'no-key'
      }
      if (!get().model().tools) {
        push({ kind: 'error', text: 'This model cannot call tools, so the agent cannot work with it.', action: 'Pick another model in the settings: your message is kept.', remedy: 'settings' })
        return 'ignored'
      }
      onAccepted?.()
      let conv = current()
      if (!conv) {
        const boxes = get().boxes
        conv = { id: `c${Date.now()}`, title: t.slice(0, 50), updatedAt: Date.now(), messages: [], context: 0, ...(boxes.length ? { meta: { boxes } } : {}) }
        saveConvs([conv, ...get().conversations], conv)
        set({ currentId: conv.id })
      }
      push({ kind: 'user', text: t })
      await runTurn(conv, undoneIn.delete(conv.id) ? `${UNDONE_NOTE}\n\n${t}` : t, c)
      return 'sent'
    },
    resume: async () => {
      const conv = current()
      const c = await cfg()
      if (!conv || !c || get().running) return
      // Si el modelo ya había terminado de responder, retomar es pedirle que siga.
      const last = conv.messages.at(-1)
      if (!last || (last.role === 'assistant' && !last.toolCalls.length)) {
        push({ kind: 'user', text: 'Continue.' })
        return runTurn(conv, 'Continue.', c)
      }
      push({ kind: 'note', text: 'Continuing…' })
      return runTurn(conv, null, c)
    },
    stop: () => {
      abort?.abort()
      get().answer(false)
    },
    answer: (ok) => {
      const p = get().pending
      if (!p) return
      set({ pending: null })
      if (useStore.getState().agentOverlay?.tone === 'preview') useStore.getState().setAgentOverlay(null)
      // Si la vista previa todavía corre sobre la copia, el lote espera a que vuelva el dibujo original.
      void previewDone.then(() => p.resolve(ok))
    },
    askOutside: (script, from, what) => {
      revealPanel()
      return ask(script, from, what)
    },
    newChat: () => set({ currentId: null, feed: [], boxes: boxesOf(undefined) }),
    openChat: (id) => {
      const c = get().conversations.find((x) => x.id === id)
      if (c) set({ currentId: id, feed: feedOf(c.messages), boxes: boxesOf(c) })
    },
    renameChat: (id, title) => {
      const t = title.trim().slice(0, 80)
      const c = get().conversations.find((x) => x.id === id)
      if (!c || !t || t === c.title) return
      const done = { ...c, title: t }
      saveConvs(get().conversations.map((x) => (x.id === id ? done : x)), done)
    },
    deleteChat: async (id) => {
      if (get().running && get().currentId === id) return
      // Primero se guarda el borrado y después sale de la lista: si la página se recarga enseguida, no vuelve.
      deleting.add(id)
      try {
        if (serverMode()) await api.deleteAgentConversation(id).catch(() => undefined)
        else await idbSet(CONV_KEY, get().conversations.filter((x) => !deleting.has(x.id)))
        set({ conversations: get().conversations.filter((x) => x.id !== id) })
      } finally {
        deleting.delete(id)
      }
      if (get().currentId === id) set({ currentId: null, feed: [], boxes: boxesOf(undefined) })
    },
    exportChat: async (id) => {
      const c = get().conversations.find((x) => x.id === id)
      if (!c) return null
      const { provider, model } = get().settings
      const stored = Object.values((await idbGet<Record<string, string>>(KEYS_KEY)) ?? {})
      return exportConversation(c, serverMode() ? { provider: 'server', model: get().serverModel } : { provider, model }, [...stored, ...sessionKeys.values()])
    },
    showTurn: (ids) => highlight(ids),
    undoTurn: (index) => {
      const f = get().feed[index]
      if (f?.kind !== 'turn' || !f.undo || f.undone || get().running) return
      // Sin registrar la acción (su marca no se serializa) ni el `undo` de adentro: TRACEBACK guarda `undo-turn`.
      const undo = f.undo
      if (!traceLog.nested(() => useStore.getState().undoAgentTurn(undo))) return
      traceAgent('undo-turn', { turn: traceTurnOf.get(undo) ?? 0 })
      highlight([])
      if (get().currentId) undoneIn.add(get().currentId!)
      set({ feed: get().feed.map((x, i) => (i === index ? { ...f, undone: true } : x)) })
    },
    compact: async () => {
      const conv = current()
      const c = await cfg()
      if (!conv || !conv.messages.length || !c || get().running) return false
      set({ running: true })
      try {
        const done = await compactConv(conv, c)
        if (done) set({ feed: [...feedOf(done.messages)] })
      } finally {
        set({ running: false })
      }
      return true
    },
    boxes: [],
    setBoxes: (boxes) => {
      set({ boxes })
      showContextBoxes(boxes)
      const c = current()
      if (!c || JSON.stringify(c.meta?.boxes ?? []) === JSON.stringify(boxes)) return
      const meta: ConversationMeta = { ...c.meta, boxes }
      if (!boxes.length) delete meta.boxes
      const done: Conversation = { ...c, meta }
      saveConvs(get().conversations.map((x) => (x.id === c.id ? done : x)), done)
    },
  }
})

/** Quién pide el OK en la tarjeta del panel cuando el lote viene de `window.cota`. */
export const SCRIPT_FROM = 'A script on this page (window.cota)'
export const SCRIPT_BUSY_TURN = 'The agent is running a turn: call again when it finishes.'
export const SCRIPT_BUSY_PENDING = 'A batch is waiting for approval in the agent panel: call again once it is answered.'

/**
 * Cambios del dibujo y de la selección para los eventos de `window.cota`. La vista previa de *Ask* corre el lote sobre
 * una copia del dibujo con las vistas congeladas: lo que pasa ahí no es un cambio, y al terminar todo vuelve a como
 * estaba (se toma de nuevo como punto de partida, sin avisar).
 */
function watchDrawing(emit: (e: ScriptEvent) => void): () => void {
  let { doc, selection } = useStore.getState()
  let rev = doc.revision
  let held = false
  return useStore.subscribe((s) => {
    if (viewportsHeld()) return void (held = true)
    if (held) {
      held = false
      ;[doc, rev, selection] = [s.doc, s.doc.revision, s.selection]
      return
    }
    if (s.doc !== doc || s.doc.revision !== rev) {
      ;[doc, rev] = [s.doc, s.doc.revision]
      emit({ type: 'change', revision: rev })
    }
    if (s.selection !== selection) {
      const same = s.selection.length === selection.length && s.selection.every((id, i) => id === selection[i])
      selection = s.selection
      if (!same) emit({ type: 'selection', ids: [...selection] })
    }
  })
}

/**
 * Lo que `window.cota` usa de la app: el dibujo sin las cajas de contexto, el modo y la tarjeta de
 * aprobación del agente, y nada de su conversación ni de sus keys.
 */
export function scriptingDeps(): ScriptingDeps {
  return {
    host: () => browserHost(false),
    mode: () => useAgentStore.getState().settings.mode,
    approve: (script, what) => useAgentStore.getState().askOutside(script, SCRIPT_FROM, what),
    busy: () => {
      const s = useAgentStore.getState()
      return s.running ? SCRIPT_BUSY_TURN : s.pending ? SCRIPT_BUSY_PENDING : null
    },
    watch: watchDrawing,
    trace: (tool, ok, text) => traceAgent('result', { source: 'script', tool, ok, text: firstLine(text) }),
  }
}

/** Suma una caja a las de la conversación (AGENTBOX, «Limit to selection»); devuelve lo que se le dice al usuario. */
export function addContextBox(box: BoxInput | null, replace = false): string {
  if (!box) return 'Nothing selected: no box was added.'
  const s = useAgentStore.getState()
  const next = makeBoxes([...(replace ? [] : s.boxes), box])
  if (typeof next === 'string') return `${next} (AGENTBOX Clear removes them.)`
  s.setBoxes(next)
  const added = next[next.length - 1]
  const inside = useStore.getState().doc.entities.filter((e) => inBoxes(e, [added])).length
  return `Agent context box ${boxText(added)}: ${inside} object(s) touch it. The agent sees only what touches its boxes.`
}

// AGENTBOX (comando) llega por su propio puente: suma, lista y quita cajas de la conversación abierta.
agentBridge.setBoxes({
  add: (a, b) => addContextBox(windowBox(useStore.getState().doc, a, b)),
  around: (ids) => addContextBox(boxAround(useStore.getState().doc, ids)),
  list: () => useAgentStore.getState().boxes.map(boxText),
  clear: () => {
    const k = useAgentStore.getState().boxes.length
    useAgentStore.getState().setBoxes([])
    return k ? `${k} agent context box(es) removed: the agent sees the whole drawing.` : 'No agent context boxes to remove.'
  },
})

async function storeKey(p: ProviderId, key: string, d: KeyDecision): Promise<void> {
  if (d === 'session') {
    sessionKeys.set(p, key)
    return
  }
  const all = (await idbGet<Record<string, string>>(KEYS_KEY)) ?? {}
  all[p] = key
  await idbSet(KEYS_KEY, all)
}

// Si quedó encendido, el agente externo se reconecta al abrir Cota.
if (useAgentStore.getState().external.on) useAgentStore.getState().setExternal({})

// AGENT, COMPACT y PROMPT (comandos) llegan por el puente.
agentBridge.set((a, text) => {
  const s = useAgentStore.getState()
  if (a === 'toggle') {
    s.toggle()
    return true
  }
  if (a === 'prompt') {
    // PROMPT abre el panel con el pedido escrito en la caja del mensaje: el usuario lo revisa y lo manda.
    if (text) s.setDraft(text)
    useAgentStore.setState({ promptSeq: s.promptSeq + 1 })
    s.toggle(true)
    return true
  }
  if (!s.currentId) return false
  void s.compact()
  return true
})
