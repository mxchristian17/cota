import { ABOUT } from '../core/about'
import { SYSTEM_PROMPT } from './systemPrompt'
import { AGENT_TOOLS, type ToolDef, type ToolResult } from './tools'

/**
 * Agente externo: un agente que corre en la computadora del usuario (OpenCode, Claude Code, Codex…) maneja el dibujo
 * a través del puente MCP (`public/cota-mcp.mjs`), que el agente arranca y escucha en 127.0.0.1. Cota le pide la
 * próxima llamada (long polling), la ejecuta con las mismas herramientas que su propio agente y le devuelve el
 * resultado. El puente sólo acepta pedidos de las páginas de Cota y, desde el protocolo 2, de la pestaña
 * que el usuario aprobó: la primera conexión de cada sesión del puente pide el OK y fija un token.
 */
export const EXTERNAL_PORT = 7468

/** Archivo del puente, servido junto a la app. */
export const BRIDGE_FILE = 'cota-mcp.mjs'

/** `pairing`: esperando el OK del usuario; `taken`: el puente ya está emparejado con otra pestaña. */
export type ExternalStatus = 'off' | 'searching' | 'pairing' | 'taken' | 'connected' | 'blocked'

/** Lo que un agente externo lee primero (`read_doc` "intro" y las instrucciones del servidor MCP). */
export const EXTERNAL_INSTRUCTIONS = `These tools work on the CAD drawing the user has open in Cota (a CAD application in their browser). The user
sees every change live. What follows is the guide Cota gives its own agent; follow it.

${SYSTEM_PROMPT}`

/** Catálogo para el agente externo: el de Cota, con la guía de inicio en `read_doc`. */
export function externalTools(): ToolDef[] {
  return AGENT_TOOLS.map((t) =>
    t.name === 'read_doc' ? { ...t, description: t.description.replace('Read a guide: ', 'Read a guide: intro (start here: how Cota is operated and the script syntax), ') } : t,
  )
}

/** El puente que pide permiso: su sesión (vacía en un puente sin emparejamiento) y su versión. */
export interface BridgeInfo {
  session: string
  version: string
}

/** Dónde guarda Cota el token de la sesión del puente (en el navegador: sobrevive a recargar la pestaña). */
export interface BridgeTokens {
  get(session: string): string | null
  set(session: string, token: string): void
  clear(): void
}

export interface ExternalHandlers {
  onStatus(s: ExternalStatus): void
  run(name: string, args: Record<string, unknown>): Promise<ToolResult>
  /** Pregunta al usuario si este puente puede manejar el dibujo; false apaga la conexión. */
  approve(info: BridgeInfo): Promise<boolean>
  /** Sin él, el token vive sólo mientras dura la conexión. */
  tokens?: BridgeTokens
}

interface BridgeStatus {
  version?: string
  protocol?: number
  session?: string
  pairing?: boolean
}

/** Token del puente por sesión, en memoria (si quien conecta no da dónde guardarlo). */
function memoryTokens(): BridgeTokens {
  let saved: { session: string; token: string } | null = null
  return {
    get: (session) => (saved?.session === session ? saved.token : null),
    set: (session, token) => void (saved = { session, token }),
    clear: () => void (saved = null),
  }
}

/**
 * El navegador pregunta una vez si la página puede llegar a esta computadora (acceso a la red local); si el usuario
 * dijo que no, todo pedido al puente falla igual que si no estuviera corriendo: se distingue para avisarle.
 */
async function localAccessDenied(): Promise<boolean> {
  for (const name of ['loopback-network', 'local-network-access', 'local-network']) {
    try {
      const s = await navigator.permissions.query({ name } as unknown as PermissionDescriptor)
      return s.state === 'denied'
    } catch {
      /* el navegador no conoce ese permiso: el siguiente */
    }
  }
  return false
}

