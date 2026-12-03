import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseArgs, providerSetup, refuseInCi, REPO_ROOT, usage, ZAI_BASE } from './options'

const base = ['--provider', 'gemini', '--model', 'gemini-3.5-flash-lite']

describe('Opciones del runner', () => {
  it('valores por defecto: 1 repetición, 1920×1080, modo ask, vía navegador, grabación siempre en vivo', () => {
    const o = parseArgs('live', base, {})
    expect(o).toMatchObject({ command: 'live', provider: 'gemini', model: 'gemini-3.5-flash-lite', cases: [], reps: 1, resume: false, size: { width: 1920, height: 1080 }, dryRun: false, record: true, via: 'browser', mode: 'ask', build: true, apiUrl: 'http://localhost:8000' })
    expect(o.encode).toEqual({ fps: 30, crf: 18, preset: 'slow' })
    expect(o.out).toBe(join(REPO_ROOT, '.recordings'))
  })

  it('carpetas: --out o COTA_REC_DIR; índice con --index-dir o COTA_EVAL_INDEX_DIR', () => {
    expect(parseArgs('live', base, { COTA_REC_DIR: '/tmp/rec' }).out).toBe('/tmp/rec')
    expect(parseArgs('live', [...base, '--out', '/tmp/x'], { COTA_REC_DIR: '/tmp/rec' }).out).toBe('/tmp/x')
    expect(parseArgs('live', base, { COTA_EVAL_INDEX_DIR: '/tmp/idx' }).indexDir).toBe('/tmp/idx')
    expect(parseArgs('live', [...base, '--index-dir', '/tmp/i2'], { COTA_EVAL_INDEX_DIR: '/tmp/idx' }).indexDir).toBe('/tmp/i2')
    expect(parseArgs('live', base, { COTA_EVAL_CHROME: '/opt/chrome' }).chrome).toBe('/opt/chrome')
  })

  it('todas las opciones', () => {
    const o = parseArgs(
      'live',
      [...base, '--cases', 'a, b,', '--reps', '2', '--resume', 'run-1', '--size', '2560x1440', '--dry-run', '--mode', 'auto', '--via', 'server', '--rpm', '0.5', '--rpd', '300', '--tpm', '1000', '--tpd', '9', '--crf', '20', '--fps', '25', '--preset', 'medium', '--keep-only-showcase', '--chrome', '/c', '--no-build', '--base-url', 'https://x/v1', '--api-url', 'http://api:8000'],
      {},
    )
    expect(o).toMatchObject({ cases: ['a', 'b'], reps: 2, resume: 'run-1', size: { width: 2560, height: 1440 }, dryRun: true, mode: 'auto', via: 'server', keepOnlyShowcase: true, chrome: '/c', build: false, baseUrl: 'https://x/v1', apiUrl: 'http://api:8000' })
    expect(o.limits).toEqual({ rpm: 0.5, rpd: 300, tpm: 1000, tpd: 9 })
    expect(o.encode).toEqual({ fps: 25, crf: 20, preset: 'medium' })
    expect(parseArgs('live', [...base, '--resume'], {}).resume).toBe(true)
    expect(parseArgs('live', ['--resume', ...base], {}).resume).toBe(true)
  })

  it('replay: sin proveedor; graba sólo con --record', () => {
    expect(parseArgs('replay', [], {})).toMatchObject({ provider: null, record: false })
    expect(parseArgs('replay', ['--record', '--from', 'run-1'], {})).toMatchObject({ record: true, from: 'run-1' })
    expect(parseArgs('live', ['--promote', 'run-1'], {})).toMatchObject({ promote: 'run-1', provider: null })
  })

  it('errores claros', () => {
    expect(() => parseArgs('live', ['--model', 'm'], {})).toThrow('--provider is required')
    expect(() => parseArgs('live', ['--provider', 'gemini'], {})).toThrow('--model is required')
    expect(() => parseArgs('live', ['--provider', 'mistral', '--model', 'm'], {})).toThrow('--provider must be one of gemini, zai, openrouter')
    expect(() => parseArgs('live', [...base, '--reps', '0'], {})).toThrow('between 1 and 5')
    expect(() => parseArgs('live', [...base, '--reps', '1.5'], {})).toThrow('non-negative integer')
    expect(() => parseArgs('live', [...base, '--mode', 'yolo'], {})).toThrow('--mode must be ask or auto')
    expect(() => parseArgs('live', [...base, '--via', 'cloud'], {})).toThrow('--via must be browser or server')
    expect(() => parseArgs('live', [...base, '--crf', '60'], {})).toThrow('--crf must be between 0 and 51')
    expect(() => parseArgs('live', [...base, '--size', '1280x720'], {})).toThrow('below 1920x1080')
    expect(() => parseArgs('live', [...base, '--cases'], {})).toThrow('--cases needs a value')
    expect(() => parseArgs('live', [...base, '--wat'], {})).toThrow('Unknown option --wat')
    expect(() => parseArgs('live', [...base, 'extra'], {})).toThrow('Unexpected argument "extra"')
  })

  it('proveedores: cómo los usa la app, de qué variable sale la key y su config en el servidor', () => {
    expect(providerSetup('gemini')).toEqual({ app: 'gemini', keyEnv: 'COTA_EVAL_KEY_GEMINI', server: { provider: 'google', api_base: null } })
    expect(providerSetup('openrouter')).toMatchObject({ app: 'openrouter', keyEnv: 'COTA_EVAL_KEY_OPENROUTER' })
    expect(providerSetup('zai')).toEqual({ app: 'glm', keyEnv: 'COTA_EVAL_KEY_ZAI', server: { provider: 'openai', api_base: ZAI_BASE } })
    expect(providerSetup('zai', `${ZAI_BASE}/`).app).toBe('glm')
    expect(providerSetup('zai', 'https://other/v4/')).toEqual({ app: 'compatible', baseUrl: 'https://other/v4', keyEnv: 'COTA_EVAL_KEY_ZAI', server: { provider: 'openai', api_base: 'https://other/v4' } })
  })

  it('en vivo nunca en CI (salvo --dry-run o --promote, que no llaman a ningún modelo)', () => {
    const o = parseArgs('live', base, {})
    expect(refuseInCi('live', o, { CI: 'true' })).toContain('Live runs are local only')
    expect(refuseInCi('live', o, { CI: 'false' })).toBeNull()
    expect(refuseInCi('live', o, {})).toBeNull()
    expect(refuseInCi('live', { ...o, dryRun: true }, { CI: 'true' })).toBeNull()
    expect(refuseInCi('replay', o, { CI: 'true' })).toBeNull()
    expect(usage()).toContain('npm run agent:eval:live')
  })
})
