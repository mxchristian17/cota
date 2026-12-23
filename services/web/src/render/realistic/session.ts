import type { DocumentModel } from '../../core/document/DocumentModel'
import type { RenderCamera, RenderSetup } from '../../core/render/setup'
import { lastRenderEdit, RENDER_IDLE, type RenderStatus } from '../../store/render'
import { onSolidsChanged } from '../csg'
import { deviceBudget, finalSize } from './budget'
import { backdropCovers, backdropFor, sameBackdrop, type Backdrop } from './backdrop'
import { closeAll } from './build'
import { defaultCamera, engineCamera, orbitOf, orbitPosition, type Orbit, type P3 } from './camera'
import { needsDetail, prepareScene, SceneTooBig, toDrawing, toRender } from './convert'
import { encodeExr } from './exr'
import { limitImages, loadImages } from './images'
import { PickView } from './pickView'
import { Preparer } from './preparer'
import type { EngineCamera, EngineEvents, EngineProgress, RenderEngine, RenderScene } from './types'

export interface SessionHost {
  doc(): DocumentModel
  status(): RenderStatus
  setStatus(patch: Partial<RenderStatus>): void
  /** Cambia la cámara guardada en el dibujo. */
  saveCamera(c: RenderCamera): void
  pick(id: string | null, remove: boolean): void
  pickMany(ids: string[], remove: boolean): void
  notify(message: string): void
}

/** La vista previa limpia el ruido y muestra la imagen en cada parada: enseguida, y después cada vez mejor. */
const LIVE_PASSES = [8, 32, 128]
const WEIGHTS = `${import.meta.env.BASE_URL}render/denoise.tza`

async function createEngine(events: EngineEvents, skipGpu: boolean, texture: number): Promise<RenderEngine | null> {
  if (!skipGpu && 'gpu' in navigator) {
    try {
      const { GpuEngine } = await import('@cota/render-webgpu')
      const e = await GpuEngine.create(events, WEIGHTS)
      if (e) return e
    } catch (err) {
      console.warn('WebGPU render engine not available:', err)
    }
  }
  const { GlEngine } = await import('./engineGl')
  return GlEngine.supported() ? new GlEngine(events, texture) : null
}

/**
 * Lo que pasa mientras la vista de render está abierta: arma la escena desde el dibujo, elige el motor, muestra la vista
 * previa, sigue los cambios y saca la imagen final. Sin React: la interfaz lee `RenderStatus`.
 */
export class RenderSession {
  readonly picker: PickView
  scene: RenderScene | null = null
  private engine: RenderEngine | null = null
  private box: HTMLElement | null = null
  private rev = -1
  private raf = 0
  private pass = 0
  private disposed = false
  private building = 0
  private drop: Backdrop | null = null
  private gpuFailed = false
  private started = 0
  private readonly offSolids: () => void
  private solidsTimer: ReturnType<typeof setTimeout> | undefined
  /** Hay una escena preparándose; llegaron sólidos que no tiene. */
  private preparing = false
  private outdated = false
  /** Cámara de un gesto en curso, todavía sin guardar. */
  private moving: RenderCamera | null = null
  private readonly budget = deviceBudget()
  private readonly preparer = new Preparer(this.budget)
  /** El usuario decidió seguir con una escena demasiado grande para el equipo. */
  private force = false
  /** Última imagen limpia: tapa el grano mientras la vista previa sigue mejorando. */
  private readonly still = document.createElement('canvas')

  constructor(private readonly host: SessionHost) {
    host.setStatus(RENDER_IDLE)
    limitImages(this.budget.image)
    this.picker = new PickView({ pick: host.pick, pickMany: host.pickMany })
    // El núcleo exacto termina después: ahí las curvas dejan de ser facetas.
    this.offSolids = onSolidsChanged(({ background }) => {
      // Lo de los ratos libres afina piezas que ya se ven bien: no justifica empezar de nuevo.
      if (!background) this.solidsArrived()
    })
  }