/** El puente no reconoce el token (se reinició o lo perdió). */
class Unpaired extends Error {}
/** El puente ya está emparejado con otra pestaña. */
class Taken extends Error {}

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms)
    signal.addEventListener('abort', () => (clearTimeout(t), resolve()), { once: true })
  })

/** Conecta con el puente y atiende sus llamadas hasta que se llama a la función devuelta. */
export function connectExternal(port: number, h: ExternalHandlers): () => void {
  const ctrl = new AbortController()
  const base = `http://127.0.0.1:${port}/cota`
  const tokens = h.tokens ?? memoryTokens()
  let token: string | null = null
  /** Sesión que el usuario ya aprobó en esta conexión ('' = un puente sin emparejamiento). */
  let approved: string | null = null
  const auth = (): Record<string, string> => (token ? { 'x-cota-token': token } : {})
  const post = (path: string, body: unknown) =>
    fetch(`${base}/${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...auth() }, body: JSON.stringify(body), signal: ctrl.signal })
  /** Emparejamiento: true si se puede seguir, false si el usuario no lo permitió; `taken` lanza para reintentar. */
  const pair = async (): Promise<boolean> => {
    const st = (await (await fetch(`${base}/status`, { cache: 'no-store', signal: ctrl.signal })).json()) as BridgeStatus
    // Puente viejo (protocolo 1) o arrancado con --no-pair: sin token, pero igual con el OK del usuario.
    const session = st.session && st.pairing ? st.session : ''
    token = session ? tokens.get(session) : null
    if (token) return true
    if (approved !== session) {
      h.onStatus('pairing')
      if (!(await h.approve({ session, version: st.version ?? '' }))) return false
      approved = session
    }
    if (!session) return true
    const r = await post('pair', {})
    if (r.status === 409) throw new Taken()
    if (!r.ok) throw new Error(`bridge answered ${r.status}`)
    token = ((await r.json()) as { token: string }).token
    tokens.set(session, token)
    return true
  }
  void (async () => {
    let fails = 0
    let greeted = false
    h.onStatus('searching')
    while (!ctrl.signal.aborted) {
      try {
        if (!greeted) {
          if (!(await pair())) break
          const r = await post('hello', { version: ABOUT.version, tools: externalTools(), instructions: EXTERNAL_INSTRUCTIONS })
          if (r.status === 401) throw new Unpaired()
          if (!r.ok) throw new Error(`bridge answered ${r.status}`)
          greeted = true
          h.onStatus('connected')
        }
        const r = await fetch(`${base}/poll`, { cache: 'no-store', headers: auth(), signal: ctrl.signal })
        if (r.status === 401) throw new Unpaired()
        if (!r.ok && r.status !== 204) throw new Error(`bridge answered ${r.status}`)
        fails = 0
        h.onStatus('connected')
        if (r.status === 204) continue
        const call = (await r.json()) as { id: string; name: string; args?: Record<string, unknown> }
        let res: ToolResult
        try {
          res = await h.run(call.name, call.args ?? {})
        } catch (err) {
          res = { text: `Tool error: ${(err as Error).message}`, isError: true }
        }
        const sent = await post('result', { id: call.id, ...res })
        if (sent.status === 401) throw new Unpaired()
      } catch (err) {
        if (ctrl.signal.aborted) break
        greeted = false
        if (err instanceof Unpaired) {
          // El puente se reinició (otra sesión) o el token ya no vale: se vuelve a emparejar enseguida.
          tokens.clear()
          token = null
          continue
        }
        // Sin puente (el agente no está abierto) o se cerró, o emparejado con otra pestaña: se reintenta cada vez
        // más espaciado, hasta 10 s.
        h.onStatus(err instanceof Taken ? 'taken' : (await localAccessDenied().catch(() => false)) ? 'blocked' : 'searching')
        await sleep(Math.min(10_000, 1000 * 2 ** fails++), ctrl.signal)
      }
    }
  })()
  return () => {
    ctrl.abort()
    h.onStatus('off')
  }
}
