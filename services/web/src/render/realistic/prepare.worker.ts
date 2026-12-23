import { makeEnvironment } from './environment'
import { materialMaps } from './physical'
import { makeShape, shapeBuffers } from './shape'
import { simplifierReady } from './simplify'
import type { Pixels, PrepareJob, PrepareResult } from './types'

/** El trabajo pesado de armar una escena, fuera del hilo de la página. */
const scope = globalThis as unknown as { onmessage: ((e: MessageEvent<{ id: number; job: PrepareJob }>) => unknown) | null; postMessage(m: unknown, transfer: Transferable[]): void }

export function run(job: PrepareJob): PrepareResult {
  if (job.kind === 'shape') return { kind: 'shape', shape: makeShape(job.raw, job.options) }
  if (job.kind === 'sky') return { kind: 'sky', env: makeEnvironment(job.setup, job.size) }
  const out: Array<[string, Pixels]> = []
  for (const m of Object.values(materialMaps(job.material, job.images, job.detail))) if (job.keys.includes(m.key)) out.push([m.key, m.pixels()])
  return { kind: 'maps', maps: out }
}

const buffers = (r: PrepareResult): Transferable[] =>
  r.kind === 'shape' ? shapeBuffers(r.shape) : r.kind === 'sky' ? [r.env.data.buffer as ArrayBuffer] : [...new Set(r.maps.map(([, p]) => p.data.buffer as ArrayBuffer))]

if (typeof document === 'undefined' && 'WorkerGlobalScope' in globalThis)
  scope.onmessage = async ({ data: { id, job } }) => {
    try {
      if (job.kind === 'shape') await simplifierReady
      const result = run(job)
      scope.postMessage({ id, result }, buffers(result))
    } catch (err) {
      scope.postMessage({ id, error: err instanceof Error ? err.message : String(err) }, [])
    }
  }