  /**
   * Las curvas exactas llegan de a tandas. Con una escena en camino, se rehace al terminarla: empezar de nuevo con cada
   * tanda no terminaba nunca en un dibujo grande.
   */
  private solidsArrived(): void {
    this.outdated = true
    if (this.preparing) return
    clearTimeout(this.solidsTimer)
    this.solidsTimer = setTimeout(() => {
      if (this.outdated && !this.preparing) void this.rebuild()
    }, 400)
  }

  /** Empieza a mostrar la imagen dentro de `box`. */
  async start(box: HTMLElement): Promise<void> {
    this.box = box
    await this.boot()
  }

  private async boot(): Promise<void> {
    this.host.setStatus({ stage: 'loading', message: null })
    const mine: { engine: RenderEngine | null } = { engine: null }
    const events: EngineEvents = {
      progress: (p) => (mine.engine === this.engine || !mine.engine) && this.onProgress(p),
      failed: (m) => (mine.engine === this.engine || !mine.engine) && this.onFailed(m),
    }
    let engine: RenderEngine | null
    try {
      engine = await createEngine(events, this.gpuFailed, this.budget.texture)
    } catch {
      // Los motores se piden al abrir la vista: sin conexión, o con una versión nueva publicada, su archivo no está.
      if (!this.disposed) this.host.setStatus({ stage: 'error', message: 'The render engine could not be loaded. Check the connection, save your drawing and reload the page.' })
      return
    }
    if (this.disposed) return engine?.dispose()
    if (!engine) return this.host.setStatus({ stage: 'error', message: 'This browser cannot render: it needs WebGPU or WebGL 2 with floating point textures. Update the browser or turn on hardware acceleration.' })
    mine.engine = this.engine = engine
    engine.canvas.className = 'rv-canvas'
    engine.canvas.setAttribute('data-testid', 'render-canvas')
    this.still.className = 'rv-canvas rv-still'
    this.still.hidden = true
    this.box?.replaceChildren(engine.canvas, this.still)
    this.host.setStatus({ engine: engine.kind, unsupported: engine.unsupported })
    await this.rebuild()
    if (!this.raf) this.loop()
  }

  private onFailed(message: string): void {
    const wasGpu = this.engine?.kind === 'webgpu'
    const broken = this.engine
    this.engine = null
    if (broken) closeAll([() => broken.dispose()])
    if (wasGpu && !this.disposed) {
      // Se perdió la GPU o el motor no anda en este equipo: sigue el de respaldo.
      this.gpuFailed = true
      this.host.setStatus({ mode: 'live' })
      void this.boot()
    } else this.host.setStatus({ stage: 'error', message })
  }

  private onProgress(p: EngineProgress): void {
    const { mode } = this.host.status()
    if (p.stage === 'done') {
      if (mode === 'final') {
        this.host.setStatus({ mode: 'result', stage: 'done', samples: p.samples, seconds: (performance.now() - this.started) / 1000 })
        return
      }
      if (mode === 'live' && this.pass + 1 < LIVE_PASSES.length) {
        this.pass++
        const next = LIVE_PASSES[this.pass]
        const e = this.engine
        if (e?.kind !== 'webgpu') return e?.setTarget(next, true)
        this.keepStill(e.canvas)
        return e.setTarget(next, true)
      }
    }
    if (p.stage === 'done') this.still.hidden = true
    const s = this.host.status()
    const maxSamples = mode === 'live' ? LIVE_PASSES[LIVE_PASSES.length - 1] : p.maxSamples
    const seconds = mode === 'final' ? Math.floor((performance.now() - this.started) / 1000) : s.seconds
    if (s.stage !== p.stage || s.samples !== p.samples || s.maxSamples !== maxSamples || s.seconds !== seconds) this.host.setStatus({ stage: p.stage, samples: p.samples, maxSamples, seconds })
  }

  private loop = (): void => {
    if (this.disposed) return
    this.raf = requestAnimationFrame(this.loop)
    if (this.host.status().stage === 'empty') return
    this.engine?.step()
  }

  private setup(): RenderSetup {
    return this.host.doc().renderSetup
  }

