import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { OPENAI_BASE, type ProviderId } from '../../src/agent/providers'
import { DEFAULT_ENCODE, parseSize, type EncodeOptions, type Size } from './recorder'
import { EVAL_PROVIDERS, type EvalProvider, type Limits } from './quotas'

/**
 * Opciones de `npm run agent:eval:live` y `npm run agent:eval:replay` (ver `usage()`).
 */

export type Command = 'live' | 'replay'

export interface RunOptions {
  command: Command
  provider: EvalProvider | null
  model: string
  cases: string[]
  reps: number
  /** Retomar: `true` = la última corrida sin terminar del mismo proveedor y modelo; un texto = ese id. */
  resume: boolean | string
  /** Carpeta de grabaciones (las corridas van en subcarpetas). */
  out: string
  size: Size
  dryRun: boolean
  /** Grabar video: siempre en vivo; en replay, sólo con `--record`. */
  record: boolean
  /** `browser`: la app llama al modelo (el runner reenvía la llamada); `server`: el backend local lo llama. */
  via: 'browser' | 'server'
  /** `ask`: el video muestra el lote y el clic en *Run*; `auto`: corre sin aprobar. */
  mode: 'ask' | 'auto'
  limits: Partial<Pick<Limits, 'rpm' | 'rpd' | 'tpm' | 'tpd'>>
  encode: EncodeOptions
  /** Guardar sólo los videos candidatos (los demás se borran después de medir). */
  keepOnlyShowcase: boolean
  /** Chromium a usar (si no, el de Playwright). */
  chrome?: string
  /** Carpeta del índice liviano (opcional). */
  indexDir?: string
  build: boolean
  /** Promover a `src/agent/eval/cassettes/` los cassettes de los casos que pasaron (run id o carpeta). */
  promote?: string
  /** Replay: carpeta de una corrida cuyos cassettes reproducir (si no, los del repo). */
  from?: string
  /** Base URL del proveedor OpenAI-compatible (Z.ai). */
  baseUrl?: string
  /** Backend local del modo servidor. */
  apiUrl: string
}

/** Raíz del repositorio (este archivo está en `services/web/tools/agent-eval/`). */
export const REPO_ROOT = fileURLToPath(new URL('../../../../', import.meta.url))
export const WEB_ROOT = fileURLToPath(new URL('../../', import.meta.url))

/** Cómo usa la app cada proveedor de la eval y de qué variable sale su key. */
export interface ProviderSetup {
  app: ProviderId
  baseUrl?: string
  keyEnv: string
  /** Proveedor y base del backend (modo servidor). */
  server: { provider: 'google' | 'openai'; api_base: string | null }
}

export const ZAI_BASE = OPENAI_BASE.glm!

/** Z.ai usa el preset `glm` de la app; con otra base (`--base-url`, p. ej. la del Coding Plan), el `compatible`. */
export function providerSetup(p: EvalProvider, baseUrl?: string): ProviderSetup {
  if (p === 'gemini') return { app: 'gemini', keyEnv: 'COTA_EVAL_KEY_GEMINI', server: { provider: 'google', api_base: null } }
  if (p === 'openrouter') return { app: 'openrouter', keyEnv: 'COTA_EVAL_KEY_OPENROUTER', server: { provider: 'openai', api_base: OPENAI_BASE.openrouter! } }
  const base = (baseUrl?.trim() || ZAI_BASE).replace(/\/+$/, '')
  if (base === ZAI_BASE) return { app: 'glm', keyEnv: 'COTA_EVAL_KEY_ZAI', server: { provider: 'openai', api_base: ZAI_BASE } }
  return { app: 'compatible', baseUrl: base, keyEnv: 'COTA_EVAL_KEY_ZAI', server: { provider: 'openai', api_base: base } }
}

export function usage(): string {
  return [
    'Agent eval runner (local, Linux). Live runs use free tiers and are always recorded.',
    '',
    '  npm run agent:eval:live -- --provider gemini|zai|openrouter --model <id> [--cases a,b] [--reps 2]',
    '        [--resume [run-id]] [--out DIR] [--size 1920x1080] [--dry-run] [--mode ask|auto] [--via browser|server]',
    '        [--rpm N] [--rpd N] [--tpm N] [--tpd N] [--crf 18] [--keep-only-showcase] [--index-dir DIR]',
    '        [--chrome PATH] [--no-build] [--base-url URL] [--api-url URL]',
    '  npm run agent:eval:live -- --promote <run-id|dir> [--cases a,b]',
    '  npm run agent:eval:replay -- [--record] [--cases a,b] [--from <run-id|dir>] [--size 1920x1080] [--out DIR]',
    '',
    'Keys come only from COTA_EVAL_KEY_GEMINI, COTA_EVAL_KEY_ZAI and COTA_EVAL_KEY_OPENROUTER.',
    'Recordings go to --out, $COTA_REC_DIR or <repo>/.recordings/. The light index goes to --index-dir or',
    '$COTA_EVAL_INDEX_DIR when set.',
  ].join('\n')
}

