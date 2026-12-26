import type { DocumentModel } from '../../core/document/DocumentModel'
import type { RenderCamera, RenderSetup } from '../../core/render/setup'
import { lastRenderEdit, RENDER_IDLE, type RenderEditKind, type RenderStatus } from '../../store/render'
import { onSolidsChanged } from '../csg'
import { deviceBudget, finalSize } from './budget'
import { backdropCovers, backdropFor, backdropsFor, sameBackdrop, type Backdrop } from './backdrop'
import { closeAll } from './build'
import { defaultCamera, engineCamera, orbitOf, orbitPosition, type Orbit, type P3 } from './camera'
import { isLaid, needsDetail, prepareScene, sceneSpace, SceneTooBig, toDrawing, toRender, type SceneSpace } from './convert'
import { layingKey, wrapping } from './physical'
import { environmentKey } from './environment'
import { encodeExr } from './exr'
import { limitImages, loadImages, loadSky } from './images'
import { Preparer } from './preparer'
import type { EngineCamera, EngineEvents, EngineProgress, RenderEngine, RenderScene } from './types'

/** Lo que toca un rayo: qué pieza, dónde y hacia dónde mira ahí, en coordenadas del dibujo. */
interface Hit {
  id: string
  point: P3
  normal: P3
}

export interface SessionHost {
  doc(): DocumentModel
  /** La escena como se está mostrando: la del dibujo, o la de un cuadro de su animación. */
  setup(): RenderSetup
  status(): RenderStatus
  setStatus(patch: Partial<RenderStatus>): void
  /** Cambia la cámara guardada en el dibujo. */
  saveCamera(c: RenderCamera): void
  /** La primera pieza que toca un rayo, en coordenadas del dibujo. */
  cast(origin: P3, dir: P3): Hit | null
  /** ¿La vista previa sigue sola los cambios? Si no, se avisa que quedó vieja. */
  auto(): boolean
  setStale(on: boolean): void
  notify(message: string): void
}

/** Una animación por renderizar: qué hay en cada cuadro y cómo llevar el dibujo ahí. */
export interface FilmJob {
  times: number[]
  size: { width: number; height: number }
  samples: number
  /** Segundos de cálculo después de los que un cuadro se da por terminado como esté. */
  limit?: number
  transparent: boolean
  /** La escena en un instante, sin mover nada. */
  setupAt(t: number): RenderSetup
  /** Dónde están las piezas en un instante: igual texto, igual lugar. */
  poseAt(t: number): string
  /** Mueve las piezas a un instante y espera su geometría. */
  show(t: number): Promise<void>
  add(canvas: HTMLCanvasElement): Promise<void>
}

/** Una animación que va a tardar más que esto se confirma después del primer cuadro (s). */
const ASK_AFTER = 60
/** Cuadros que se miran para saber cuánto lugar ocupan las piezas al moverse. */
const SPACE_SAMPLES = 13

/** La vista previa limpia el ruido y muestra la imagen en cada parada: enseguida, y después cada vez mejor. */
const LIVE_PASSES = [8, 32, 128]
/** La red que limpia el ruido. `guided` es para guías exactas, como las que dibuja el motor de respaldo; las del otro se juntan al azar, con ruido. */
const WEIGHTS = { usual: `${import.meta.env.BASE_URL}render/denoise.tza`, guided: `${import.meta.env.BASE_URL}render/denoise-guided.tza` }

async function createEngine(events: EngineEvents, skipGpu: boolean, texture: number): Promise<RenderEngine | null> {
  if (!skipGpu && 'gpu' in navigator) {
    try {
      const { GpuEngine } = await import('@cota/render-webgpu')
      const e = await GpuEngine.create(events, WEIGHTS.usual)
      if (e) return e
    } catch (err) {
      console.warn('WebGPU render engine not available:', err)
    }
  }
  const { GlEngine } = await import('./engineGl')
  return GlEngine.supported() ? new GlEngine(events, WEIGHTS.guided, texture) : null
}

