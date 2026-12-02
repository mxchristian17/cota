import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { isShowcase, keepRatings, manifestMarkdown, readManifest, runReport, sha256File, upsert, writeIndex, writeManifest, type Manifest, type ManifestRecord } from './manifest'

const rec = (over: Partial<ManifestRecord> = {}): ManifestRecord => ({
  runId: 'r1',
  date: '2026-12-01T10:00:00.000Z',
  commit: 'abc1234',
  appVersion: '2.52.2',
  brand: 'Cota',
  provider: 'gemini',
  model: 'flash-lite',
  via: 'browser',
  case: '2d-gasket',
  title: 'Gasket',
  category: 'draw2d',
  rep: 1,
  prompt: 'Draw a gasket',
  status: 'passed',
  score: { passed: 4, total: 4 },
  calls: 5,
  tokens: { input: 1000, output: 100 },
  toolErrors: 0,
  durationSec: 45,
  video: 'r1/videos/2d-gasket-r1.mp4',
  videoSha256: 'f'.repeat(64),
  thumb: 'r1/thumbs/2d-gasket-r1.jpg',
  size: '1920x1080',
  guards: [],
  videoCase: true,
  showcase: true,
  rating: { stars: null, note: '' },
  ...over,
})

const empty: Manifest = { version: 1, runId: 'r1', records: [] }

describe('Manifiesto de la corrida', () => {
  it('candidato: apto, pasó, sin errores ni guardas, con video de 20 s a 4 min', () => {
    expect(isShowcase(rec())).toBe(true)
    for (const over of [{ status: 'failed' as const }, { toolErrors: 1 }, { guards: ['brand@screen: QWRT'] }, { durationSec: 19 }, { durationSec: 241 }, { video: null }, { videoCase: false }])
      expect([over, isShowcase(rec(over))]).toEqual([over, false])
  })

  it('upsert reemplaza el caso y repetición, ordena y conserva la valoración manual', () => {
    let m = upsert(empty, rec({ case: 'b' }))
    m = upsert(m, rec({ case: 'a', rep: 2 }))
    m = upsert(m, rec({ case: 'a' }))
    expect(m.records.map((r) => `${r.case}-r${r.rep}`)).toEqual(['a-r1', 'b-r1', 'a-r2'])
    m = { ...m, records: m.records.map((r) => (r.case === 'b' ? { ...r, rating: { stars: 4, note: 'nice orbit' } } : r)) }
    m = upsert(m, rec({ case: 'b', status: 'failed' }))
    expect(m.records.find((r) => r.case === 'b')).toMatchObject({ status: 'failed', rating: { stars: 4, note: 'nice orbit' } })
  })

  it('keepRatings toma las valoraciones del índice', () => {
    const fresh = upsert(empty, rec())
    const indexed = { ...fresh, records: [{ ...fresh.records[0], rating: { stars: 5, note: '' } }] }
    expect(keepRatings(fresh, indexed).records[0].rating).toEqual({ stars: 5, note: '' })
    expect(keepRatings(fresh, null)).toBe(fresh)
  })

  it('markdown con una fila por registro', () => {
    const md = manifestMarkdown(upsert(empty, rec({ guards: ['competitor@reply: x|y'], rating: { stars: 3, note: '' } })))
    expect(md).toContain('# Corrida r1')
    expect(md).toContain('| 2d-gasket | 1 | passed | 4/4 | 5 | 1100 | 45 s | sí | 3/5 | `r1/videos/2d-gasket-r1.mp4` | competitor@reply: x\\|y |')
  })

  it('reporte con los números del criterio: al menos una repetición y todas', () => {
    let m = empty
    m = upsert(m, rec({ case: 'a', rep: 1 }))
    m = upsert(m, rec({ case: 'a', rep: 2, status: 'failed', showcase: false }))
    m = upsert(m, rec({ case: 'b', rep: 1 }))
    m = upsert(m, rec({ case: 'b', rep: 2 }))
    m = upsert(m, rec({ case: 'c', rep: 1, status: 'interrupted', showcase: false }))
    const r = runReport(m, { provider: 'gemini', model: 'm', reps: 2, cases: ['a', 'b', 'c'], days: ['2026-12-01', '2026-12-02'] })
    expect(r).toContain('Casos terminados: 2 de 3 (× 2 repeticiones)')
    expect(r).toContain('Pasan en al menos una repetición: 2 (100 %)')
    expect(r).toContain('Pasan en todas las repeticiones: 1 (50 %)')
    expect(r).toContain('3 passed, 1 failed, 0 diverged, 0 error, 1 interrupted')
    expect(r).toContain('Promedio por caso: 5.0 llamadas, 1100.0 tokens, 45.0 s')
    expect(r).toContain('Candidatos para marketing: 3')
    expect(runReport(empty, { provider: 'p', model: 'm', reps: 1, cases: [], days: [] })).toContain('(—)')
  })

  describe('en disco', () => {
    let root = ''
    afterEach(async () => root && rm(root, { recursive: true, force: true }))

    it('escribe la corrida, calcula el sha256 y arma el índice sin videos ni miniaturas pesadas', async () => {
      root = await mkdtemp(join(tmpdir(), 'manifest-'))
      const run = join(root, 'rec', 'r1')
      await mkdir(join(run, 'thumbs'), { recursive: true })
      await mkdir(join(run, 'videos'))
      await writeFile(join(run, 'videos', 'x.mp4'), 'abc')
      expect(await sha256File(join(run, 'videos', 'x.mp4'))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
      await writeFile(join(run, 'thumbs', 'small.jpg'), Buffer.alloc(1000))
      await writeFile(join(run, 'thumbs', 'big.jpg'), Buffer.alloc(60 * 1024))
      await writeFile(join(run, 'thumbs', 'notes.txt'), 'x')
      const m = upsert(empty, rec())
      await writeManifest(run, m, '# report\n')
      expect(await readManifest(join(run, 'manifest.json'))).toEqual(m)
      expect(await readManifest(join(run, 'missing.json'))).toBeNull()

      const index = join(root, 'index')
      expect(await writeIndex(run, index)).toEqual({ dir: join(index, 'r1'), thumbs: 1 })
      // Valoración a mano en el índice: la próxima copia no la pisa.
      const indexed = (await readManifest(join(index, 'r1', 'manifest.json')))!
      indexed.records[0].rating = { stars: 5, note: 'opening shot' }
      await writeFile(join(index, 'r1', 'manifest.json'), JSON.stringify(indexed))
      await writeIndex(run, index)
      expect((await readManifest(join(index, 'r1', 'manifest.json')))!.records[0].rating).toEqual({ stars: 5, note: 'opening shot' })
      expect(await readFile(join(index, 'r1', 'manifest.md'), 'utf8')).toContain('5/5')
      expect(await readFile(join(index, 'r1', 'report.md'), 'utf8')).toBe('# report\n')
      await expect(writeIndex(join(root, 'nothing'), index)).rejects.toThrow('has no manifest.json')
    })
  })
})
