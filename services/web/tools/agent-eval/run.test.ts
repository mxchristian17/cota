import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Route } from '@playwright/test'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CASES } from '../../src/agent/eval/cases'
import { CassetteReplay, type Cassette } from '../../src/agent/eval/replayProvider'
import { CassetteCapture } from './capture'
import { upsert, writeManifest, type ManifestRecord } from './manifest'
import { memoryUsageStore, QuotaTracker, type Clock } from './quotas'
import { dryRunLines, freePort, LiveGate, main, modelUrlPattern, promote, ReplayGate } from './run'
import { newState, saveState } from './state'

const KEY = 'live-key-0123456789abcdef'

/** Registro completo de manifiesto con lo que cada test cambia. */
const record = (over: Partial<ManifestRecord>): ManifestRecord => ({
  runId: 'r1',
  date: '2026-12-01T10:00:00.000Z',
  commit: 'abc',
  appVersion: '1',
  brand: 'Cota',
  provider: 'gemini',
  model: 'm',
  via: 'browser',
  case: 'x',
  title: 'X',
  category: 'draw2d',
  rep: 1,
  prompt: 'p',
  status: 'passed',
  score: { passed: 1, total: 1 },
  calls: 3,
  tokens: { input: 1, output: 1 },
  toolErrors: 0,
  durationSec: 30,
  video: null,
  videoSha256: null,
  thumb: null,
  size: '1920x1080',
  guards: [],
  videoCase: true,
  showcase: false,
  rating: { stars: null, note: '' },
  ...over,
})

interface FakeRoute {
  route: Route
  calls: string[]
}

function fakeRoute(o: { method?: string; url?: string; body?: string; status?: number; text?: string; headers?: Record<string, string>; fetchFails?: boolean } = {}): FakeRoute {
  const calls: string[] = []
  const res = { status: () => o.status ?? 200, text: async () => o.text ?? '{"candidates":[],"usageMetadata":{"promptTokenCount":50,"candidatesTokenCount":5}}', headers: () => o.headers ?? {} }
  const route = {
    request: () => ({ method: () => o.method ?? 'POST', url: () => o.url ?? 'https://generativelanguage.googleapis.com/v1beta/models/m:generateContent', postData: () => o.body ?? '{}', headers: () => ({ 'x-goog-api-key': KEY }) }),
    continue: async () => void calls.push('continue'),
    abort: async (e?: string) => void calls.push(`abort${e ? `:${e}` : ''}`),
    fetch: async () => {
      if (o.fetchFails) throw new Error('net')
      calls.push('fetch')
      return res
    },
    fulfill: async (f: { status?: number; response?: { status: () => number }; body?: string }) => void calls.push(`fulfill:${f.status ?? f.response?.status()}`),
  }
  return { route: route as unknown as Route, calls }
}

const clock = (): Clock => {
  let t = Date.parse('2026-12-01T15:00:00Z')
  return { now: () => t, sleep: async (ms) => void (t += ms) }
}

function gate(over: { budget?: number; rpd?: number; server?: boolean } = {}) {
  const capture = new CassetteCapture({ case: 'x', provider: 'gemini', model: 'm', recordedAt: '2026-12-01' }, [KEY])
  const quota = new QuotaTracker('k', { rpm: 0, rpd: over.rpd ?? 0, tpm: 0, tpd: 0, resetTz: 'UTC' }, memoryUsageStore(), clock())
  const g = new LiveGate(modelUrlPattern('gemini'), { budget: over.budget ?? 5, quota, capture, server: !!over.server }, 10)
  return { g, capture, quota }
}