const VALUE_FLAGS = new Set(['provider', 'model', 'cases', 'reps', 'out', 'size', 'mode', 'via', 'rpm', 'rpd', 'tpm', 'tpd', 'crf', 'fps', 'preset', 'index-dir', 'chrome', 'promote', 'from', 'base-url', 'api-url'])
const BOOL_FLAGS = new Set(['dry-run', 'record', 'keep-only-showcase', 'no-build'])

function positiveNumber(name: string, v: string, integer = true): number {
  const n = Number(v)
  if (!Number.isFinite(n) || n < 0 || (integer && !Number.isInteger(n))) throw new Error(`--${name} must be a ${integer ? 'non-negative integer' : 'number'}`)
  return n
}

/** Lee la línea de comandos (después del comando) y las variables de entorno. */
export function parseArgs(command: Command, argv: readonly string[], env: NodeJS.ProcessEnv = process.env): RunOptions {
  const v: Record<string, string> = {}
  const b = new Set<string>()
  let resume: boolean | string = false
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (!a.startsWith('--')) throw new Error(`Unexpected argument "${a}"`)
    const name = a.slice(2)
    if (name === 'resume') {
      const next = argv[i + 1]
      resume = next && !next.startsWith('--') ? (i++, next) : true
    } else if (BOOL_FLAGS.has(name)) b.add(name)
    else if (VALUE_FLAGS.has(name)) {
      const next = argv[++i]
      if (next === undefined || next.startsWith('--')) throw new Error(`--${name} needs a value`)
      v[name] = next
    } else throw new Error(`Unknown option --${name}`)
  }
  const provider = v.provider ?? null
  if (provider !== null && !EVAL_PROVIDERS.includes(provider as EvalProvider)) throw new Error(`--provider must be one of ${EVAL_PROVIDERS.join(', ')}`)
  if (command === 'live' && !v.promote) {
    if (!provider) throw new Error('--provider is required (gemini, zai or openrouter)')
    if (!v.model) throw new Error('--model is required (the free model id, e.g. the Flash-Lite one)')
  }
  for (const [name, allowed] of [
    ['mode', ['ask', 'auto']],
    ['via', ['browser', 'server']],
  ] as const)
    if (v[name] && !(allowed as readonly string[]).includes(v[name])) throw new Error(`--${name} must be ${allowed.join(' or ')}`)
  const reps = v.reps ? positiveNumber('reps', v.reps) : 1
  if (reps < 1 || reps > 5) throw new Error('--reps must be between 1 and 5')
  const limits: RunOptions['limits'] = {}
  for (const k of ['rpm', 'rpd', 'tpm', 'tpd'] as const) if (v[k]) limits[k] = positiveNumber(k, v[k], k !== 'rpm')
  const encode: EncodeOptions = { ...DEFAULT_ENCODE, ...(v.crf ? { crf: positiveNumber('crf', v.crf) } : {}), ...(v.fps ? { fps: positiveNumber('fps', v.fps) } : {}), ...(v.preset ? { preset: v.preset } : {}) }
  if (encode.crf > 51) throw new Error('--crf must be between 0 and 51')
  const out = resolve(v.out ?? env.COTA_REC_DIR ?? join(REPO_ROOT, '.recordings'))
  const indexDir = v['index-dir'] ?? env.COTA_EVAL_INDEX_DIR
  return {
    command,
    provider: provider as EvalProvider | null,
    model: v.model ?? '',
    cases: (v.cases ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    reps,
    resume,
    out,
    size: parseSize(v.size ?? '1920x1080'),
    dryRun: b.has('dry-run'),
    record: command === 'live' || b.has('record'),
    via: (v.via as RunOptions['via']) ?? 'browser',
    mode: (v.mode as RunOptions['mode']) ?? 'ask',
    limits,
    encode,
    keepOnlyShowcase: b.has('keep-only-showcase'),
    ...(v.chrome || env.COTA_EVAL_CHROME ? { chrome: v.chrome ?? env.COTA_EVAL_CHROME } : {}),
    ...(indexDir ? { indexDir: resolve(indexDir) } : {}),
    build: !b.has('no-build'),
    ...(v.promote ? { promote: v.promote } : {}),
    ...(v.from ? { from: v.from } : {}),
    ...(v['base-url'] ? { baseUrl: v['base-url'] } : {}),
    apiUrl: v['api-url'] ?? 'http://localhost:8000',
  }
}

/** Corridas en vivo sólo en la máquina del usuario: nunca en CI. */
export function refuseInCi(command: Command, opts: Pick<RunOptions, 'dryRun' | 'promote'>, env: NodeJS.ProcessEnv): string | null {
  if (command !== 'live' || opts.dryRun || opts.promote) return null
  return env.CI && env.CI !== 'false' && env.CI !== '0' ? 'Live runs are local only: CI=true is set. CI runs the replay (vitest) without keys.' : null
}
