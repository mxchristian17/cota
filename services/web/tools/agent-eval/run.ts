import { spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { join, relative, resolve } from 'node:path'
import type { Route } from '@playwright/test'
import { OPENAI_BASE } from '../../src/agent/providers'
import { DRAWING_EXT } from '../../src/core/io/paths'
import { CassetteReplay, parseCassette, REPLAY_KEY, type Cassette, type ReplayProviderId } from '../../src/agent/eval/replayProvider'
import type { EvalCase } from '../../src/agent/eval/cases/types'
import type { EvalOutcome } from '../../src/agent/eval/harness'
import { caseById, judgeCassette, seedDocument, selectCases } from '../../src/agent/eval/live.eval'
import { CassetteCapture } from './capture'
import { denylistCommand } from './denylistHashes'
import { isShowcase, readManifest, runReport, sha256File, upsert, writeIndex, writeManifest, type Manifest, type ManifestRecord, type RecordStatus } from './manifest'
import { parseArgs, providerSetup, refuseInCi, REPO_ROOT, usage, WEB_ROOT, type Command, type RunOptions } from './options'
import { defaultLimits, estimateCalls, fileUsageStore, isDailyQuota, QuotaTracker, quotaKey, retryAfterMs } from './quotas'
import { checkDeps, output, runToEnd, ScreenRecording, VirtualDisplay, videoSeconds } from './recorder'
import { containsSecret, ScreenGuard, secretsFromEnv } from './screenGuards'
import { BrowserSession, type ModelGate, type ServerLogin, type SessionConfig, type TurnEnd } from './session'
import { findResumable, itemKey, markDone, markInterrupted, markStarted, newRunId, newState, pending, saveState, type RunItem } from './state'

/**
 * Runner de la eval del agente en el navegador. `main` despacha los comandos de `cli.ts`:
 * - `live`: corrida en vivo con niveles gratuitos, siempre grabada, con cuotas, retoma, cassettes y manifiesto;
 * - `replay`: los cassettes en el navegador (sin cuota); con `--record`, grabados igual que en vivo;
 * - `index`: copia el índice liviano de una corrida a la carpeta de índice;
 * - `denylist`: regenera los hashes de la lista de la competencia.
 */

export type Log = (line: string) => void

export const CASSETTE_DIR = join(WEB_ROOT, 'src', 'agent', 'eval', 'cassettes')

/** Un turno del caso no puede tardar más que esto (las esperas por cuota cortan antes, a los 10 min). */
const TURN_TIMEOUT_MS = 30 * 60_000

/** Motivos por los que un caso queda `interrupted` (se vuelve a correr al retomar). */
const INTERRUPTS = new Set(['quota', 'wait', 'timeout', 'network'])
/** Motivos que además cortan la corrida (sin cuota hoy no tiene sentido seguir). */
const RUN_CUTS = new Set(['quota', 'wait'])

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** URL de las llamadas al modelo que intercepta el runner. */
export function modelUrlPattern(provider: ReplayProviderId | 'server', baseUrl?: string): RegExp {
  if (provider === 'server') return /\/api\/agent\/step(?:\?|$)/
  if (provider === 'gemini') return /^https:\/\/generativelanguage\.googleapis\.com\//
  if (provider === 'anthropic') return /^https:\/\/api\.anthropic\.com\//
  const base = (baseUrl?.trim() || OPENAI_BASE[provider] || '').replace(/\/+$/, '')
  return base ? new RegExp(`^${escapeRe(base)}/chat/completions(?:\\?|$)`) : /\/chat\/completions(?:\?|$)/
}

interface GateDeps {
  budget: number
  quota: QuotaTracker
  capture: CassetteCapture
  server: boolean
}

/**
 * Llamadas al modelo en vivo: espera su turno de cuota, reenvía el pedido al proveedor (desde Node, con las cabeceras
 * de la app), graba la respuesta y la devuelve a la página. Al llegar al tope del caso o sin cuota, retiene el pedido
 * hasta que el runner aprieta *Stop* (así la app no muestra un error de red) y lo corta.
 */
export class LiveGate implements ModelGate {
  private calls = 0
  private reason: string | null = null
  private held: Array<() => void> = []
  resumeAt?: number
  /** Por qué falló el pedido al proveedor (error de red), para el detalle del caso. */
  networkError?: string

  constructor(
    readonly pattern: RegExp,
    private readonly d: GateDeps,
    private readonly holdMs = 20_000,
  ) {}

  stopReason = (): string | null => this.reason

  release = (): void => {
    for (const r of this.held.splice(0)) r()
  }

  private async hold(route: Route): Promise<void> {
    await new Promise<void>((r) => {
      this.held.push(r)
      setTimeout(r, this.holdMs)
    })
    await route.abort().catch(() => undefined)
  }

  private stop(reason: string, resumeAt?: number): void {
    this.reason ??= reason
    if (resumeAt !== undefined) this.resumeAt = resumeAt
  }

  handle = async (route: Route): Promise<void> => {
    const req = route.request()
    if (req.method() !== 'POST') return route.continue()
    if (this.reason) return this.hold(route)
    if (this.calls >= this.d.budget) {
      this.stop('budget')
      return this.hold(route)
    }
    const turn = await this.d.quota.acquire(this.d.capture.contextTokens)
    if (!turn.ok) {
      this.stop(turn.reason === 'daily' ? 'quota' : 'wait', turn.resumeAt)
      return this.hold(route)
    }
    this.calls++
    const body = req.postData() ?? ''
    let res: Awaited<ReturnType<Route['fetch']>>
    try {
      res = await route.fetch({ timeout: 180_000 })
    } catch (err) {
      this.networkError = (err as Error).message.split('\n')[0].slice(0, 200)
      this.stop('network')
      return route.abort('failed').catch(() => undefined)
    }
    const text = await res.text()
    const status = res.status()
    const used = this.d.server ? this.d.capture.addServerStep(body, status, text) : this.d.capture.addProvider(body, status, text)
    await this.d.quota.record(used.input + used.output)
    if (status === 429 || status === 503) {
      let parsed: unknown = text
      try {
        parsed = JSON.parse(text)
      } catch {
        /* cuerpo no JSON: se busca en el texto */
      }
      const t = await this.d.quota.throttled(status, retryAfterMs(res.headers(), parsed), isDailyQuota(status, parsed))
      if (t.cut) this.stop(t.reason === 'daily' ? 'quota' : 'wait', t.resumeAt)
    }
    await route.fulfill({ response: res, body: text })
  }
}

/** Replay en el navegador: el cassette contesta cada llamada (sin red, sin cuota, sin keys). */
export class ReplayGate implements ModelGate {
  readonly pattern: RegExp

  constructor(readonly replay: CassetteReplay) {
    this.pattern = modelUrlPattern(replay.cassette.provider, replay.cassette.baseUrl)
  }

  stopReason = (): null => null
  release = (): void => undefined

  handle = async (route: Route): Promise<void> => {
    const req = route.request()
    if (req.method() !== 'POST') return route.continue()
    const r = this.replay.respond(req.url(), req.postData() ?? '')
    await route.fulfill({ status: r.status, contentType: 'application/json', body: r.body })
  }
}

/** Puerto TCP libre en 127.0.0.1. */
export function freePort(): Promise<number> {
  return new Promise((resolvePort, reject) => {
    const srv = createServer()
    srv.once('error', reject)
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address()
      srv.close(() => (addr && typeof addr === 'object' ? resolvePort(addr.port) : reject(new Error('no port'))))
    })
  })
}