  private aspect(): number {
    const s = this.setup()
    return s.width / s.height
  }

  /** Cámara en uso: la del gesto en curso, la del dibujo o la de arranque. */
  camera(): RenderCamera {
    return this.moving ?? this.setup().camera ?? defaultCamera(this.scene!, this.aspect())
  }

  private engineCam(): EngineCamera {
    return engineCamera(this.camera(), this.setup(), this.scene!, this.aspect())
  }

  /** Tamaño de la vista previa: la proporción de la imagen final, en lo que ocupa en la pantalla. */
  private liveSize(): [number, number] {
    const a = this.aspect()
    const r = this.box?.getBoundingClientRect()
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const max = this.budget.live
    const w = Math.min(max, Math.max(240, (r?.width ?? 800) * dpr), max * a, Math.max(240, (r?.height ?? 600) * dpr) * a)
    return [Math.round(w), Math.max(1, Math.round(w / a))]
  }

  private keepStill(src: HTMLCanvasElement): void {
    this.still.width = src.width
    this.still.height = src.height
    this.still.getContext('2d')?.drawImage(src, 0, 0)
    this.still.hidden = false
  }

  private live(): void {
    this.pass = 0
    this.still.hidden = true
    this.engine?.setTarget(LIVE_PASSES[0], true)
    if (this.host.status().mode !== 'live') {
      this.host.setStatus({ mode: 'live', paused: false })
      this.engine?.pause(false)
      this.engine?.setSize(...this.liveSize())
    }
  }

  /** Rehace la escena entera desde el dibujo. */
  async rebuild(): Promise<void> {
    if (!this.engine) return
    const turn = ++this.building
    const doc = this.host.doc()
    this.rev = doc.revision
    const setup = doc.renderSetup
    const stale = (): boolean => turn !== this.building || this.disposed || !this.engine
    this.preparing = true
    this.outdated = false
    const scene = await this.prepare(doc, stale)
    if (turn === this.building) this.preparing = false
    if (this.outdated && !this.preparing) this.solidsArrived()
    if (!scene || stale()) return
    this.scene = scene
    this.picker.setScene(scene)
    this.engine.canvas.hidden = !scene.parts.length
    if (!scene.parts.length) {
      this.still.hidden = true
      return this.host.setStatus({ stage: 'empty', message: null, samples: 0 })
    }
    this.live()
    this.engine.setSize(...this.liveSize())
    const cam = this.engineCam()
    this.drop = this.backdrop(cam)
    // La vista para elegir y el motor cargan cada uno en su cuadro: juntos trababan la página.
    await new Promise((next) => setTimeout(next))
    if (stale()) return
    await this.engine.setScene(scene, setup, cam)
  }

  /** La escena lista para el motor, con sus texturas y su cielo; null si dejó de hacer falta o no se pudo. */
  private async prepare(doc: DocumentModel, stale: () => boolean): Promise<RenderScene | null> {
    let shown = -1
    const say = (part: number): void => {
      // De a un punto: con miles de piezas, avisar cada una costaba más que prepararlas.
      const percent = Math.round(part * 100)
      if (percent === shown || stale()) return
      shown = percent
      this.host.setStatus({ stage: 'preparing', prepared: percent / 100 })
    }
    say(0)
    try {
      const scene = await prepareScene(doc, { budget: this.budget, preparer: this.preparer, progress: say, stale, force: this.force, shared: this.engine?.kind === 'webgpu' })
      if (!scene) return null
      scene.images = await loadImages(doc)
      scene.prepared = await this.preparer.all(scene.materials.values(), scene.images, doc.renderSetup)
      say(1)
      return scene
    } catch (err) {
      if (stale()) return null
      if (err instanceof SceneTooBig) this.host.setStatus({ stage: 'heavy', message: `${(err.triangles / 1e6).toFixed(1)} million triangles` })
      else this.host.setStatus({ stage: 'error', message: err instanceof Error ? err.message : String(err) })
      return null
    }
  }

  /** Sigue con una escena que puede no entrar en este equipo. */
  renderAnyway(): void {
    this.force = true
    void this.rebuild()
  }