/**
 * Una imagen del dibujo, desde que se la pide: elige el motor, arma la escena, muestra la vista previa y saca la imagen
 * final. Los cambios del dibujo la dejan vieja hasta que se la actualiza (o la siguen solos). Sin React: la interfaz lee
 * `RenderStatus`.
 */
export class RenderSession {
  scene: RenderScene | null = null
  private engine: RenderEngine | null = null
  private box: HTMLElement | null = null
  private rev = -1
  /** Cambios del dibujo que la imagen todavía no tiene. */
  private readonly pending = new Set<RenderEditKind>()
  private raf = 0
  private pass = 0
  /** Cámara que tiene el motor. */
  private sent = ''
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
  /** Con qué luz de entorno está hecha la escena. */
  private lit = ''
  /** Cámara de un gesto en curso, todavía sin guardar. */
  private moving: RenderCamera | null = null
  private readonly budget = deviceBudget()
  private readonly preparer = new Preparer(this.budget)
  /** El usuario decidió seguir con una escena demasiado grande para el equipo. */
  private force = false
  /** Última imagen limpia: tapa el grano mientras la vista previa sigue mejorando. */
  private readonly still = document.createElement('canvas')
  /** Animación en curso: terminó un cuadro (false = no va a terminar), y si se pidió parar. */
  private film: { stop: boolean; frame: ((ok: boolean) => void) | null; go: ((ok: boolean) => void) | null; first: number; limit?: number } | null = null

  constructor(private readonly host: SessionHost) {
    host.setStatus(RENDER_IDLE)
    limitImages(this.budget.image)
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
    if (this.preparing || this.host.status().mode !== 'live') return
    clearTimeout(this.solidsTimer)
    this.solidsTimer = setTimeout(() => {
      // Una animación que empezó mientras tanto no se corta: arma su propia escena.
      if (!this.outdated || this.preparing || this.film) return
      // Si en esos instantes se pidió la imagen final, sigue siendo la final la que se calcula.
      const { mode } = this.host.status()
      if (mode === 'live') void this.rebuild()
      else if (mode === 'final') void this.renderFinal()
    }, 400)
  }

  /** El arranque del motor: la imagen final que se pide mientras tanto lo espera. */
  private booting: Promise<void> | null = null

  /** Empieza a mostrar la imagen dentro de `box`; con `idle`, sólo deja el motor listo. */
  async start(box: HTMLElement, idle = false): Promise<void> {
    this.box = box
    await (this.booting = this.boot(idle))
  }

  private async boot(idle = false): Promise<void> {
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
    if (idle) this.pending.add('scene')
    else await this.rebuild()
    if (!this.raf) this.loop()
  }

  private onFailed(message: string): void {
    const wasGpu = this.engine?.kind === 'webgpu'
    const broken = this.engine
    this.engine = null
    if (broken) closeAll([() => broken.dispose()])
    // Lo que se haya hecho de la animación se conserva: la cierra quien la pidió.
    const filming = !!this.film
    this.stopFilm()
    if (wasGpu && !this.disposed) {
      // Se perdió la GPU o el motor no anda en este equipo: sigue el de respaldo.
      this.gpuFailed = true
      if (!filming) this.host.setStatus({ mode: 'live' })
      void this.boot(filming)
    } else this.host.setStatus({ stage: 'error', message })
  }

  private onProgress(p: EngineProgress): void {
    const { mode, film } = this.host.status()
    if (mode === 'film') return this.onFilmProgress(p)
    // Un video terminado queda a la vista: lo que el motor siga contando no es suyo.
    if (film && mode === 'result') return
    if (p.stage === 'done') {
      if (mode === 'final') {
        this.host.setStatus({ mode: 'result', stage: 'done', samples: p.samples, seconds: (performance.now() - this.started) / 1000 })
        return
      }
      if (mode === 'live' && this.pass + 1 < LIVE_PASSES.length) {
        this.pass++
        if (this.engine?.kind === 'webgpu') this.keepStill(this.engine.canvas)
        return this.aim()
      }
    }
    if (p.stage === 'done') this.still.hidden = true
    const s = this.host.status()
    const maxSamples = mode === 'live' ? LIVE_PASSES[LIVE_PASSES.length - 1] : p.maxSamples
    const seconds = mode === 'final' ? Math.floor((performance.now() - this.started) / 1000) : s.seconds
    if (s.stage !== p.stage || s.samples !== p.samples || s.maxSamples !== maxSamples || s.seconds !== seconds) this.host.setStatus({ stage: p.stage, samples: p.samples, maxSamples, seconds })
  }

