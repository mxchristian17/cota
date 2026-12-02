import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { CASSETTES } from '../../src/agent/eval/cassettes'
import { readManifest, sha256File } from './manifest'
import { WEB_ROOT } from './options'
import { main } from './run'
import { loadState } from './state'

/**
 * El runner de punta a punta en el navegador, con el build de producción: replay (con y sin video) y una corrida "en
 * vivo" contra un proveedor OpenAI-compatible simulado en 127.0.0.1 (sin keys reales ni red). Lento (abre Chromium y
 * graba): sólo con COTA_EVAL_BROWSER_TESTS=1, en una máquina con Xvfb, ffmpeg y xdotool. Nunca en CI.
 */
const enabled = process.env.COTA_EVAL_BROWSER_TESTS === '1' && !process.env.CI

type Json = Record<string, unknown>
type Part = { text?: string; thought?: boolean; functionCall?: { id?: string; name: string; args?: Json } }

/** Respuesta de Gemini de un cassette → la misma respuesta en chat.completions. */
function asOpenAi(body: unknown): unknown {
  const b = body as { candidates?: Array<{ content?: { parts?: Part[] } }>; usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number } }
  const parts = b.candidates?.[0]?.content?.parts ?? []
  const text = parts
    .filter((p) => p.text && !p.thought)
    .map((p) => p.text)
    .join('\n')
  const calls = parts.filter((p) => p.functionCall).map((p, i) => ({ id: p.functionCall!.id ?? `c${i}`, type: 'function', function: { name: p.functionCall!.name, arguments: JSON.stringify(p.functionCall!.args ?? {}) } }))
  return { choices: [{ message: { role: 'assistant', content: text || null, ...(calls.length ? { tool_calls: calls } : {}) } }], usage: { prompt_tokens: b.usageMetadata?.promptTokenCount ?? 0, completion_tokens: b.usageMetadata?.candidatesTokenCount ?? 0 } }
}

describe.runIf(enabled)('Runner en el navegador (build de producción)', () => {
  let dir = ''
  let server: Server
  let port = 0
  let served = 0
  const lines: string[] = []
  const log = (l: string) => void lines.push(l)
  // El índice va a una carpeta temporal: nunca al índice real del repositorio.
  const env = { ...process.env, COTA_EVAL_KEY_ZAI: 'fake-key-for-tests-0123456789', COTA_EVAL_INDEX_DIR: join(tmpdir(), 'eval-browser-index-unused') }
  const build = () => (existsSync(join(WEB_ROOT, 'dist', 'index.html')) ? ['--no-build'] : [])
  const replies = CASSETTES.get('2d-gasket')!.interactions.map((i) => asOpenAi(i.body))

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'eval-browser-'))
    server = createServer((req, res) => {
      req.resume()
      req.on('end', () => {
        const body = replies[served++ % replies.length]
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify(body))
      })
    })
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    port = (server.address() as { port: number }).port
  })
  afterAll(async () => {
    if (process.env.COTA_EVAL_BROWSER_LOG) await import('node:fs/promises').then((fs) => fs.writeFile(process.env.COTA_EVAL_BROWSER_LOG!, lines.join('\n')))
    server?.close()
    if (dir) await rm(dir, { recursive: true, force: true })
  })

  it('replay grabado: MP4 1080p, miniatura, manifiesto con sha256 e índice', async () => {
    const out = join(dir, 'replay')
    const code = await main(['replay', '--record', '--cases', '2d-gasket,3d-block-hole', '--out', out, '--index-dir', join(dir, 'idx'), ...build()], env, log)
    expect([code, lines.at(-1)]).toEqual([0, expect.stringContaining('2/2 passed in the browser')])
    const runId = lines.find((l) => l.startsWith('Replay '))!.split(' ')[1].replace(':', '')
    const m = (await readManifest(join(out, runId, 'manifest.json')))!
    expect(m.records.map((r) => [r.case, r.status, r.via])).toEqual([
      ['2d-gasket', 'passed', 'replay'],
      ['3d-block-hole', 'passed', 'replay'],
    ])
    for (const r of m.records) {
      expect(r.size).toBe('1920x1080')
      expect(await sha256File(join(out, r.video!))).toBe(r.videoSha256)
      expect(existsSync(join(out, r.thumb!))).toBe(true)
      // En el repo privado la marca salta (nunca candidato); en cota no hay guardas.
      for (const g of r.guards) expect(g).toMatch(/^brand@screen: /)
    }
    expect(existsSync(join(dir, 'idx', runId, 'manifest.md'))).toBe(true)
  }, 600_000)

  it('replay sin --record: headless, sin videos', async () => {
    const out = join(dir, 'replay-plain')
    expect(await main(['replay', '--cases', '2d-slot', '--out', out, '--no-build', '--mode', 'auto'], env, log)).toBe(0)
    const runId = lines.filter((l) => l.startsWith('Replay ')).at(-1)!.split(' ')[1].replace(':', '')
    expect((await readManifest(join(out, runId, 'manifest.json')))!.records[0]).toMatchObject({ status: 'passed', video: null })
  }, 300_000)

  it('en vivo con un proveedor simulado: corta por cuota, retoma sin repetir, graba el cassette sin la key', async () => {
    const out = join(dir, 'live')
    const args = ['live', '--provider', 'zai', '--model', 'fake-free', '--base-url', `http://127.0.0.1:${port}/v4`, '--cases', '2d-gasket', '--out', out, '--index-dir', join(dir, 'live-index'), '--no-build']
    served = 0
    expect(await main([...args, '--rpd', '1'], env, log)).toBe(4)
    expect(lines.some((l) => l.includes('--resume'))).toBe(true)
    const runId = lines.find((l) => l.startsWith('Run '))!.split(' ')[1].replace(':', '')
    let state = await loadState(join(out, runId))
    expect(state.items[0]).toMatchObject({ status: 'interrupted', attempts: 1 })
    expect((await readManifest(join(out, runId, 'manifest.json')))!.records[0]).toMatchObject({ status: 'interrupted', showcase: false })

    served = 0
    const resumed = await main([...args, '--resume', runId, '--rpd', '50'], env, log)
    expect([resumed, lines.slice(-4)]).toEqual([0, expect.anything()])
    state = await loadState(join(out, runId))
    expect(state.items[0]).toMatchObject({ status: 'done', outcome: 'passed', attempts: 2 })
    const m = (await readManifest(join(out, runId, 'manifest.json')))!
    expect(m.records[0]).toMatchObject({ status: 'passed', provider: 'zai', via: 'browser', calls: 3 })
    expect(existsSync(join(out, m.records[0].video!))).toBe(true)
    expect(existsSync(join(dir, 'live-index', runId, 'manifest.json'))).toBe(true)
    const cassette = await readFile(join(out, runId, 'cassettes', '2d-gasket-r1.json'), 'utf8')
    expect(JSON.parse(cassette)).toMatchObject({ provider: 'compatible', source: 'live', baseUrl: `http://127.0.0.1:${port}/v4` })
    for (const f of [cassette, await readFile(join(out, runId, 'manifest.json'), 'utf8'), await readFile(join(out, 'quota-usage.json'), 'utf8'), lines.join('\n')]) expect(f).not.toContain(env.COTA_EVAL_KEY_ZAI)
    expect(await main([...args, '--resume', runId], env, log)).toBe(0) // ya terminada: nada que retomar
    expect(lines.at(-1)).toContain(`Nothing pending in run ${runId}`)
  }, 600_000)
})
