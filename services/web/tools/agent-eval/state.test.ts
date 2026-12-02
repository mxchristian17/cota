import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { findResumable, isComplete, itemKey, loadState, markDone, markInterrupted, markStarted, newRunId, newState, pending, saveState, type RunPlan } from './state'

const PLAN: RunPlan = { provider: 'gemini', model: 'gemini-3.5-flash-lite', via: 'browser', size: '1920x1080', reps: 2, cases: ['a', 'b'] }

describe('Estado de la corrida (retoma)', () => {
  it('id con fecha, proveedor y modelo', () => {
    expect(newRunId(PLAN, new Date(2026, 11, 1, 9, 5))).toBe('20261201-0905-gemini-gemini-3-5-flash-lite')
    expect(newRunId({ provider: 'openrouter', model: 'Vendor/Model:free' }, new Date(2026, 0, 2, 23, 59))).toBe('20260102-2359-openrouter-vendor-model-free')
  })

  it('plan: cada caso por repetición, primero una vuelta completa', () => {
    const s = newState(PLAN, 'r1', new Date('2026-12-01T10:00:00Z'))
    expect(s.items.map(itemKey)).toEqual(['a-r1', 'b-r1', 'a-r2', 'b-r2'])
    expect(s).toMatchObject({ version: 1, runId: 'r1', createdAt: '2026-12-01T10:00:00.000Z', days: [] })
    expect(pending(s, ['b']).map(itemKey)).toEqual(['b-r1', 'b-r2'])
  })

  it('lo hecho no se repite; lo interrumpido vuelve a la cola; los días se juntan', () => {
    let s = newState(PLAN, 'r1')
    s = markStarted(s, { case: 'a', rep: 1 }, new Date(2026, 11, 1, 10))
    s = markDone(s, { case: 'a', rep: 1 }, 'passed')
    s = markStarted(s, { case: 'b', rep: 1 }, new Date(2026, 11, 1, 11))
    s = markInterrupted(s, { case: 'b', rep: 1 })
    s = markStarted(s, { case: 'b', rep: 1 }, new Date(2026, 11, 2, 9))
    expect(s.days).toEqual(['2026-12-01', '2026-12-02'])
    expect(s.items.find((i) => itemKey(i) === 'b-r1')).toMatchObject({ status: 'interrupted', attempts: 2 })
    expect(pending(s).map(itemKey)).toEqual(['b-r1', 'a-r2', 'b-r2'])
    for (const k of ['b-r1', 'a-r2', 'b-r2']) s = markDone(s, { case: k.split('-')[0], rep: Number(k.at(-1)) }, 'failed')
    expect(isComplete(s)).toBe(true)
    expect(() => markDone(s, { case: 'zzz', rep: 1 }, 'passed')).toThrow('zzz-r1 is not part of run r1')
  })

  describe('en disco', () => {
    let root = ''
    afterEach(async () => root && rm(root, { recursive: true, force: true }))

    it('guarda, vuelve a leer y encuentra la corrida a retomar', async () => {
      root = await mkdtemp(join(tmpdir(), 'state-'))
      const old = newState(PLAN, '20261130-0900-gemini-x')
      const done = { ...newState(PLAN, '20261201-0900-gemini-y'), items: [] }
      const other = newState({ ...PLAN, model: 'other' }, '20261201-1000-gemini-z')
      for (const s of [old, done, other]) {
        await mkdir(join(root, s.runId))
        await saveState(join(root, s.runId), s)
      }
      await mkdir(join(root, 'not-a-run'))
      expect(await loadState(join(root, old.runId))).toEqual(old)
      expect(JSON.parse(await readFile(join(root, old.runId, 'state.json'), 'utf8')).runId).toBe(old.runId)
      expect((await findResumable(root, PLAN))?.state.runId).toBe(old.runId)
      expect((await findResumable(root, PLAN, done.runId))?.state.runId).toBe(done.runId)
      expect(await findResumable(root, { provider: 'zai', model: 'm' })).toBeNull()
      expect(await findResumable(join(root, 'missing'), PLAN)).toBeNull()
    })

    it('rechaza un state.json de otro formato', async () => {
      root = await mkdtemp(join(tmpdir(), 'state-'))
      await writeFile(join(root, 'state.json'), '{"version":9}')
      await expect(loadState(root)).rejects.toThrow('unknown format')
    })
  })
})