const VITE = (): string => join(WEB_ROOT, 'node_modules', 'vite', 'bin', 'vite.js')

/** Build de producción y `vite preview` en un puerto libre (sin overlays de desarrollo). */
async function startPreview(opts: RunOptions, log: Log): Promise<{ url: string; proc: ChildProcess }> {
  if (opts.build) {
    log('Building the app (vite build)…')
    await runToEnd(process.execPath, [VITE(), 'build', '--logLevel', 'error'], { cwd: WEB_ROOT })
  } else if (!existsSync(join(WEB_ROOT, 'dist', 'index.html'))) throw new Error('--no-build needs an existing build in services/web/dist')
  const port = await freePort()
  const proc = spawn(process.execPath, [VITE(), 'preview', '--port', String(port), '--strictPort', '--host', '127.0.0.1'], {
    cwd: WEB_ROOT,
    env: { ...process.env, API_PROXY_TARGET: opts.apiUrl },
    stdio: 'ignore',
  })
  const url = `http://127.0.0.1:${port}/`
  const end = Date.now() + 60_000
  for (;;) {
    if (proc.exitCode !== null) throw new Error('vite preview exited')
    const ok = await fetch(url)
      .then((r) => r.ok)
      .catch(() => false)
    if (ok) return { url, proc }
    if (Date.now() > end) throw new Error('vite preview did not answer')
    await new Promise((r) => setTimeout(r, 300))
  }
}

