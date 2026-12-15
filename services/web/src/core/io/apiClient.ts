import type { DocumentData } from '../document/types'

// Por defecto same-origin bajo `/api` (proxeado por Vite/Nginx al backend). Se
// puede forzar una URL absoluta con VITE_API_BASE_URL (implica CORS habilitado).
const BASE_URL = (import.meta.env.VITE_API_BASE_URL as string | undefined) || '/api'

export interface DocumentSummary {
  id: string
  name: string
  folder: string
  updated_at: string
}

export interface DocumentPayload {
  id: string
  name: string
  folder: string
  data: DocumentData
  created_at: string
  updated_at: string
}

/** Versión guardada de un documento de la nube. */
export interface DocumentVersionSummary {
  number: number
  created_at: string
}

export interface DocumentVersionPayload extends DocumentVersionSummary {
  name: string
  folder?: string
  data: DocumentData
}

export interface UserProfile {
  id: number
  email: string
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    /** Clase de error del agente que manda el servidor (`X-Agent-Error`), si la hay. */
    public code?: string,
    /** Espera pedida con `Retry-After`, en ms (0 = sin dato). */
    public retryAfterMs = 0,
  ) {
    super(message)
  }
}

/** `Retry-After` en segundos → ms (la forma de fecha HTTP no la usa el backend). */
const retryAfterOf = (res: Response): number => {
  const s = Number(res.headers.get('retry-after'))
  return Number.isFinite(s) && s > 0 ? s * 1000 : 0
}

interface FastApiErrorItem {
  loc?: unknown[]
  msg?: string
}

/** Convierte el `detail` de FastAPI en un mensaje legible. Los 422 traen un array de errores de
 *  validación (p. ej. "password: String should have at least 12 characters"), no un string. */
function formatApiDetail(detail: unknown, fallback: string): string {
  if (typeof detail === 'string' && detail) return detail
  if (Array.isArray(detail)) {
    const parts = detail
      .map((e) => {
        if (e && typeof e === 'object') {
          const it = e as FastApiErrorItem
          const loc = Array.isArray(it.loc) ? it.loc.slice(1).join('.') : ''
          const msg = typeof it.msg === 'string' ? it.msg : ''
          return loc ? `${loc}: ${msg}` : msg
        }
        return String(e)
      })
      .filter(Boolean)
    if (parts.length) return parts.join('; ')
  }
  return fallback || 'Request failed'
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }

  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers,
    // La sesión vive en una cookie HttpOnly: nunca se guarda un JWT en localStorage.
    credentials: 'include',
    body: body === undefined ? undefined : JSON.stringify(body),
  })

  if (!res.ok) {
    let detail: unknown = res.statusText
    try {
      const j = await res.json()
      detail = j.detail ?? detail
    } catch {
      /* respuesta sin cuerpo JSON */
    }
    throw new ApiError(res.status, formatApiDetail(detail, res.statusText), res.headers.get('x-agent-error') ?? undefined, retryAfterOf(res))
  }
  if (res.status === 204) return undefined as T
  return (await res.json()) as T
}

/** POST de bytes/texto crudos (conversión DWG). Devuelve la respuesta cruda. */
async function requestRaw(path: string, contentType: string, body: BodyInit): Promise<Response> {
  const headers: Record<string, string> = { 'Content-Type': contentType }
  const res = await fetch(`${BASE_URL}${path}`, { method: 'POST', headers, credentials: 'include', body })
  if (!res.ok) {
    let detail: unknown = res.statusText
    try {
      const j = await res.json()
      detail = j.detail ?? detail
    } catch {
      /* respuesta sin cuerpo JSON */
    }
    throw new ApiError(res.status, formatApiDetail(detail, res.statusText))
  }
  return res
}

/** Perfil de modelo de sub-agentes guardado en el servidor, sin su key. */
export interface ServerProfile {
  name: string
  provider: string
  api_base: string | null
  model: string
  has_key: boolean
}

/** `GET /agent/usage`. `requests` = pasos del agente que pasaron los límites, salieran bien o no. */
export interface AgentUsage {
  today: { requests: number; tokens: number }
  last_30_days: { requests: number; tokens: number }
  rate_per_minute: number
  daily_token_budget: number
}