  /** La parada que sigue de la vista previa. El motor de respaldo tarda más en limpiar: limpia sólo en la última. */
  private aim(): void {
    const e = this.engine
    e?.setTarget(LIVE_PASSES[this.pass], e.kind === 'webgpu' || this.pass === LIVE_PASSES.length - 1)
  }

  private loop = (): void => {
    if (this.disposed) return
    this.raf = requestAnimationFrame(this.loop)
    if (this.host.status().stage === 'empty') return
    this.engine?.step()
  }

  private setup(): RenderSetup {
    return this.host.setup()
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
    if (this.host.status().film) this.host.setStatus({ film: null })
    this.pass = 0
    this.still.hidden = true
    this.aim()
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
    this.pending.clear()
    this.host.setStale(false)
    const setup = this.setup()
    const stale = (): boolean => turn !== this.building || this.disposed || !this.engine
    this.preparing = true
    this.outdated = false
    const scene = await this.prepare(doc, setup, stale)
    if (turn === this.building) this.preparing = false
    if (this.outdated && !this.preparing) this.solidsArrived()
    if (!scene || stale()) return
    this.scene = scene
    this.engine.canvas.hidden = !scene.parts.length
    if (!scene.parts.length) {
      this.still.hidden = true
      return this.host.setStatus({ stage: 'empty', message: null, samples: 0 })
    }
    this.live()
    this.engine.setSize(...this.liveSize())
    const cam = this.engineCam()
    this.sent = JSON.stringify(cam)
    this.drop = this.backdrop(cam)
    await this.engine.setScene(scene, setup, cam)
  }

