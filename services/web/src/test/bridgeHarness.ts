import { request } from 'node:http'
import { fileURLToPath } from 'node:url'

/** El puente MCP que se publica junto a la app (`public/cota-mcp.mjs`). */
export const BRIDGE = fileURLToPath(new URL('../../public/cota-mcp.mjs', import.meta.url))

/** Un pedido HTTP con el origen que manda un navegador (fetch de Node no lo deja poner). */
export function http(port: number, method: string, path: string, origin: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? undefined : JSON.stringify(body)
    const req = request({ host: '127.0.0.1', port, method, path, headers: { origin, ...headers, ...(data ? { 'content-type': 'application/json' } : {}) } }, (res) => {
      let b = ''
      res.on('data', (c) => (b += c))
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body: b }))
    })
    req.on('error', reject)
    req.end(data)
  })
}

/** `fetch` del navegador en el puerto del puente: con el origen de la página. */
export function browserFetch(origin: string) {
  return async (url: string, init: RequestInit = {}): Promise<Response> => {
    const u = new URL(url)
    const r = await http(Number(u.port), init.method ?? 'GET', u.pathname, origin, init.body ? JSON.parse(String(init.body)) : undefined, (init.headers ?? {}) as Record<string, string>)
    return new Response(r.status === 204 ? null : r.body, { status: r.status })
  }
}