describe('Llamadas al modelo en vivo (LiveGate)', () => {
  it('reenvía, graba sin la key, cuenta la cuota y devuelve la respuesta a la página', async () => {
    const { g, capture, quota } = gate()
    const r = fakeRoute()
    await g.handle(r.route)
    expect(r.calls).toEqual(['fetch', 'fulfill:200'])
    expect(capture.calls).toBe(1)
    expect(quota.today()).toMatchObject({ requests: 1, tokens: 55 })
    expect(JSON.stringify(capture.toCassette())).not.toContain(KEY)
    const pre = fakeRoute({ method: 'OPTIONS' })
    await g.handle(pre.route)
    expect(pre.calls).toEqual(['continue'])
  })

  it('al pasar el tope del caso retiene el pedido hasta el Stop y lo corta', async () => {
    const { g } = gate({ budget: 1 })
    await g.handle(fakeRoute().route)
    const extra = fakeRoute()
    const pending = g.handle(extra.route)
    await new Promise((r) => setTimeout(r, 0))
    expect(g.stopReason()).toBe('budget')
    g.release()
    await pending
    expect(extra.calls).toEqual(['abort'])
    const after = fakeRoute()
    await g.handle(after.route) // ya frenado: nada más sale
    expect(after.calls).toEqual(['abort'])
  })

  it('sin cuota hoy: corte limpio con la hora de reinicio', async () => {
    const { g } = gate({ rpd: 1 })
    await g.handle(fakeRoute().route)
    const r = fakeRoute()
    await g.handle(r.route)
    expect(g.stopReason()).toBe('quota')
    expect(g.resumeAt).toBe(Date.parse('2026-12-02T00:00:00Z'))
    expect(r.calls).toEqual(['abort'])
  })

  it('un 429 de cuota diaria corta la corrida; uno corto no', async () => {
    const short = gate()
    await short.g.handle(fakeRoute({ status: 429, text: '{"error":{"message":"per minute"}}', headers: { 'retry-after': '5' } }).route)
    expect(short.g.stopReason()).toBeNull()
    const daily = gate()
    const r = fakeRoute({ status: 429, text: 'free-models-per-day exceeded' })
    await daily.g.handle(r.route)
    expect(r.calls).toEqual(['fetch', 'fulfill:429'])
    expect(daily.g.stopReason()).toBe('quota')
  })

  it('error de red: el caso queda interrumpido', async () => {
    const { g } = gate()
    const r = fakeRoute({ fetchFails: true })
    await g.handle(r.route)
    expect(r.calls).toEqual(['abort:failed'])
    expect(g.stopReason()).toBe('network')
    expect(g.networkError).toBe('net')
  })

  it('modo servidor: graba /api/agent/step como chat.completions', async () => {
    const { g, capture } = gate({ server: true })
    await g.handle(fakeRoute({ url: 'http://127.0.0.1:1/api/agent/step', text: '{"text":"Done","tool_calls":[],"usage":{"input":3,"output":1}}' }).route)
    expect(capture.toCassette().interactions[0].body).toMatchObject({ choices: [{ message: { content: 'Done' } }] })
  })
})

describe('Replay en el navegador (ReplayGate) y URLs', () => {
  it('el cassette contesta en orden; lo que sobra es divergencia', async () => {
    const k: Cassette = { version: 1, case: 'x', provider: 'gemini', model: 's', source: 'synthetic', recordedAt: '2026-12-01', interactions: [{ sent: [], body: { candidates: [] } }] }
    const g = new ReplayGate(new CassetteReplay(k))
    const a = fakeRoute()
    await g.handle(a.route)
    expect(a.calls).toEqual(['fulfill:200'])
    const b = fakeRoute()
    await g.handle(b.route)
    expect(b.calls).toEqual(['fulfill:409'])
    expect(g.replay.divergence()).toContain('more than the 1 time(s) recorded')
    const pre = fakeRoute({ method: 'OPTIONS' })
    await g.handle(pre.route)
    expect(pre.calls).toEqual(['continue'])
    expect(g.stopReason()).toBeNull()
    g.release()
  })

  it('patrones por proveedor', () => {
    expect(modelUrlPattern('gemini').test('https://generativelanguage.googleapis.com/v1beta/models/x:generateContent')).toBe(true)
    expect(modelUrlPattern('anthropic').test('https://api.anthropic.com/v1/messages')).toBe(true)
    expect(modelUrlPattern('openrouter').test('https://openrouter.ai/api/v1/chat/completions')).toBe(true)
    expect(modelUrlPattern('openrouter').test('https://evil.test/api/v1/chat/completions')).toBe(false)
    expect(modelUrlPattern('compatible', 'https://api.z.ai/api/paas/v4/').test('https://api.z.ai/api/paas/v4/chat/completions')).toBe(true)
    expect(modelUrlPattern('compatible').test('https://any.test/v1/chat/completions?x=1')).toBe(true)
    expect(modelUrlPattern('glm').test('https://api.z.ai/api/paas/v4/chat/completions')).toBe(true)
    expect(modelUrlPattern('glm').test('https://api.z.ai/api/coding/paas/v4/chat/completions')).toBe(false)
    expect(modelUrlPattern('kimi').test('https://api.moonshot.ai/v1/chat/completions')).toBe(true)
    expect(modelUrlPattern('server').test('http://127.0.0.1:4173/api/agent/step')).toBe(true)
  })

  it('puerto libre', async () => {
    expect(await freePort()).toBeGreaterThan(0)
  })
})