interface Runtime {
  url: string
  display: VirtualDisplay | null
  stop: () => Promise<void>
}

async function startRuntime(opts: RunOptions, log: Log): Promise<Runtime> {
  const preview = await startPreview(opts, log)
  let display: VirtualDisplay | null = null
  try {
    display = opts.record ? await VirtualDisplay.start(opts.size) : null
  } catch (err) {
    preview.proc.kill()
    throw err
  }
  return {
    url: preview.url,
    display,
    stop: async () => {
      await display?.stop()
      preview.proc.kill()
    },
  }
}

/** Commit (con `-dirty` si hay cambios) y versión de la app. */
async function appInfo(): Promise<{ commit: string; appVersion: string }> {
  const commit = ((await output('git', ['-C', REPO_ROOT, 'rev-parse', '--short', 'HEAD'])) ?? 'unknown').trim()
  const dirty = ((await output('git', ['-C', REPO_ROOT, 'status', '--porcelain'])) ?? '').trim() ? '-dirty' : ''
  const pkg = JSON.parse(await readFile(join(WEB_ROOT, 'package.json'), 'utf8')) as { version?: string }
  return { commit: commit + dirty, appVersion: pkg.version ?? '' }
}

interface CaseContext {
  opts: RunOptions
  runId: string
  runDir: string
  rt: Runtime
  secrets: string[]
  info: { commit: string; appVersion: string; provider: string; model: string; via: ManifestRecord['via'] }
  /** Configuración de la app y llamada al modelo para el caso. */
  session: (c: EvalCase) => { agent: SessionConfig['agent']; key?: string; server?: ServerLogin; gate: ModelGate; capture: CassetteCapture | null; cassette: Cassette | null }
  log: Log
}

export interface CaseResult {
  record: ManifestRecord
  /** Corte de la corrida (cuota o espera larga) con la hora para retomar. */
  cut: { reason: string; resumeAt?: number } | null
  /** Una guarda vio una key o un email. */
  fatal: boolean
}

const statusOf = (end: TurnEnd, outcome: EvalOutcome | null, divergence: string | null): RecordStatus => {
  if (INTERRUPTS.has(end) || end === 'guard') return 'interrupted'
  if (divergence) return 'diverged'
  return outcome?.status ?? 'error'
}

