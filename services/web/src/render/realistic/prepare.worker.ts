import { makeEnvironment } from './environment'
import { decodeHdr, isPanorama, mainLight, packHdr, shrink } from './hdri'
import { materialMaps } from './physical'
import { makeShape, shapeBuffers } from './shape'
import { simplifierReady } from './simplify'
import type { Pixels, PrepareJob, PrepareResult } from './types'

/** El trabajo pesado de armar una escena, fuera del hilo de la página. */
const scope = globalThis as unknown as { onmessage: ((e: MessageEvent<{ id: number; job: PrepareJob }>) => unknown) | null; postMessage(m: unknown, transfer: Transferable[]): void }

export async function readHdri(bytes: ArrayBuffer, width: number): Promise<PrepareResult> {
  const img = await decodeHdr(bytes)
  if (!isPanorama(img.width, img.height)) return { kind: 'hdri', packed: null }
  const small = shrink(img, width)
  return { kind: 'hdri', packed: { ...packHdr(small), light: mainLight(small), full: img.width } }
}

export function run(job: Exclude<PrepareJob, { kind: 'hdri' }>): PrepareResult {
  if (job.kind === 'shape') return { kind: 'shape', shape: makeShape(job.raw, job.options) }
  if (job.kind === 'sky') return { kind: 'sky', env: makeEnvironment(job.setup, job.size, job.image) }
  const out: Array<[string, Pixels]> = []
  for (const m of Object.values(materialMaps(job.material, job.images, job.detail))) if (job.keys.includes(m.key)) out.push([m.key, m.pixels()])
  return { kind: 'maps', maps: out }
}

const buffers = (r: PrepareResult): Transferable[] =>
  r.kind === 'shape' ? shapeBuffers(r.shape) : r.kind === 'sky' ? [r.env.data.buffer as ArrayBuffer, ...(r.env.ground ? [r.env.ground.data.buffer as ArrayBuffer] : [])] : r.kind === 'hdri' ? (r.packed ? [r.packed.color.data.buffer as ArrayBuffer, r.packed.gain.data.buffer as ArrayBuffer] : []) : [...new Set(r.maps.map(([, p]) => p.data.buffer as ArrayBuffer))]

if (typeof document === 'undefined' && 'WorkerGlobalScope' in globalThis)
  scope.onmessage = async ({ data: { id, job } }) => {
    try {
      if (job.kind === 'shape') await simplifierReady
      const result = job.kind === 'hdri' ? await readHdri(job.bytes, job.width) : run(job)
      scope.postMessage({ id, result }, buffers(result))
    } catch (err) {
      scope.postMessage({ id, error: err instanceof Error ? err.message : String(err) }, [])
    }
  }