  /** El dibujo cambió: rehace sólo lo necesario. */
  sync(): void {
    const doc = this.host.doc()
    if (doc.revision === this.rev || !this.engine) return
    const edit = lastRenderEdit()
    const kind = edit && edit.from === this.rev && edit.to === doc.revision ? edit.kind : 'scene'
    this.rev = doc.revision
    const s = this.scene
    if (kind === 'scene' || !s?.parts.length) return void this.rebuild()
    if (kind === 'camera') return
    if (kind === 'output') {
      this.live()
      this.engine.setSize(...this.liveSize())
      return this.applyCamera()
    }
    const setup = this.setup()
    if (kind === 'look') {
      this.still.hidden = true
      return this.engine.setLook(setup)
    }
    this.live()
    if (kind === 'light') {
      const rev = this.rev
      void this.preparer.all(s.materials.values(), s.images, setup).then((prepared) => {
        if (this.disposed || this.scene !== s || this.rev !== rev) return
        s.prepared = prepared
        this.engine?.updateLighting(setup, prepared)
      }, () => {})
      return
    }
    // Valores de los materiales: las piezas siguen usando los mismos.
    for (const m of doc.materials) if (s.materials.has(m.id)) s.materials.set(m.id, m)
    this.picker.setColors(s)
    const rev = this.rev
    void loadImages(doc)
      .then(async (images) => ({ images, prepared: await this.preparer.all(s.materials.values(), images, setup) }))
      .then((ready) => {
        if (this.disposed || this.scene !== s || this.rev !== rev) return
        Object.assign(s, ready)
        this.engine?.updateMaterials(s)
      }, () => {})
  }

  resize(): void {
    if (this.host.status().mode !== 'live' || !this.engine || !this.scene?.parts.length) return
    this.live()
    this.engine.setSize(...this.liveSize())
  }

  private backdrop(cam: EngineCamera): Backdrop | null {
    return this.setup().backdrop === 'cyclorama' && this.scene ? backdropFor(this.scene.bounds, cam, this.aspect()) : null
  }

  private applyCamera(end = false): void {
    if (!this.engine || !this.scene?.parts.length) return
    const cam = this.engineCam()
    // El telón queda siempre detrás y tapando el cuadro. Durante el gesto se rearma sólo si no alcanza; al soltar, si no es el justo.
    const setup = this.setup()
    if (this.drop && (this.moving && !end ? !backdropCovers(this.drop, this.scene.bounds, cam, this.aspect()) : !sameBackdrop(this.drop, this.backdrop(cam)))) {
      this.drop = this.backdrop(cam)
      void this.engine.setScene(this.scene, setup, cam)
    } else this.engine.setCamera(cam)
  }

  // --- Cámara -----------------------------------------------------------------------------------------

  orbit(): Orbit {
    if (!this.scene) return { target: [0, 0, 0], az: 0, el: 0, dist: 1 }
    const c = this.camera()
    return orbitOf(toRender(this.scene, c.position), toRender(this.scene, c.target))
  }

  /** Mueve la cámara del render; `end` la guarda en el dibujo. */
  moveCamera(o: Orbit, end: boolean): void {
    if (!this.scene) return
    const { focalLength, focus } = this.camera()
    this.moving = { position: toDrawing(this.scene, orbitPosition(o)), target: toDrawing(this.scene, o.target), focalLength, ...(focus ? { focus } : {}) }
    this.live()
    this.applyCamera(end)
    if (end) this.commitCamera()
  }

  setCamera(patch: Partial<RenderCamera>): void {
    if (!this.scene) return
    this.moving = { ...this.camera(), ...patch }
    this.live()
    this.applyCamera(true)
    this.commitCamera()
  }

  private commitCamera(): void {
    const c = this.moving
    this.moving = null
    if (!c) return
    this.host.saveCamera(c)
    if (this.coarse()) void this.rebuild()
  }

  /** ¿Desde esta cámara se nota algo que la escena no tiene? */
  private coarse(): boolean {
    return !!this.scene?.parts.length && needsDetail(this.scene, this.setup(), this.budget)
  }