/** Un caso y repetición en el navegador: semilla, grabación, turno, veredicto con el harness y registro. */
export async function runCase(cx: CaseContext, c: EvalCase, rep: number, attempt: number): Promise<CaseResult> {
  const { opts, rt, runDir, log } = cx
  const s = cx.session(c)
  const guard = new ScreenGuard({ secrets: cx.secrets })
  const seed = await seedDocument(c)
  const base = `${c.id}-r${rep}`
  await mkdir(join(runDir, 'videos'), { recursive: true })
  await mkdir(join(runDir, 'thumbs'), { recursive: true })
  const raw = join(runDir, 'videos', `${base}.capture.mkv`)
  const started = Date.now()
  const session = await BrowserSession.open({ url: rt.url, size: opts.size, display: rt.display, chrome: opts.chrome, agent: s.agent, key: s.key, server: s.server, gate: s.gate, guard })
  let recording: ScreenRecording | null = null
  // Se asignan en el try: si algo falla, el caso termina con la excepción.
  let recSeconds: number
  let end: TurnEnd
  let brand: string
  try {
    await session.openSeed(`${c.id}${DRAWING_EXT}`, seed)
    guard.reset() // lo de la preparación no sale en el video
    recording = rt.display ? await ScreenRecording.start(rt.display, raw, opts.encode.fps) : null
    await new Promise((r) => setTimeout(r, 800))
    guard.check(await session.scanScreen())
    guard.check(c.prompt, 'prompt')
    end = await session.playTurn(c.prompt, TURN_TIMEOUT_MS)
    if (end === 'done' || end === 'budget') await session.endScene(c.category === 'solids')
    guard.check(await session.scanScreen())
    brand = await session.brand()
    // La captura termina antes de cerrar el navegador (si no, el video acaba en negro).
    recSeconds = (await recording?.stop()) ?? 0
  } catch (err) {
    await recording?.discard()
    throw err
  } finally {
    await session.close()
  }
  const cassette = s.cassette ?? s.capture!.toCassette()
  const interrupted = INTERRUPTS.has(end) || guard.fatal
  const outcome = interrupted ? null : await judgeCassette(c, cassette)
  for (const t of outcome?.tools ?? []) guard.check(JSON.stringify(t.args), 'reply')
  if (outcome) guard.check(outcome.reply, 'reply')
  const divergence = s.gate instanceof ReplayGate ? s.gate.replay.divergence() : null
  const status = statusOf(end, outcome, divergence)

  let video: string | null = null
  let sha: string | null = null
  let thumb: string | null = null
  let durationSec = (Date.now() - started) / 1000
  if (recording && guard.fatal) await recording.discard()
  else if (recording) {
    const name = status === 'interrupted' ? `${base}-a${attempt}-partial` : base
    const mp4 = join(runDir, 'videos', `${name}.mp4`)
    const jpg = join(runDir, 'thumbs', `${name}.jpg`)
    await recording.finish(mp4, opts.encode, { path: jpg, atSec: Math.max(0, recSeconds - 1.5) })
    durationSec = (await videoSeconds(mp4)) || recSeconds
    video = relative(opts.out, mp4)
    sha = await sha256File(mp4)
    thumb = existsSync(jpg) ? relative(opts.out, jpg) : null
  }
  if (!guard.fatal && s.capture) {
    await mkdir(join(runDir, 'cassettes'), { recursive: true })
    await writeFile(join(runDir, 'cassettes', `${base}.json`), JSON.stringify(cassette, null, 2) + '\n')
  }
  const record: ManifestRecord = {
    runId: cx.runId,
    date: new Date(started).toISOString(),
    ...cx.info,
    brand,
    case: c.id,
    title: c.title,
    category: c.category,
    rep,
    prompt: c.prompt,
    status,
    score: { passed: outcome?.checks.filter((r) => r.pass).length ?? 0, total: outcome?.checks.length ?? 0 },
    calls: outcome?.calls ?? cassette.interactions.length,
    tokens: outcome?.tokens ?? { input: 0, output: 0 },
    toolErrors: outcome?.tools.filter((t) => t.isError).length ?? 0,
    durationSec: Math.round(durationSec * 10) / 10,
    video,
    videoSha256: sha,
    thumb,
    size: `${opts.size.width}x${opts.size.height}`,
    guards: guard.summary(),
    videoCase: c.video,
    showcase: false,
    rating: { stars: null, note: '' },
    ...(divergence || outcome?.detail || end !== 'done' ? { detail: [end !== 'done' ? `turn: ${end}` : '', s.gate instanceof LiveGate ? (s.gate.networkError ?? '') : '', divergence ?? outcome?.detail ?? ''].filter(Boolean).join(' | ') } : {}),
  }
  record.showcase = isShowcase(record)
  if (opts.keepOnlyShowcase && !record.showcase && video) {
    await rm(join(opts.out, video), { force: true })
    record.video = null
  }
  log(`  ${base}: ${status}${record.showcase ? ' (showcase candidate)' : ''}${record.detail ? ` — ${record.detail}` : ''}`)
  const gate = s.gate instanceof LiveGate ? s.gate : null
  const cut = RUN_CUTS.has(end) ? { reason: end, ...(gate?.resumeAt ? { resumeAt: gate.resumeAt } : {}) } : null
  return { record, cut, fatal: guard.fatal }
}

/** Manifiesto, reporte e índice de la corrida después de cada caso (una corrida cortada queda al día). */
async function saveRun(cx: Pick<CaseContext, 'opts' | 'runDir' | 'log'>, m: Manifest, s: { provider: string; model: string; reps: number; cases: string[]; days: string[] }): Promise<void> {
  await writeManifest(cx.runDir, m, runReport(m, s))
  if (cx.opts.indexDir) await writeIndex(cx.runDir, cx.opts.indexDir).catch((err: Error) => cx.log(`  (index not updated: ${err.message})`))
}

const localTime = (ms: number): string => new Date(ms).toLocaleString()

