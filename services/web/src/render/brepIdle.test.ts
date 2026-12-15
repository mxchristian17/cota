import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { BrepProps } from '../core/document/types'

/** Núcleo simulado: cuenta lo pedido en la cola de baja prioridad. */
const k = vi.hoisted(() => ({ bg: [] as string[], fine: [] as string[], fg: false, results: new Set<string>(), tris: new Map<string, number>(), forgot: [] as string[], cancels: 0 }))
vi.mock('./occtKernel', () => ({
  SPAWN_BACKLOG: 8,
  maxWorkers: () => 1,
  kernelAvailable: () => true,
  kernelResult: (key: string) => (k.results.has(key) ? { ok: true, mesh: { indices: { length: 3 * (k.tris.get(key) ?? 0) } } } : undefined),
  forgetKernelResult: (key: string) => {
    k.forgot.push(key)
    k.results.delete(key)
  },
  foregroundBusy: () => k.fg,
  backgroundPending: () => k.bg.length,
  requestKernelBackground: (key: string, _p: unknown, fine?: boolean) => {
    k.bg.push(key)
    if (fine) k.fine.push(key)
  },
  cancelBackground: () => {
    k.cancels++
    k.bg.length = 0
  },
}))

const { IDLE_AFTER_MS, addRefineSource, noteActivity, startIdleConversion, stopIdleConversion, tick, trimRefined, userIdle } = await import('./brepIdle')
const { sysvars } = await import('../core/commands/sysvars')

const piece = (i: number): BrepProps => ({
  op: 'BREP',
  ref: `r${i}`,
  box: [
    [0, 0, 0],
    [1, 1, 1],
  ],
})
const pieces = Array.from({ length: 20 }, (_, i) => piece(i))
let busy = false
let rev = 1

beforeEach(() => {
  k.bg.length = 0
  k.fine.length = 0
  k.forgot.length = 0
  k.fg = false
  k.results.clear()
  k.tris.clear()
  busy = false
  rev++
  sysvars.SOLIDIDLE = 1
  startIdleConversion({ pieces: () => pieces, revision: () => rev, busy: () => busy })
  stopIdleConversion() // sin reloj: las vueltas se dan a mano
  k.cancels = 0
})

describe('conversión en los ratos libres', () => {
  it('sólo con calma: sin actividad del usuario, sin comandos ni trabajo normal del núcleo', () => {
    const t = performance.now()
    noteActivity()
    expect(userIdle(t + 100)).toBe(false)
    expect(tick(t + 100)).toBe(0)
    busy = true
    expect(tick(t + IDLE_AFTER_MS + 10)).toBe(0)
    busy = false
    k.fg = true
    expect(tick(t + IDLE_AFTER_MS + 10)).toBe(0)
    k.fg = false
    // En tandas chicas: las que dan trabajo a los Workers (8 por Worker).
    expect(tick(t + IDLE_AFTER_MS + 10)).toBe(8)
    expect(k.bg).toEqual(pieces.slice(0, 8).map((p) => JSON.stringify(p)))
  })

  it('una acción del usuario la corta y después se retoma (salteando lo ya calculado)', () => {
    const t = performance.now() + IDLE_AFTER_MS + 10
    tick(t)
    k.results.add(JSON.stringify(pieces[0]))
    noteActivity()
    expect(k.cancels).toBe(1)
    expect(k.bg).toHaveLength(0)
    const later = performance.now() + IDLE_AFTER_MS + 10
    expect(tick(later)).toBe(8)
    expect(k.bg[0]).toBe(JSON.stringify(pieces[1]))
  })

  it('terminada la lista no la vuelve a recorrer; con SOLIDIDLE = 0 no pide nada y vacía la cola', () => {
    const t = performance.now() + IDLE_AFTER_MS + 10
    for (const p of pieces) k.results.add(JSON.stringify(p))
    expect(tick(t)).toBe(0)
    k.results.clear()
    expect(tick(t)).toBe(0) // agotada hasta que cambie el dibujo
    rev++
    expect(tick(t)).toBe(8)
    sysvars.SOLIDIDLE = 0
    expect(tick(t)).toBe(0)
    expect(k.bg).toHaveLength(0)
  })
})

describe('refinado de piezas grandes en pantalla', () => {
  it('con calma, primero el teselado fino de lo que se ve grande; después sigue la conversión', () => {
    const off = addRefineSource(() => [
      { key: 'g1#fine', props: piece(1) },
      { key: 'g2#fine', props: piece(2) },
    ])
    k.results.add('g2#fine') // ya refinada: no se vuelve a pedir
    const t = performance.now() + IDLE_AFTER_MS + 10
    expect(tick(t)).toBe(8)
    expect(k.fine).toEqual(['g1#fine'])
    expect(k.bg[0]).toBe('g1#fine')
    // Moviendo la vista se corta como lo demás.
    noteActivity()
    expect(k.bg).toEqual([])
    off()
    expect(tick(performance.now() + IDLE_AFTER_MS + 10)).toBe(8)
    expect(k.fine).toEqual(['g1#fine'])
  })

  it('con el tope de triángulos suelta primero lo visto hace más tiempo, nunca lo que se ve ahora', () => {
    let now: string[] = ['a#fine', 'b#fine']
    const off = addRefineSource(() => now.map((key, i) => ({ key, props: piece(i) })))
    for (const key of ['a#fine', 'b#fine', 'c#fine']) {
      k.results.add(key)
      k.tris.set(key, 600)
    }
    tick(performance.now() + IDLE_AFTER_MS + 10)
    now = ['c#fine']
    tick(performance.now() + IDLE_AFTER_MS + 10)
    expect(k.forgot).toEqual([]) // 1800 triángulos, dentro del tope
    trimRefined(new Set(['c#fine']), 1300)
    const ours = () => k.forgot.filter((f) => /^[abc]#/.test(f))
    expect(ours()).toEqual(['a#fine'])
    trimRefined(new Set(['c#fine']), 100)
    expect(ours()).toEqual(['a#fine', 'b#fine']) // la que se ve queda aunque se pase
    off()
  })
})
