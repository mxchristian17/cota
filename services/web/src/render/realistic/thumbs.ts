import * as THREE from 'three'
import { RENDER_DEFAULTS } from '../../core/render/setup'
import type { MaterialDef } from '../../core/materials/types'
import { SceneBuilder } from './build'
import ready from './libraryThumbs.json'
import { makeEnvironment } from './environment'
import type { Pixels } from './types'
import { tangents } from './uv'

const SIZE = 112
const READY = new Set<string>(ready)

const looks = (def: MaterialDef): string => JSON.stringify({ ...def, id: undefined, name: undefined, category: undefined, group: undefined })
/** Nombre corto del aspecto de un material: es el del archivo de su muestra ya dibujada. */
export function thumbId(def: MaterialDef): string {
  let [a, b] = [2166136261, 5381]
  for (const c of looks(def)) {
    a = Math.imul(a ^ c.charCodeAt(0), 16777619)
    b = (Math.imul(b, 33) + c.charCodeAt(0)) | 0
  }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36)
}
/** Diámetro de la bola de muestra, en metros: la veta y el tejido se ven a su tamaño real. */
const BALL = 0.24

/** Muestras de los materiales: una bola de verdad con su textura y las luces del estudio. Se calculan de a una. */
class Thumbs {
  private renderer: THREE.WebGLRenderer | null = null
  private env: THREE.Texture | null = null
  private readonly cache = new Map<string, string>()
  private readonly queue = new Map<string, { def: MaterialDef; images: ReadonlyMap<string, Pixels>; done: Array<(url: string) => void> }>()
  private busy = false
  private idle: ReturnType<typeof setTimeout> | undefined

  key(def: MaterialDef): string {
    return looks(def)
  }

  cached(def: MaterialDef): string | undefined {
    const key = this.key(def)
    const have = this.cache.get(key)
    if (have) return have
    // Las de fábrica vienen dibujadas (`tools/material-thumbs.mjs`): no usan la GPU.
    const id = thumbId(def)
    if (!READY.has(id)) return undefined
    const url = `${import.meta.env.BASE_URL}render/library/${id}.webp`
    this.cache.set(key, url)
    return url
  }

  get(def: MaterialDef, images: ReadonlyMap<string, Pixels>, done: (url: string) => void): () => void {
    const have = this.cached(def)
    if (have) {
      done(have)
      return () => {}
    }
    return this.compute(def, images, done)
  }

  /** Dibuja la muestra aunque haya una hecha. */
  compute(def: MaterialDef, images: ReadonlyMap<string, Pixels>, done: (url: string) => void): () => void {
    const key = this.key(def)
    const job = this.queue.get(key) ?? { def, images, done: [] }
    job.done.push(done)
    this.queue.set(key, job)
    this.next()
    return () => {
      job.done = job.done.filter((f) => f !== done)
      if (!job.done.length) this.queue.delete(key)
    }
  }

  private next(): void {
    clearTimeout(this.idle)
    if (this.busy) return
    if (!this.queue.size) {
      this.idle = setTimeout(() => this.release(), 2000)
      return
    }
    this.busy = true
    setTimeout(() => {
      this.busy = false
      const [key, job] = this.queue.entries().next().value ?? []
      if (!key || !job) return
      this.queue.delete(key)
      const url = this.draw(job.def, job.images)
      if (url) {
        this.cache.set(key, url)
        if (this.cache.size > 400) this.cache.delete(this.cache.keys().next().value!)
        for (const f of job.done) f(url)
      }
      this.next()
    }, 0)
  }

  private draw(def: MaterialDef, images: ReadonlyMap<string, Pixels>): string | null {
    try {
      const r = (this.renderer ??= this.boot())
      const b = new SceneBuilder(THREE)
      b.applyMaterials({ parts: [], materials: new Map([['m', { ...def, id: 'm' }]]), images: new Map(images), bounds: { min: [0, 0, 0], max: [0, 0, 0] }, metersPerUnit: 1, origin: [0, 0, 0] }, 512)
      const mat = b.material('m')!
      const ball = new THREE.Mesh(ballGeometry(), mat)
      ball.rotation.set(0.25, -0.5, 0)
      mat.thickness = mat.thickness > 0 ? BALL * 0.6 : 0
      const scene = new THREE.Scene()
      scene.environment = this.env
      scene.background = new THREE.Color('#2b2e33')
      scene.add(ball)
      const cam = new THREE.PerspectiveCamera(24, 1, 0.01, 10)
      cam.position.set(0, 0.05, BALL * 2.75)
      cam.lookAt(0, 0, 0)
      r.render(scene, cam)
      const url = r.domElement.toDataURL('image/png')
      ball.geometry.dispose()
      b.dispose()
      return url
    } catch {
      return null
    }
  }

  /** Sin nada que dibujar no se ocupa la GPU: los celulares admiten pocos contextos a la vez. */
  release(): void {
    clearTimeout(this.idle)
    this.env?.dispose()
    this.renderer?.dispose()
    this.renderer?.forceContextLoss()
    this.env = this.renderer = null
  }

  private boot(): THREE.WebGLRenderer {
    const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
    r.setPixelRatio(1)
    r.setSize(SIZE, SIZE, false)
    r.toneMapping = THREE.AgXToneMapping
    r.toneMappingExposure = 1.35
    const e = makeEnvironment(RENDER_DEFAULTS)
    const tex = new THREE.DataTexture(e.data as Float32Array<ArrayBuffer>, e.width, e.height, THREE.RGBAFormat, THREE.FloatType)
    tex.mapping = THREE.EquirectangularReflectionMapping
    tex.minFilter = tex.magFilter = THREE.LinearFilter
    tex.needsUpdate = true
    const pm = new THREE.PMREMGenerator(r)
    this.env = pm.fromEquirectangular(tex).texture
    tex.dispose()
    pm.dispose()
    return r
  }
}

function ballGeometry(): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(BALL / 2, 48, 32).toNonIndexed()
  const uv = g.getAttribute('uv')
  // Las UV en metros, como en las piezas, con la veta de costado.
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * BALL * Math.PI, uv.getY(i) * BALL * 1.57)
  g.setAttribute('tangent', new THREE.BufferAttribute(tangents(g.getAttribute('position').array as Float32Array, g.getAttribute('normal').array as Float32Array, uv.array as Float32Array) as Float32Array<ArrayBuffer>, 4))
  return g
}

export const thumbs = new Thumbs()