/** `--dry-run`: pedidos estimados de lo pendiente contra lo que queda de cuota hoy. */
export function dryRunLines(items: readonly RunItem[], quota: QuotaTracker, measured: ReadonlyMap<string, number>): string[] {
  const budgets = items.map((i) => caseById(i.case)?.budget ?? 0)
  const est = items.map((i, k) => estimateCalls(budgets[k], measured.get(i.case)))
  const total = est.reduce((a, b) => a + b, 0)
  const left = quota.remainingToday()
  let fit = 0
  for (let sum = 0; fit < est.length && (left === null || sum + est[fit] <= left); fit++) sum += est[fit]
  return [
    `Pending: ${items.length} case run(s).`,
    `Estimated model requests: ${total} (worst case ${budgets.reduce((a, b) => a + b, 0)}, the sum of the case budgets).`,
    left === null
      ? `Quota ${quota.key}: no published daily limit (pass --rpd from the provider console). Spacing: ${quota.limits.rpm || '∞'} requests/min.`
      : `Quota ${quota.key}: ${left} of ${quota.limits.rpd} requests left today; resets at ${localTime(quota.nextReset())}.`,
    `About ${fit} of ${items.length} case run(s) fit today.`,
  ]
}

/** Llamadas medidas por caso en lo que ya se corrió (para estimar mejor al retomar). */
function measuredCalls(m: Manifest | null): Map<string, number> {
  const by = new Map<string, number[]>()
  for (const r of m?.records ?? []) if (r.status !== 'interrupted') by.set(r.case, [...(by.get(r.case) ?? []), r.calls])
  return new Map([...by].map(([k, v]) => [k, Math.round(v.reduce((a, b) => a + b, 0) / v.length)]))
}

async function live(opts: RunOptions, env: NodeJS.ProcessEnv, log: Log): Promise<number> {
  const provider = opts.provider!
  const setup = providerSetup(provider, opts.baseUrl)
  const key = env[setup.keyEnv]?.trim()
  if (!key && !opts.dryRun) {
    log(`Set ${setup.keyEnv} in this terminal (see the developer guide: how to get a free key). Keys never go in the repo.`)
    return 2
  }
  const cases = selectCases(opts.cases)
  await mkdir(opts.out, { recursive: true })
  const limits = { ...defaultLimits(provider, opts.model), ...opts.limits }
  const quota = new QuotaTracker(quotaKey(provider, opts.model), limits, await fileUsageStore(join(opts.out, 'quota-usage.json')))
  const plan = { provider, model: opts.model, via: opts.via, size: `${opts.size.width}x${opts.size.height}`, reps: opts.reps, cases: cases.map((c) => c.id) }
  const found = opts.resume ? await findResumable(opts.out, plan, typeof opts.resume === 'string' ? opts.resume : undefined) : null
  if (opts.resume && !found) {
    log('Nothing to resume for this provider and model.')
    return 2
  }
  let state = found?.state ?? newState(plan, newRunId(plan))
  const runDir = found?.dir ?? join(opts.out, state.runId)
  let manifest: Manifest = (await readManifest(join(runDir, 'manifest.json'))) ?? { version: 1, runId: state.runId, records: [] }
  const todo = pending(state, found ? opts.cases : [])
  if (!todo.length) {
    log(`Nothing pending in run ${state.runId}: see ${join(runDir, 'report.md')}`)
    return 0
  }
  if (opts.dryRun) {
    for (const l of dryRunLines(todo, quota, measuredCalls(manifest))) log(l)
    log(`Limits used: ${JSON.stringify({ rpm: limits.rpm, rpd: limits.rpd, tpm: limits.tpm, tpd: limits.tpd })} (${limits.note}).`)
    return 0
  }
  const deps = await checkDeps()
  if (deps.hint) {
    log(`Missing for recording: ${deps.missing.join(', ')}. Install with: ${deps.hint}`)
    return 2
  }
  await mkdir(runDir, { recursive: true })
  await saveState(runDir, state)
  log(`Run ${state.runId}: ${todo.length} case run(s) pending → ${runDir}`)
  const rt = await startRuntime(opts, log)
  const secrets = [...new Set([...secretsFromEnv(env), key!])]
  const password = randomBytes(12).toString('hex')
  const email = `eval-${Date.now()}@example.com`
  const cx: CaseContext = {
    opts,
    runId: state.runId,
    runDir,
    rt,
    secrets,
    info: { ...(await appInfo()), provider, model: opts.model, via: opts.via },
    log,
    session: (c) => {
      const server = opts.via === 'server'
      const meta = { case: c.id, provider: server ? ('compatible' as const) : (setup.app as ReplayProviderId), model: opts.model, baseUrl: server ? (setup.server.api_base ?? 'https://generativelanguage.googleapis.com/v1beta/openai') : setup.baseUrl, recordedAt: new Date().toISOString().slice(0, 10) }
      const capture = new CassetteCapture(meta, secrets)
      const gate = new LiveGate(modelUrlPattern(server ? 'server' : (setup.app as ReplayProviderId), setup.baseUrl), { budget: c.budget, quota, capture, server })
      return {
        agent: { provider: setup.app, model: opts.model, baseUrl: setup.baseUrl, mode: opts.mode },
        ...(server ? { server: { email, password, ai: { ...setup.server, model: opts.model, api_key: key! } } } : { key }),
        gate,
        capture,
        cassette: null,
      }
    },
  }
  let code = 0
  try {
    for (const item of todo) {
      const c = caseById(item.case)!
      log(`${itemKey(item)} (${c.title})`)
      state = markStarted(state, item)
      await saveState(runDir, state)
      const attempt = state.items.find((i) => itemKey(i) === itemKey(item))!.attempts
      const r = await runCase(cx, c, item.rep, attempt)
      manifest = upsert(manifest, r.record)
      state = r.record.status === 'interrupted' ? markInterrupted(state, item) : markDone(state, item, r.record.status)
      await saveState(runDir, state)
      await saveRun(cx, manifest, state)
      if (r.fatal) {
        log('A key or an email appeared on screen: the video was deleted and the run stopped. Check the app and the case before resuming.')
        code = 3
        break
      }
      if (r.cut) {
        const when = r.cut.resumeAt ? ` after ${localTime(r.cut.resumeAt)}` : ' later'
        log(`Stopped: ${r.cut.reason === 'quota' ? 'the daily free quota is used up' : 'the provider asked to wait too long'}. Resume${when} with:`)
        log(`  npm run agent:eval:live -- --provider ${provider} --model ${opts.model} --resume ${state.runId}`)
        code = 4
        break
      }
    }
  } finally {
    await rt.stop()
  }
  log(`Done for now: ${runDir}/report.md${opts.indexDir ? ` · index: ${join(opts.indexDir, state.runId)}` : ' (no index folder configured: COTA_EVAL_INDEX_DIR)'}`)
  return code
}

