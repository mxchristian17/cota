import { afterEach, describe, expect, it, vi } from 'vitest'
import '../render/csg'
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { BRIDGE, browserFetch } from '../test/bridgeHarness'
import { scriptDeps, scriptHost } from '../test/scriptingHarness'
import { connectExternal, type ExternalStatus } from './external'
import { createScriptingApi, type CotaApi, type ScriptCallResult } from './scriptingApi'
import { runTool } from './tools'

/**
 * La guía pública de `window.cota` (`docs/guides/scripting.md`): cada ejemplo corre tal cual. Los bloques ```js del
 * navegador corren con `cota` sobre el motor de los tests; el script de Node (el bloque que empieza con
 * `// <nombre>.mjs`) corre con node contra el puente MCP, sin red externa.
 */
const GUIDE = ['docs/guides/scripting.md', 'docs/scripting.md'].map((p) => fileURLToPath(new URL(`../../../../${p}`, import.meta.url))).find((p) => existsSync(p))

const blocks = (md: string) => [...md.matchAll(/```js\n([\s\S]*?)```/g)].map((m) => m[1])
const titleOf = (code: string) => code.split('\n', 1)[0].replace(/^\/\/ /, '')
const isNode = (code: string) => /^\/\/ \S+\.mjs\b/.test(code)

type Check = (r: { cota: CotaApi; h: ReturnType<typeof scriptHost>['h']; results: ScriptCallResult[]; logs: string[] }) => Promise<void> | void
const count = (h: ReturnType<typeof scriptHost>['h'], type: string) => h.doc.entities.filter((e) => e.type === type).length

/** Lo que tiene que pasar en cada ejemplo del navegador (para que un ejemplo que no hace nada no pase). */
const RESULT: Record<string, Check> = {
  'A plate, then undo it': ({ h, logs }) => {
    expect(logs).toEqual(['true 2'])
    expect(h.doc.entities).toHaveLength(0)
  },
  'Listen to changes': ({ logs }) => {
    expect(logs[0]).toMatch(/^drawing changed, revision \d+$/)
    expect(logs[1]).toMatch(/^run_commands ok [\w-]+$/)
    expect(logs).toHaveLength(2)
  },
  'Bolt circle': ({ h }) => expect(count(h, 'CIRCLE')).toBe(10),
  'Color the small holes': ({ h }) => expect(h.doc.entities.map((e) => e.color ?? null)).toEqual(['#ff0000', '#ff0000', null]),
  'Change a solid by its parameters': async ({ cota, h, logs }) => {
    expect(logs[0]).toContain('BOX origin=0,0,0 width=40 depth=30 height=20')
    expect((await cota.describe(h.doc.entities[0].id)).text).toContain('height=35')
  },
  'Failures are results': ({ results, logs }) => {
    expect(results.map((r) => r.ok)).toEqual([false, false])
    expect(logs[0]).toMatch(/^false .*OPTIONS is not allowed for the agent: it changes the application settings\./s)
    expect(logs[1]).toBe('Invalid arguments for set_params: value must be a number, got string.')
  },
}

let cleanup: Array<() => void> = []
afterEach(() => {
  for (const c of cleanup) c()
  cleanup = []
  vi.unstubAllGlobals()
})

describe('Guía de scripting: cada ejemplo corre tal cual', () => {
  const md = GUIDE ? readFileSync(GUIDE, 'utf8') : ''
  const browser = blocks(md).filter((b) => !isNode(b))

  it('la guía existe y cada ejemplo del navegador tiene su resultado esperado', () => {
    expect(GUIDE).toBeDefined()
    expect(browser.map(titleOf).sort()).toEqual(Object.keys(RESULT).sort())
    expect(blocks(md).filter(isNode)).toHaveLength(1)
  })

  for (const code of browser) {
    it(titleOf(code), async () => {
      const t = scriptHost()
      const cota = createScriptingApi(scriptDeps(t))
      const results: ScriptCallResult[] = []
      // Lo que el ejemplo ve como `cota`: la API, guardando cada resultado (todos deben salir bien salvo que el caso diga).
      const spy = new Proxy(cota, {
        get: (api, key: keyof CotaApi) => {
          const v = api[key]
          return typeof v === 'function' && !['on', 'off', 'tools'].includes(key) ? (...a: unknown[]) => (v as (...x: unknown[]) => Promise<ScriptCallResult>)(...a).then((r) => (results.push(r), r)) : v
        },
      })
      const logs: string[] = []
      const console = { log: (...a: unknown[]) => logs.push(a.map((x) => (Array.isArray(x) ? x.join(',') : String(x))).join(' ')) }
      const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor as new (...args: string[]) => (...a: unknown[]) => Promise<void>
      await new AsyncFunction('cota', 'console', code)(spy, console)
      const name = titleOf(code)
      if (name !== 'Failures are results') expect(results.filter((r) => !r.ok)).toEqual([])
      await RESULT[name]({ cota, h: t.h, results, logs })
    })
  }

  it('el script de Node maneja Cota por el puente MCP (sin red externa)', async () => {
    const code = blocks(md).find(isNode)!
    const dir = mkdtempSync(join(tmpdir(), 'cota-script-'))
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }))
    const file = join(dir, 'cota-script.mjs')
    writeFileSync(file, code)
    const port = 18000 + Math.floor(Math.random() * 500)
    const child = spawn(process.execPath, [file], { env: { ...process.env, COTA_BRIDGE: BRIDGE, COTA_PORT: String(port) } })
    cleanup.push(() => child.kill())
    let [stdout, stderr] = ['', '']
    child.stdout.on('data', (d) => (stdout += d))
    child.stderr.on('data', (d) => (stderr += d))
    const exited = new Promise<number | null>((resolve) => child.on('exit', resolve))

    // Cota en el navegador: se conecta al puente que arrancó el script y atiende con el motor.
    const t = scriptHost()
    vi.stubGlobal('fetch', browserFetch('http://localhost:5173'))
    const status: ExternalStatus[] = []
    const stop = connectExternal(port, { onStatus: (s) => status.push(s), run: (name, args) => runTool(t.host, name, args), approve: async () => true })
    cleanup.push(stop)

    expect(await exited, stderr).toBe(0)
    expect(stderr).toContain('listening on http://127.0.0.1')
    expect(stdout).toMatch(/^OK\n/)
    expect(stdout).toContain('8 object(s); showing 1–3:')
    expect(count(t.h, 'CIRCLE')).toBe(8)
    expect(status).toContain('connected')
  }, 40_000)
})
