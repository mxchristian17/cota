import * as THREE from 'three'
import { RENDER_DEFAULTS } from '../../core/render/setup'
import type { MaterialDef } from '../../core/materials/types'
import { paramOf } from '../../core/materials/material'
import { SceneBuilder } from './build'
import ready from './libraryThumbs.json'
import { makeEnvironment } from './environment'
import { wrapping } from './physical'
import { makeShape } from './shape'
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

  private draw(given: MaterialDef, images: ReadonlyMap<string, Pixels>): string | null {
    try {
      const def = shown(given)
      if (!this.renderer) ({ renderer: this.renderer, env: this.env } = studio(SIZE))
      const r = this.renderer
      const b = new SceneBuilder(THREE)
      b.applyMaterials({ parts: [], materials: new Map([['m', { ...def, id: 'm' }]]), images: new Map(images), bounds: { min: [0, 0, 0], max: [0, 0, 0] }, metersPerUnit: 1, origin: [0, 0, 0] }, 512)
      const mat = b.material('m')!
      const machined = paramOf(def, 'finish') !== 'none'
      const ball = new THREE.Mesh(machined ? partGeometry(def) : ballGeometry(), mat)
      if (machined) ball.rotation.set(0.5, -0.72, 0)
      else ball.rotation.set(0.25, -0.5, 0)
      mat.thickness = mat.thickness > 0 ? BALL * 0.6 : 0
      const scene = new THREE.Scene()
      scene.environment = this.env
      scene.background = new THREE.Color('#2b2e33')
      scene.add(ball)
      const cam = new THREE.PerspectiveCamera(24, 1, 0.01, 10)
      cam.position.set(0, 0.05, BALL * 2.75)
      cam.lookAt(0, 0, 0)
      // Las marcas finas se dibujan más grandes y se achican: si no, salen con dientes.
      const side = machined ? 3 * SIZE : SIZE
      r.setSize(side, side, false)
      r.render(scene, cam)
      const url = machined ? shrink(r.domElement) : r.domElement.toDataURL('image/png')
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
}

/** Un motor chico con la luz del estudio, para dibujar muestras. */
export function studio(width: number, height = width): { renderer: THREE.WebGLRenderer; env: THREE.Texture } {
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
  renderer.setPixelRatio(1)
  renderer.setSize(width, height, false)
  renderer.toneMapping = THREE.AgXToneMapping
  renderer.toneMappingExposure = 1.35
  const e = makeEnvironment(RENDER_DEFAULTS)
  const tex = new THREE.DataTexture(e.data as Float32Array<ArrayBuffer>, e.width, e.height, THREE.RGBAFormat, THREE.FloatType)
  tex.mapping = THREE.EquirectangularReflectionMapping
  tex.minFilter = tex.magFilter = THREE.LinearFilter
  tex.needsUpdate = true
  const pm = new THREE.PMREMGenerator(renderer)
  const env = pm.fromEquirectangular(tex).texture
  tex.dispose()
  pm.dispose()
  return { renderer, env }
}

function ballGeometry(): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(BALL / 2, 48, 32).toNonIndexed()
  const uv = g.getAttribute('uv')
  // Las UV en metros, como en las piezas, con la veta de costado.
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * BALL * Math.PI, uv.getY(i) * BALL * 1.57)
  g.setAttribute('tangent', new THREE.BufferAttribute(tangents(g.getAttribute('position').array as Float32Array, g.getAttribute('normal').array as Float32Array, uv.array as Float32Array) as Float32Array<ArrayBuffer>, 4))
  return g
}

/** Un mecanizado se muestra agrandado en la pieza que lo lleva, una barra o un bloque: sus marcas miden décimas y en una bola no se verían. */
function partGeometry(def: MaterialDef): THREE.BufferGeometry {
  const [r, l] = [BALL * 0.4, BALL * 0.75]
  const block = paramOf(def, 'finish') === 'milled'
  const { tile, lay } = wrapping(def)
  // Diez marcas en el radio; en el bloque, una pasada y media de la fresa.
  const zoom = block ? l / (0.0015 * paramOf(def, 'finishStep')) : r / (0.01 * paramOf(def, 'finishPitch'))
  const g = (block ? new THREE.BoxGeometry(l, BALL * 0.4, l) : new THREE.CylinderGeometry(r, r, l, 96).rotateX(Math.PI / 2)).toNonIndexed()
  const [position, normal] = [g.getAttribute('position').array as Float32Array, g.getAttribute('normal').array as Float32Array]
  // El bloque trae dos triángulos por cara; la barra, el costado y las dos puntas.
  const face = new Uint32Array(position.length / 9).map((_, t) => (block ? t >> 1 : Math.abs(normal[9 * t + 2]) < 0.5 ? 0 : normal[9 * t + 2] > 0 ? 1 : 2))
  const s = makeShape({ position, normal, face }, { edge: BALL * 0.02, projection: 'auto', tile: lay === 'turned' ? tile : tile * zoom, lay })
  const out = new THREE.BufferGeometry()
  for (const [k, n] of [['position', 3], ['normal', 3], ['tangent', 4]] as const) out.setAttribute(k, new THREE.BufferAttribute(s[k], n))
  out.setAttribute('uv', new THREE.BufferAttribute(s.uv.map((v, i) => (lay === 'turned' && i % 2 === 0 ? v : v / zoom)), 2))
  return out.setIndex(new THREE.BufferAttribute(s.index, 1))
}

/** Los arcos de una fresa son mucho más grandes que su avance: para que entren los dos, la muestra separa las marcas. */
function shown(def: MaterialDef): MaterialDef {
  if (paramOf(def, 'finish') !== 'milled') return def
  const pitch = paramOf(def, 'finishStep') / 12
  return { ...def, finishPitch: pitch, finishDepth: (paramOf(def, 'finishDepth') * pitch) / paramOf(def, 'finishPitch') }
}

/** La imagen de la vista al tamaño de una muestra, promediando sus píxeles. */
function shrink(from: HTMLCanvasElement): string {
  const c = document.createElement('canvas')
  c.width = c.height = SIZE
  const g = c.getContext('2d')!
  g.imageSmoothingQuality = 'high'
  g.drawImage(from, 0, 0, SIZE, SIZE)
  return c.toDataURL('image/png')
}

export const thumbs = new Thumbs()