/** Cassettes a reproducir: los de una corrida (`<dir>/cassettes/<caso>-r<n>.json`, la primera repetición) o los del repo. */
async function replaySources(opts: RunOptions, cases: readonly EvalCase[]): Promise<Map<string, Cassette>> {
  const out = new Map<string, Cassette>()
  const dir = opts.from ? (existsSync(opts.from) ? resolve(opts.from) : join(opts.out, opts.from)) : null
  for (const c of cases) {
    const files = dir ? [1, 2, 3, 4, 5].map((n) => join(dir, 'cassettes', `${c.id}-r${n}.json`)) : [join(CASSETTE_DIR, `${c.id}.json`)]
    const file = files.find((f) => existsSync(f))
    if (file) out.set(c.id, parseCassette(JSON.parse(await readFile(file, 'utf8'))))
  }
  return out
}

async function replay(opts: RunOptions, log: Log): Promise<number> {
  const cases = selectCases(opts.cases)
  const sources = await replaySources(opts, cases)
  const missing = cases.filter((c) => !sources.has(c.id)).map((c) => c.id)
  if (missing.length) log(`No cassette for: ${missing.join(', ')} (skipped).`)
  if (opts.record) {
    const deps = await checkDeps()
    if (deps.hint) {
      log(`Missing for recording: ${deps.missing.join(', ')}. Install with: ${deps.hint}`)
      return 2
    }
  }
  const at = new Date()
  const runId = newRunId({ provider: 'gemini', model: 'replay' }, at).replace('-gemini-', '-')
  const runDir = join(opts.out, runId)
  await mkdir(runDir, { recursive: true })
  const rt = await startRuntime(opts, log)
  const todo = cases.filter((c) => sources.has(c.id))
  const cx: CaseContext = {
    opts,
    runId,
    runDir,
    rt,
    secrets: secretsFromEnv(process.env),
    info: { ...(await appInfo()), provider: 'replay', model: 'cassette', via: 'replay' },
    log,
    session: (c) => {
      const k = sources.get(c.id)!
      return { agent: { provider: k.provider, model: k.model, baseUrl: k.baseUrl, mode: opts.mode }, key: REPLAY_KEY, gate: new ReplayGate(new CassetteReplay(k)), capture: null, cassette: k }
    },
  }
  let manifest: Manifest = { version: 1, runId, records: [] }
  let failed = 0
  log(`Replay ${runId}: ${todo.length} case(s) in the browser${opts.record ? ', recorded' : ''} → ${runDir}`)
  try {
    for (const c of todo) {
      const r = await runCase(cx, c, 1, 1)
      if (r.record.status !== 'passed') failed++
      manifest = upsert(manifest, r.record)
      await saveRun(cx, manifest, { provider: 'replay', model: 'cassette', reps: 1, cases: todo.map((x) => x.id), days: [at.toISOString().slice(0, 10)] })
      if (r.fatal) return 3
    }
  } finally {
    await rt.stop()
  }
  log(`${todo.length - failed}/${todo.length} passed in the browser. Report: ${join(runDir, 'report.md')}`)
  return failed ? 1 : 0
}