  /** La cámara pasa a ver lo mismo que la vista del modelo. */
  useModelView(): void {
    const v = this.picker.getView()
    if (!v || !this.scene) return
    this.fitCamera(v.az, v.el)
  }

  /** Toda la escena en cuadro, desde un ángulo (o el actual). */
  fitCamera(az = this.orbit().az, el = this.orbit().el): void {
    if (this.scene) this.setCamera({ ...defaultCamera(this.scene, this.aspect(), this.camera().focalLength, az, el), focus: undefined })
  }

  viewHeight(): number {
    if (!this.scene) return 1
    return 2 * this.orbit().dist * Math.tan((this.engineCam().fov * Math.PI) / 360)
  }

  /** Pieza bajo un punto de la imagen (de 0 a 1 desde arriba a la izquierda). */
  pieceAt(u: number, v: number): { id: string; point: P3 } | null {
    if (!this.scene?.parts.length) return null
    const e = this.engineCam()
    const f = [0, 1, 2].map((i) => e.target[i] - e.position[i])
    const l = Math.hypot(...f)
    const [fx, fy, fz] = f.map((x) => x / l)
    const rl = Math.hypot(fx, fz) || 1
    const right = [-fz / rl, 0, fx / rl]
    const up = [right[1] * fz - right[2] * fy, right[2] * fx - right[0] * fz, right[0] * fy - right[1] * fx]
    const t = Math.tan((e.fov * Math.PI) / 360)
    const x = (2 * u - 1) * t * this.aspect()
    const y = (1 - 2 * v + 2 * e.shiftY) * t
    return this.picker.cast(e.position, [fx + right[0] * x + up[0] * y, fy + right[1] * x + up[1] * y, fz + right[2] * x + up[2] * y])
  }

  focusAt(u: number, v: number): boolean {
    const h = this.pieceAt(u, v)
    if (!h || !this.scene) return false
    this.setCamera({ focus: toDrawing(this.scene, h.point) })
    return true
  }

  // --- Imagen -----------------------------------------------------------------------------------------

  pause(on: boolean): void {
    this.engine?.pause(on)
    this.host.setStatus({ paused: on })
  }

  /** Calcula la imagen al tamaño final. Cualquier cambio del dibujo o de la cámara vuelve a la vista previa. */
  async renderFinal(): Promise<void> {
    if (this.coarse()) await this.rebuild()
    if (!this.engine || !this.scene?.parts.length) return
    const s = this.setup()
    this.still.hidden = true
    this.started = performance.now()
    this.host.setStatus({ mode: 'final', stage: 'rendering', samples: 0, maxSamples: s.samples, seconds: 0, paused: false })
    this.engine.pause(false)
    const [w, h] = finalSize(s.width, s.height, this.budget)
    if (w !== s.width) this.host.notify(`This device renders up to ${w} × ${h}.`)
    this.engine.setSize(w, h)
    this.engine.setTarget(s.samples, s.denoise)
    this.applyCamera()
  }

  backToPreview(): void {
    this.live()
    this.applyCamera()
  }

  async png(): Promise<Blob | null> {
    if (!this.engine) return null
    const px = await this.engine.readPixels()
    const c = document.createElement('canvas')
    c.width = px.width
    c.height = px.height
    c.getContext('2d')!.putImageData(new ImageData(px.data as Uint8ClampedArray<ArrayBuffer>, px.width, px.height), 0, 0)
    return new Promise((r) => c.toBlob(r, 'image/png'))
  }

  async exr(): Promise<Blob | null> {
    return this.engine ? new Blob([encodeExr(await this.engine.readHdr())], { type: 'image/x-exr' }) : null
  }

  dispose(): void {
    this.disposed = true
    cancelAnimationFrame(this.raf)
    clearTimeout(this.solidsTimer)
    const e = this.engine
    this.engine = null
    this.scene = null
    closeAll([this.offSolids, () => e?.dispose(), () => this.picker.dispose(), () => this.preparer.dispose()])
  }
}