export const api = {
  register: (email: string, password: string) =>
    request<UserProfile>('POST', '/auth/register', { email, password }),
  login: (email: string, password: string) =>
    request<{ user: UserProfile }>('POST', '/auth/login', {
      email,
      password,
    }),
  me: () => request<UserProfile>('GET', '/auth/me'),
  logout: () => request<void>('POST', '/auth/logout'),
  listDocuments: () => request<DocumentSummary[]>('GET', '/documents'),
  createDocument: (name: string, data: DocumentData, folder = '') =>
    request<DocumentPayload>('POST', '/documents', { name, folder, data }),
  updateDocument: (id: string, name: string, data: DocumentData, folder = '') =>
    request<DocumentPayload>('PUT', `/documents/${id}`, { name, folder, data }),
  getDocument: (id: string) => request<DocumentPayload>('GET', `/documents/${id}`),
  deleteDocument: (id: string) => request<void>('DELETE', `/documents/${id}`),
  // Versiones: el servidor copia lo que el documento tiene guardado.
  addDocumentVersion: (id: string) => request<DocumentVersionSummary>('POST', `/documents/${id}/versions`),
  listDocumentVersions: (id: string) => request<DocumentVersionSummary[]>('GET', `/documents/${id}/versions`),
  getDocumentVersion: (id: string, n: number) => request<DocumentVersionPayload>('GET', `/documents/${id}/versions/${n}`),
  getConfig: () => request<{ data: Record<string, unknown> }>('GET', '/config'),
  putConfig: (data: Record<string, unknown>) =>
    request<{ data: Record<string, unknown> }>('PUT', '/config', { data }),
  // IA / LLM. La api key vive en el backend por usuario (no vuelve al cliente).
  getAiConfig: () =>
    request<{ provider: string; api_base: string | null; model: string; has_key: boolean; profiles?: ServerProfile[] }>('GET', '/ai/config'),
  putAiConfig: (cfg: { provider: string; api_base: string | null; model: string; api_key: string }) =>
    request<{ provider: string; api_base: string | null; model: string; has_key: boolean }>('PUT', '/ai/config', cfg),
  /** Perfiles de modelo de los sub-agentes: la lista entera; sin `api_key`, el perfil conserva la suya. */
  putAiProfiles: (profiles: Array<Omit<ServerProfile, 'has_key'> & { api_key?: string }>) => request<ServerProfile[]>('PUT', '/ai/profiles', { profiles }),
  // Agente en modo servidor: cada llamada al modelo la hace el backend con la key guardada; las herramientas corren acá.
  agentStep: (body: { system: string; messages: unknown[]; tools: unknown[]; profile?: string }) =>
    request<{ text: string; tool_calls: Array<{ id: string; name: string; args: Record<string, unknown> }>; usage: { input: number; output: number }; raw?: unknown }>('POST', '/agent/step', body),
  /** Uso del agente en modo servidor: hoy y los últimos 30 días UTC, con los límites (0 = sin límite). */
  agentUsage: () => request<AgentUsage>('GET', '/agent/usage'),
  /** `meta`: lo que no son mensajes (las cajas de contexto); null = nada. */
  agentConversations: () => request<Array<{ id: string; title: string; messages: unknown[]; context: number; meta?: Record<string, unknown> | null; updated_at: string }>>('GET', '/agent/conversations'),
  putAgentConversation: (id: string, c: { title: string; messages: unknown[]; context: number; meta?: object | null }) =>
    request<{ id: string }>('PUT', `/agent/conversations/${encodeURIComponent(id)}`, c),
  deleteAgentConversation: (id: string) => request<void>('DELETE', `/agent/conversations/${encodeURIComponent(id)}`),
  // Conversión DWG<->DXF (requiere binario en el backend).
  convertStatus: () => request<{ dwgToDxf: boolean; dxfToDwg: boolean }>('GET', '/convert/status'),
  dwgToDxf: (dwg: ArrayBuffer) =>
    requestRaw('/convert/dwg-to-dxf', 'application/octet-stream', dwg).then((r) => r.text()),
  dxfToDwg: (dxf: string) =>
    requestRaw('/convert/dxf-to-dwg', 'application/dxf', dxf).then((r) => r.arrayBuffer()),
}