/** `--promote`: copia al set del repo los cassettes de los casos que pasaron (la primera repetición que pasó). */
export async function promote(opts: Pick<RunOptions, 'promote' | 'out' | 'cases'>, log: Log, target = CASSETTE_DIR, env: NodeJS.ProcessEnv = process.env): Promise<number> {
  const dir = existsSync(opts.promote!) ? resolve(opts.promote!) : join(opts.out, opts.promote!)
  const m = await readManifest(join(dir, 'manifest.json'))
  if (!m) {
    log(`${dir} has no manifest.json`)
    return 2
  }
  const done = new Set<string>()
  const secrets = secretsFromEnv(env)
  for (const r of m.records) {
    if (r.status !== 'passed' || done.has(r.case) || (opts.cases.length && !opts.cases.includes(r.case)) || !caseById(r.case)) continue
    const text = await readFile(join(dir, 'cassettes', `${r.case}-r${r.rep}.json`), 'utf8').catch(() => null)
    if (!text || containsSecret(text, secrets)) {
      log(`  ${r.case}: skipped (${text ? 'looks like it contains a key' : 'no cassette'})`)
      continue
    }
    await writeFile(join(target, `${r.case}.json`), JSON.stringify(parseCassette(JSON.parse(text)), null, 2) + '\n')
    done.add(r.case)
  }
  log(`Promoted ${done.size} cassette(s) to src/agent/eval/cassettes/. Check with: npx vitest run src/agent/eval`)
  return 0
}

/** `index <carpeta-de-corrida> [--index-dir DIR]`. */
async function indexCommand(args: readonly string[], env: NodeJS.ProcessEnv, log: Log): Promise<number> {
  const i = args.indexOf('--index-dir')
  const indexDir = i >= 0 ? args[i + 1] : env.COTA_EVAL_INDEX_DIR
  const runDir = args.find((a, k) => !a.startsWith('--') && args[k - 1] !== '--index-dir')
  if (!runDir || !indexDir) {
    log('Usage: npm run agent:eval:index -- <run-dir> --index-dir <dir> (or COTA_EVAL_INDEX_DIR)')
    return 2
  }
  const r = await writeIndex(resolve(runDir), resolve(indexDir))
  log(`Index: ${r.dir} (${r.thumbs} thumbnail(s))`)
  return 0
}

export async function main(argv: readonly string[], env: NodeJS.ProcessEnv = process.env, log: Log = (l) => console.log(l)): Promise<number> {
  const [cmd, ...rest] = argv
  try {
    if (cmd === 'denylist') return await denylistCommand(rest)
    if (cmd === 'index') return await indexCommand(rest, env, log)
    if (cmd !== 'live' && cmd !== 'replay') {
      log(usage())
      return 2
    }
    if (rest.includes('--help')) {
      log(usage())
      return 0
    }
    const opts = parseArgs(cmd as Command, rest, env)
    const refused = refuseInCi(cmd as Command, opts, env)
    if (refused) {
      log(refused)
      return 2
    }
    if (opts.promote) return await promote(opts, log, CASSETTE_DIR, env)
    return cmd === 'live' ? await live(opts, env, log) : await replay(opts, log)
  } catch (err) {
    log(`Error: ${(err as Error).message}`)
    return 1
  }
}