describe('Comandos del runner', () => {
  let dir = ''
  const lines: string[] = []
  const log = (l: string) => void lines.push(l)
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'run-'))
    lines.length = 0
  })
  afterEach(async () => rm(dir, { recursive: true, force: true }))

  it('ayuda, comando desconocido y opciones inválidas', async () => {
    expect(await main(['nope'], {}, log)).toBe(2)
    expect(await main(['live', '--help'], {}, log)).toBe(0)
    expect(lines.at(-1)).toContain('npm run agent:eval:live')
    expect(await main(['live', '--wat'], {}, log)).toBe(1)
    expect(lines.at(-1)).toBe('Error: Unknown option --wat')
  })

  it('en vivo: se niega en CI y sin la key', async () => {
    const args = ['live', '--provider', 'gemini', '--model', 'm', '--out', dir]
    expect(await main(args, { CI: 'true' }, log)).toBe(2)
    expect(lines.at(-1)).toContain('Live runs are local only')
    expect(await main(args, {}, log)).toBe(2)
    expect(lines.at(-1)).toContain('Set COTA_EVAL_KEY_GEMINI')
    expect(await main([...args, '--resume'], { COTA_EVAL_KEY_GEMINI: KEY }, log)).toBe(2)
    expect(lines.at(-1)).toBe('Nothing to resume for this provider and model.')
  })

  it('--dry-run estima los pedidos contra la cuota de hoy (sin key, sin navegador)', async () => {
    expect(await main(['live', '--provider', 'gemini', '--model', 'gemini-3.5-flash', '--dry-run', '--out', dir], {}, log)).toBe(0)
    // Los casos de sub-agentes van en días aparte: sólo corren si se piden por id.
    expect(lines[0]).toBe(`Pending: ${CASES.filter((c) => c.category !== 'subagents').length} case run(s).`)
    expect(lines[2]).toMatch(/Quota gemini\/gemini-3\.5-flash: 20 of 20 requests left today; resets at /)
    expect(lines.join('\n')).not.toContain(KEY)
  })

  it('--dry-run al retomar usa lo medido y lo pendiente', async () => {
    const s = newState({ provider: 'zai', model: 'glm', via: 'browser', size: '1920x1080', reps: 1, cases: ['2d-gasket', '2d-slot'] }, 'r-zai')
    await mkdir(join(dir, 'r-zai'))
    await saveState(join(dir, 'r-zai'), s)
    await writeManifest(join(dir, 'r-zai'), upsert({ version: 1, runId: 'r-zai', records: [] }, record({ case: '2d-gasket', rep: 9, status: 'failed', calls: 3 })), '')
    expect(await main(['live', '--provider', 'zai', '--model', 'glm', '--resume', '--dry-run', '--rpm', '6', '--out', dir], {}, log)).toBe(0)
    expect(lines[0]).toBe('Pending: 2 case run(s).')
    expect(lines[2]).toContain('no published daily limit')
    expect(lines[3]).toBe('About 2 of 2 case run(s) fit today.')
  })

  it('dryRunLines: cuántos casos entran con la cuota que queda', () => {
    const q = new QuotaTracker('k', { rpm: 0, rpd: 10, tpm: 0, tpd: 0, resetTz: 'UTC' }, memoryUsageStore(), clock())
    const items = ['2d-gasket', '3d-flange', '2d-slot'].map((c) => ({ case: c, rep: 1, status: 'pending' as const, attempts: 0 }))
    const out = dryRunLines(items, q, new Map([['2d-gasket', 4]]))
    expect(out[3]).toMatch(/^About [12] of 3 case run\(s\) fit today\.$/)
  })

  it('--promote copia los cassettes de los casos que pasaron, salvo los que parecen llevar una key', async () => {
    const run = join(dir, 'r1')
    await mkdir(join(run, 'cassettes'), { recursive: true })
    const k = (id: string, text = 'Done.'): Cassette => ({ version: 1, case: id, provider: 'gemini', model: 'm', source: 'live', recordedAt: '2026-12-01', interactions: [{ sent: [], body: { candidates: [{ content: { parts: [{ text }] } }] } }] })
    await writeFile(join(run, 'cassettes', '2d-gasket-r2.json'), JSON.stringify(k('2d-gasket')))
    await writeFile(join(run, 'cassettes', '2d-slot-r1.json'), JSON.stringify(k('2d-slot', KEY)))
    const rec = (c: string, rep: number, status: ManifestRecord['status']) => record({ case: c, rep, status })
    let m = { version: 1, runId: 'r1', records: [] as ManifestRecord[] }
    for (const r of [rec('2d-gasket', 1, 'failed'), rec('2d-gasket', 2, 'passed'), rec('2d-slot', 1, 'passed'), rec('3d-tube', 1, 'passed'), rec('unknown', 1, 'passed')]) m = upsert(m, r)
    await writeManifest(run, m, '')
    const target = join(dir, 'target')
    await mkdir(target)
    expect(await promote({ promote: 'r1', out: dir, cases: [] }, log, target, { COTA_EVAL_KEY_GEMINI: KEY })).toBe(0)
    expect(await readdir(target)).toEqual(['2d-gasket.json'])
    expect(JSON.parse(await readFile(join(target, '2d-gasket.json'), 'utf8')).source).toBe('live')
    expect(lines).toContain('  2d-slot: skipped (looks like it contains a key)')
    expect(lines).toContain('  3d-tube: skipped (no cassette)')
    expect(await promote({ promote: join(dir, 'none'), out: dir, cases: [] }, log, target)).toBe(2)
  })

  it('index copia el índice liviano a la carpeta indicada', async () => {
    const run = join(dir, 'r1')
    await mkdir(run)
    await writeManifest(run, { version: 1, runId: 'r1', records: [] }, '# r\n')
    expect(await main(['index', run, '--index-dir', join(dir, 'idx')], {}, log)).toBe(0)
    expect(await readFile(join(dir, 'idx', 'r1', 'report.md'), 'utf8')).toBe('# r\n')
    expect(await main(['index', run], {}, log)).toBe(2)
    expect(await main(['index', run], { COTA_EVAL_INDEX_DIR: join(dir, 'idx2') }, log)).toBe(0)
  })
})
