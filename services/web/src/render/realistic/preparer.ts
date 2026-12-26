import type { MaterialDef } from '../../core/materials/types'
import type { RenderSetup } from '../../core/render/setup'
import type { Budget } from './budget'
import { environmentKey, type Environment } from './environment'
import type { PackedHdr } from './hdri'
import { materialMaps } from './physical'
import type { ShapeOptions } from './shape'
import type { Pixels, PrepareJob, PrepareResult, Prepared, RawShape, Shape } from './types'

interface Pending {
  resolve(r: PrepareResult): void
  reject(e: Error): void
}

/**
 * Pide al worker las formas, las texturas y el cielo, y se acuerda de lo hecho: al cambiar una pieza se rehace sólo esa.
 * Al soltarlo se va también la memoria del worker.
 */
export class Preparer {
  private readonly workers: Worker[] = []
  private readonly waiting = new Map<number, Pending>()
  private next = 1
  private readonly shapes = new Map<string, Promise<Shape>>()
  private readonly maps = new Map<string, Promise<Pixels>>()
  private sky: { key: string; env: Promise<Environment> } | null = null

  constructor(private readonly budget: Pick<Budget, 'texture' | 'sky' | 'photo'>) {}

  private ask(job: PrepareJob, give: Transferable[] = []): Promise<PrepareResult> {
    const id = this.next++
    // Dos o tres a la vez: las texturas son lo que más tarda.
    const max = Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 2) - 1))
    const at = id % max
    const w = (this.workers[at] ??= this.boot())
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject })
      w.postMessage({ id, job }, give)
    })
  }

  private boot(): Worker {
    const w = new Worker(new URL('./prepare.worker.ts', import.meta.url), { type: 'module' })
    w.onmessage = ({ data }: MessageEvent<{ id: number; result?: PrepareResult; error?: string }>) => {
      const p = this.waiting.get(data.id)
      this.waiting.delete(data.id)
      if (data.result) p?.resolve(data.result)
      else p?.reject(new Error(data.error ?? 'The scene could not be prepared.'))
    }
    w.onerror = (e) => this.stop(new Error(e.message || 'The scene could not be prepared.'))
    return w
  }

  private stop(why: Error): void {
    for (const w of this.workers) w?.terminate()
    this.workers.length = 0
    for (const p of this.waiting.values()) p.reject(why)
    this.waiting.clear()
    this.shapes.clear()
    this.maps.clear()
    this.sky = null
  }

  /** `raw` se pide recién cuando le toca, y pasa al worker sin copiarse. */
  shape(key: string, raw: () => RawShape, options: ShapeOptions): Promise<Shape> {
    const k = `${key}|${options.edge}|${options.projection}|${options.tile ?? 0}|${options.lay ?? ''}|${options.only ?? ''}|${options.unit ?? ''}|${options.error ?? 0}`
    let s = this.shapes.get(k)
    if (!s) this.shapes.set(k, (s = this.convert(raw, options)))
    return s
  }

  private async convert(raw: () => RawShape, options: ShapeOptions): Promise<Shape> {
    const r = raw()
    const done = await this.ask({ kind: 'shape', raw: r, options }, [r.position, r.normal, r.face, r.look].flatMap((a) => a?.buffer ?? []) as ArrayBuffer[])
    return (done as Extract<PrepareResult, { kind: 'shape' }>).shape
  }

  /** Olvida las formas que la escena ya no usa. */
  keepShapes(used: ReadonlySet<Shape>): void {
    for (const [k, p] of this.shapes) void p.then((s) => !used.has(s) && this.shapes.delete(k), () => this.shapes.delete(k))
  }

  async materials(list: Iterable<MaterialDef>, images: ReadonlyMap<string, Pixels>): Promise<Map<string, Pixels>> {
    const out = new Map<string, Promise<Pixels>>()
    for (const m of list) {
      const missing: string[] = []
      for (const map of Object.values(materialMaps(m, images, this.budget.texture))) {
        const have = this.maps.get(map.key)
        if (have) out.set(map.key, have)
        else if (!out.has(map.key)) missing.push(map.key)
      }
      if (!missing.length) continue
      const mine = new Map([...images].filter(([k]) => Object.values(m.maps ?? {}).some((t) => t && 'image' in t && t.image === k)))
      const job = this.ask({ kind: 'maps', material: m, images: mine, detail: this.budget.texture, keys: missing }).then((r) => new Map((r as Extract<PrepareResult, { kind: 'maps' }>).maps))
      for (const k of missing) {
        const one = job.then((r) => r.get(k)!)
        out.set(k, one)
        this.maps.set(k, one)
      }
    }
    for (const k of this.maps.keys()) if (!out.has(k)) this.maps.delete(k)
    return new Map(await Promise.all([...out].map(async ([k, p]): Promise<[string, Pixels]> => [k, await p])))
  }

  /** Un archivo .hdr o .exr, listo para guardar en el dibujo; null si no es un panorama. */
  async hdri(bytes: ArrayBuffer, width: number): Promise<Extract<PrepareResult, { kind: 'hdri' }>['packed']> {
    return ((await this.ask({ kind: 'hdri', bytes, width }, [bytes])) as Extract<PrepareResult, { kind: 'hdri' }>).packed
  }

  private async askSky(setup: RenderSetup, load?: () => Promise<PackedHdr | undefined>): Promise<PrepareResult> {
    const photo = setup.lighting === 'image'
    const image = photo ? await load?.() : undefined
    return this.ask({ kind: 'sky', setup, size: photo ? this.budget.photo : this.budget.sky, image }, image && [image.color.data.buffer, image.gain.data.buffer] as ArrayBuffer[])
  }

  /** `load`: lee el HDRI del dibujo; sólo se llama si cambió. */
  environment(setup: RenderSetup, load?: () => Promise<PackedHdr | undefined>): Promise<Environment> {
    const key = environmentKey(setup)
    if (this.sky?.key !== key) this.sky = { key, env: this.askSky(setup, load).then((r) => (r as Extract<PrepareResult, { kind: 'sky' }>).env) }
    return this.sky.env
  }

  /** Todo lo que un motor necesita además de las piezas. */
  async all(materials: Iterable<MaterialDef>, images: ReadonlyMap<string, Pixels>, setup: RenderSetup, sky?: () => Promise<PackedHdr | undefined>): Promise<Prepared> {
    const [maps, env] = await Promise.all([this.materials(materials, images), this.environment(setup, sky)])
    return { maps, env: { key: environmentKey(setup), env } }
  }

  dispose(): void {
    this.stop(new Error('closed'))
  }
}
