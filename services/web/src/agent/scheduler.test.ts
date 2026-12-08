import { describe, expect, it } from 'vitest'
import { createScheduler } from './scheduler'

const tick = (ms = 1) => new Promise((r) => setTimeout(r, ms))

describe('cola de ejecución de los sub-agentes', () => {
  it('corre de a una tarea, en orden de llegada, aunque las primeras tarden más', async () => {
    const q = createScheduler()
    const log: string[] = []
    let running = 0
    let most = 0
    const task = (name: string, ms: number) =>
      q.run(async () => {
        running++
        most = Math.max(most, running)
        log.push(`start ${name}`)
        await tick(ms)
        log.push(`end ${name}`)
        running--
        return name
      })
    const out = await Promise.all([task('a', 15), task('b', 1), task('c', 5)])
    expect(out).toEqual(['a', 'b', 'c'])
    expect(most).toBe(1)
    expect(log).toEqual(['start a', 'end a', 'start b', 'end b', 'start c', 'end c'])
  })

  it('una tarea que falla le devuelve el error a quien la pidió y no traba la cola', async () => {
    const q = createScheduler()
    const failing = q.run(async () => {
      throw new Error('boom')
    })
    const next = q.run(async () => 'ok')
    await expect(failing).rejects.toThrow('boom')
    await expect(next).resolves.toBe('ok')
  })

  it('cuenta las que esperan y avisa cada cambio (el panel muestra «N more waiting»)', async () => {
    const seen: number[] = []
    const q = createScheduler((n) => seen.push(n))
    let release!: () => void
    const first = q.run(() => new Promise<void>((r) => (release = r)))
    const rest = [q.run(async () => 1), q.run(async () => 2)]
    await tick()
    expect(q.waiting).toBe(2)
    release()
    await Promise.all([first, ...rest])
    expect(q.waiting).toBe(0)
    expect(seen).toEqual([1, 2, 3, 2, 1, 0])
  })
})