  /** La escena lista para el motor, con sus texturas y su cielo; null si dejó de hacer falta o no se pudo. */
  private async prepare(doc: DocumentModel, setup: RenderSetup, stale: () => boolean, space?: SceneSpace): Promise<RenderScene | null> {
    let shown = -1
    const say = (part: number): void => {
      // De a un punto: con miles de piezas, avisar cada una costaba más que prepararlas.
      const percent = Math.round(part * 100)
      if (percent === shown || stale() || (this.film && this.film.first)) return
      shown = percent
      this.host.setStatus({ stage: 'preparing', prepared: percent / 100 })
    }
    say(0)
    try {
      const scene = await prepareScene(doc, { budget: this.budget, preparer: this.preparer, progress: say, stale, force: this.force, shared: this.engine?.kind === 'webgpu', setup, space })
      if (!scene) return null
      scene.images = await loadImages(doc)
      scene.prepared = await this.preparer.all(scene.materials.values(), scene.images, setup, () => loadSky(doc))
      this.lit = environmentKey(setup)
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

  /**
   * El dibujo cambió. La cámara y el revelado se siguen siempre; lo demás, sólo si se pidió seguirlo. Una imagen final
   * (en curso o terminada) no se toca: queda vieja.
   */
  sync(): void {
    const doc = this.host.doc()
    if (doc.revision === this.rev || !this.engine || this.film) return
    const edit = lastRenderEdit()
    const kind = edit && edit.from === this.rev && edit.to === doc.revision ? edit.kind : 'scene'
    this.rev = doc.revision
    if (kind === 'look' && this.scene?.parts.length) {
      this.still.hidden = true
      return this.engine.setLook(this.setup())
    }
    this.pending.add(kind)
    const still = this.host.status().mode !== 'live'
    if (!still && (this.host.auto() || kind === 'camera' || kind === 'output')) {
      // Lo que ya estaba viejo sigue viejo: mover la cámara no trae de paso el cambio de un material.
      return this.host.auto() ? this.update() : this.catchUp(kind)
    }
    this.host.setStale(true)
  }

  /** La animación muestra otro instante, o dejó de mostrarse. */
  retime(): void {
    if (!this.engine || this.film || !this.scene?.parts.length || this.host.status().mode !== 'live') return
    const doc = this.host.doc()
    if (doc.revision !== this.rev) this.pending.add('scene')
    this.rev = doc.revision
    if (environmentKey(this.setup()) !== this.lit) this.pending.add('light')
    if (this.pending.size && !this.host.auto()) return this.host.setStale(true)
    if (this.pending.size) return this.update()
    this.engine.setLook(this.setup())
    if (JSON.stringify(this.engineCam()) !== this.sent) this.catchUp('camera')
  }

  /** Pone la imagen al día con el dibujo. */
  update(): void {
    if (!this.engine) return
    const kinds = [...this.pending]
    this.live()
    this.host.setStale(false)
    if (!this.scene?.parts.length || this.outdated || kinds.includes('scene')) return void this.rebuild()
    if (!kinds.length) return this.applyCamera()
    for (const k of kinds) this.catchUp(k)
  }

  /** Aplica una clase de cambio, rehaciendo sólo lo necesario. */
  private catchUp(kind: RenderEditKind): void {
    this.pending.delete(kind)
    const s = this.scene
    if (!this.engine || !s?.parts.length) return
    const setup = this.setup()
    const rev = this.rev
    const current = (): boolean => !this.disposed && this.scene === s && this.rev === rev
    if (kind === 'camera' || kind === 'output') {
      // La cámara que se movió sobre la imagen ya está puesta: guardarla no empieza de nuevo.
      if (this.moving || (kind === 'camera' && JSON.stringify(this.engineCam()) === this.sent)) return
      this.live()
      if (kind === 'output') this.engine.setSize(...this.liveSize())
      this.applyCamera(true)
      if (this.coarse()) void this.rebuild()
      return
    }
    this.live()
    if (kind === 'light') {
      void this.preparer.all(s.materials.values(), s.images, setup, () => loadSky(this.host.doc())).then((prepared) => {
        if (!current()) return
        s.prepared = prepared
        this.lit = environmentKey(setup)
        this.engine?.updateLighting(setup, prepared)
      }, () => {})
      return
    }
    // Valores de los materiales: las piezas siguen usando los mismos.
    const doc = this.host.doc()
    const changed = doc.materials.filter((m) => s.materials.has(m.id) && layingKey(m) !== layingKey(s.materials.get(m.id)!))
    // La medida de la textura sola la cambia el motor, salvo en las piezas con un mapeo elegido.
    const rewrap = changed.some((m) => JSON.stringify(wrapping(m)) !== JSON.stringify(wrapping(s.materials.get(m.id)!))) || (changed.length > 0 && [...doc.everyEntity()].some(isLaid))
    for (const m of doc.materials) if (s.materials.has(m.id)) s.materials.set(m.id, m)
    // La textura se apoya distinto en las piezas: hay que volver a armarlas.
    if (rewrap) return void this.rebuild()
    void loadImages(doc)
      .then(async (images) => ({ images, prepared: await this.preparer.all(s.materials.values(), images, setup, () => loadSky(doc)) }))
      .then((ready) => {
        if (!current()) return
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
    this.sent = JSON.stringify(cam)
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

  viewHeight(): number {
    if (!this.scene) return 1
    return 2 * this.orbit().dist * Math.tan((this.engineCam().fov * Math.PI) / 360)
  }

  /** Pieza bajo un punto de la imagen (de 0 a 1 desde arriba a la izquierda). */
  pieceAt(u: number, v: number): Hit | null {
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
    const dir = [fx + right[0] * x + up[0] * y, fy + right[1] * x + up[1] * y, fz + right[2] * x + up[2] * y]
    const { scene } = this
    const at = toDrawing(scene, e.position)
    const to = toDrawing(scene, [0, 1, 2].map((i) => e.position[i] + dir[i]) as P3)
    return this.host.cast(at, [to[0] - at[0], to[1] - at[1], to[2] - at[2]])
  }

  // --- Imagen -----------------------------------------------------------------------------------------

  pause(on: boolean): void {
    this.engine?.pause(on)
    this.host.setStatus({ paused: on })
  }

  /** Calcula la imagen al tamaño final, con el dibujo como está. Sólo mover la cámara desde la imagen la corta. */
  async renderFinal(): Promise<void> {
    await this.booting
    // Con la imagen del dibujo de ahora, no la de la última vista previa.
    // Y sin que la termine una escena que todavía se estaba armando: al llegar, volvía a la vista previa.
    if (!this.scene || this.pending.size || this.preparing || this.outdated || this.coarse()) await this.rebuild()
    if (!this.engine || !this.scene?.parts.length) return
    const s = this.setup()
    this.still.hidden = true
    this.started = performance.now()
    this.host.setStatus({ mode: 'final', film: null, stage: 'rendering', samples: 0, maxSamples: s.samples, seconds: 0, paused: false })
    this.engine.pause(false)
    const [w, h] = finalSize(s.width, s.height, this.budget)
    if (w !== s.width) this.host.notify(`This device renders up to ${w} × ${h}.`)
    this.engine.setSize(w, h)
    this.engine.setTarget(s.samples, s.denoise)
    this.applyCamera()
  }

  backToPreview(): void {
    if (this.pending.size) return this.update()
    this.live()
    this.applyCamera()
  }

  // --- Animación --------------------------------------------------------------------------------------

  private onFilmProgress(p: EngineProgress): void {
    const f = this.film
    if (!f?.frame) return
    if (p.stage === 'done' || (f.limit && f.first && p.samples && performance.now() - f.first > 1000 * f.limit)) {
      const { frame } = f
      f.frame = null
      return frame(true)
    }
    if (p.samples && !f.first) f.first = performance.now()
    const s = this.host.status()
    if (s.stage !== p.stage || s.samples !== p.samples) this.host.setStatus({ stage: p.stage, samples: p.samples })
  }

  /** Deja de renderizar la animación: los cuadros terminados quedan. */
  stopFilm(): void {
    const f = this.film
    if (!f) return
    f.stop = true
    f.frame?.(false)
    f.go?.(false)
  }
  /** Sigue, después de ver cuánto va a tardar. */
  continueFilm(): void {
    this.film?.go?.(true)
  }

  /**
   * Renderiza una animación cuadro por cuadro, rehaciendo sólo lo que cambia. Devuelve cuántos cuadros terminó: menos
   * que los pedidos si se la detuvo o la placa de video falló. null = no había nada para mostrar.
   */
  async renderFilm(job: FilmJob): Promise<number | null> {
    if (!this.engine || this.film) return null
    const f = (this.film = { stop: false, frame: null as ((ok: boolean) => void) | null, go: null as ((ok: boolean) => void) | null, first: 0, limit: job.limit })
    const turn = ++this.building
    const gone = (): boolean => f.stop || this.disposed || !this.engine || turn !== this.building
    const { size, times } = job
    const at = (t: number): RenderSetup => ({ ...job.setupAt(t), ...size, samples: job.samples, transparent: job.transparent })
    const aspect = size.width / size.height
    const doc = this.host.doc()
    const say = (done: number, left: number | null, ask = false): void => this.host.setStatus({ film: { done, total: times.length, left, ask } })
    this.host.setStale(false)
    this.host.setStatus({ mode: 'film', stage: 'preparing', prepared: 0, samples: 0, maxSamples: job.samples, seconds: 0, paused: false, message: null })
    say(0, null)
    const awake = await navigator.wakeLock?.request('screen').catch(() => null)
    const canvas = document.createElement('canvas')
    canvas.width = size.width
    canvas.height = size.height
    const q = canvas.getContext('2d')!
    let done = 0
    try {
      const moves = new Set(times.map(job.poseAt)).size > 1
      const space = moves ? await this.filmSpace(job, gone) : undefined
      let [pose, look, drops, spent] = ['', '', null as Backdrop[] | null, 0]
      this.scene = null
      for (const [i, t] of times.entries()) {
        const from = performance.now()
        if (i === 0 || moves) await job.show(t)
        if (gone()) break
        const setup = at(t)
        const now = job.poseAt(t)
        let fresh = !this.scene || now !== pose || needsDetail(this.scene, setup, this.budget)
        if (fresh) {
          this.scene = await this.prepare(doc, setup, gone, space)
          if (!this.scene || gone()) break
          if (!this.scene.parts.length) {
            this.host.setStatus({ stage: 'empty' })
            return null
          }
        }
        pose = now
        const s = this.scene!
        const cam = engineCamera(setup.camera ?? defaultCamera(s, aspect), setup, s, aspect)
        if (setup.backdrop === 'cyclorama') {
          drops ??= backdropsFor(s.bounds, times.map((x) => {
            const o = at(x)
            return engineCamera(o.camera ?? defaultCamera(s, aspect), o, s, aspect)
          }), aspect)
          fresh ||= !sameBackdrop(s.drop ?? null, drops[i])
          s.drop = drops[i]
        }
        if (environmentKey(setup) !== this.lit) {
          s.prepared = await this.preparer.all(s.materials.values(), s.images, setup, () => loadSky(doc))
          this.lit = environmentKey(setup)
          if (gone()) break
          if (!fresh) this.engine!.updateLighting(setup, s.prepared)
        }
        if (i === 0) {
          this.still.hidden = true
          this.engine!.canvas.hidden = false
          this.engine!.pause(false)
          this.engine!.setSize(size.width, size.height)
          this.engine!.setTarget(job.samples, setup.denoise)
        }
        const seen = `${setup.exposure}|${setup.toneMapping}`
        if (fresh) await this.engine!.setScene(s, setup, cam)
        else {
          if (seen !== look) this.engine!.setLook(setup)
          this.engine!.setCamera(cam)
        }
        look = seen
        if (gone()) break
        const ready = performance.now()
        f.first = 0
        if (!(await new Promise<boolean>((r) => (f.frame = r)))) break
        if (gone()) break
        const px = await this.engine!.readPixels()
        q.putImageData(new ImageData(px.data as Uint8ClampedArray<ArrayBuffer>, px.width, px.height), 0, 0)
        await job.add(canvas)
        done++
        // El primer cuadro carga además el motor: se cuentan sus rayos (desde que llegó el primero), y armar la escena sólo si se rearma en cada uno.
        const took = i ? (performance.now() - from) / 1000 : ((performance.now() - (f.first || ready)) / 1000) * (f.first ? job.samples / Math.max(1, job.samples - 1) : 1)
        spent += i ? took : 0
        const each = i ? spent / i : took + (moves || new Set(drops?.map((d) => d.heading)).size > 1 ? (ready - from) / 1000 : 0)
        const left = each * (times.length - done)
        say(done, left)
        if (i > 0 || left < ASK_AFTER) continue
        say(done, left, true)
        const go = await new Promise<boolean>((r) => (f.go = r))
        f.go = null
        if (!go) break
        say(done, left)
      }
      return done
    } finally {
      this.film = null
      this.pending.add('scene')
      this.engine?.pause(true)
      void awake?.release().catch(() => {})
    }
  }

  /** Lo que ocupan las piezas a lo largo de la animación: el piso y la luz quedan quietos aunque se muevan. */
  private async filmSpace(job: FilmJob, gone: () => boolean): Promise<SceneSpace | undefined> {
    const n = Math.min(SPACE_SAMPLES, job.times.length)
    let all: SceneSpace | undefined
    for (let i = 0; i < n && !gone(); i++) {
      await job.show(job.times[Math.round((i * (job.times.length - 1)) / Math.max(1, n - 1))])
      const s = sceneSpace(this.host.doc())
      if (!s) continue
      all = all ? { min: all.min.map((v, k) => Math.min(v, s.min[k])) as P3, max: all.max.map((v, k) => Math.max(v, s.max[k])) as P3 } : s
    }
    return all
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
    this.stopFilm()
    cancelAnimationFrame(this.raf)
    clearTimeout(this.solidsTimer)
    const e = this.engine
    this.engine = null
    this.scene = null
    closeAll([this.offSolids, () => e?.dispose(), () => this.preparer.dispose()])
  }
}
