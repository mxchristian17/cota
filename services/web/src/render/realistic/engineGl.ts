import * as THREE from 'three'
import { PhysicalCamera, WebGLPathTracer } from 'three-gpu-pathtracer'
import type { RenderSetup } from '../../core/render/setup'
import { applyCamera, applyLook, closeAll, FILM, flipRows, grabCanvas, SceneBuilder, type LensCamera } from './build'
import { handOver, mergePieces, writeAttributes, type Merged } from './glGeometry'
import type { EngineCamera, EngineEvents, EngineStage, Pixels, Prepared, RenderEngine, RenderScene } from './types'

/** Lo que este motor no calcula: el editor lo avisa. */
const UNSUPPORTED = ['diffuseRoughness', 'anisotropy', 'anisotropyRotation', 'dispersion', 'translucency', 'translucencyColor', 'translucencyDirection']

/** Tiempo de GPU por paso que se busca, en ms: más, y la página se traba; menos, y rinde poco. */
const STEP_MS = 45
const MAX_TILES = 12

/** Partes de la biblioteca que no están en sus tipos y acá se reemplazan (`glGeometry`). */
interface TracerParts {
  _generator: { setObjects(scene: THREE.Object3D): void; generate(): Merged }
  _pathTracer: {
    material: {
      attributesArray: THREE.DataArrayTexture & { updateFrom(): void }
      materialIndexAttribute: THREE.Texture
      bvh: Record<'index' | 'position' | 'bvhBounds' | 'bvhContents', THREE.Texture>
    }
  }
}

/** Motor de respaldo (WebGL 2), para navegadores sin WebGPU. */
// three deja esta función para la curva de cada app.
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(
  'vec3 CustomToneMapping( vec3 color ) { return color; }',
  `vec3 CustomToneMapping( vec3 color ) {
    color = pow( AgXToneMapping( color ), vec3( ${FILM.contrast.toFixed(3)} ) );
    return saturate( mix( vec3( dot( color, vec3( 0.2126, 0.7152, 0.0722 ) ) ), color, ${FILM.saturation.toFixed(3)} ) );
  }`,
)

export class GlEngine implements RenderEngine {
  readonly kind = 'webgl2' as const
  readonly canvas: HTMLCanvasElement
  readonly unsupported: ReadonlySet<string> = new Set(UNSUPPORTED)
  private readonly renderer: THREE.WebGLRenderer
  /** `isCompiling` existe, pero falta en los tipos del paquete. */
  private readonly tracer: WebGLPathTracer & { readonly isCompiling?: boolean }
  private readonly builder = new SceneBuilder(THREE)
  private readonly camera = new PhysicalCamera() as unknown as LensCamera
  /** Aviso de la GPU para el último paso, y cuándo se pidió. */
  private fence: WebGLSync | null = null
  private asked = 0
  private view: EngineCamera | null = null
  private size = { w: 1, h: 1 }
  private max = 0
  private paused = false
  private ready = false
  private dead = false

  /** `texture`: lado de las texturas del motor. */
  constructor(
    private readonly events: EngineEvents,
    texture = 1024,
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' })
    this.renderer.setPixelRatio(1)
    this.canvas = this.renderer.domElement
    this.canvas.addEventListener('webglcontextlost', this.onLost)
    const t = new WebGLPathTracer(this.renderer)
    t.renderDelay = 0
    t.fadeDuration = 0
    t.minSamples = 1
    t.bounces = 8
    t.filterGlossyFactor = 0.5
    t.dynamicLowRes = false
    t.rasterizeScene = false
    t.tiles.set(3, 3)
    t.textureSize.set(texture, texture)
    this.tracer = t
    const parts = t as unknown as TracerParts
    parts._generator = { setObjects: () => {}, generate: () => mergePieces(this.builder.scene) }
    parts._pathTracer.material.attributesArray.updateFrom = () => writeAttributes(this.builder.scene, parts._pathTracer.material.attributesArray)
  }

  static supported(): boolean {
    const gl = document.createElement('canvas').getContext('webgl2')
    const ok = !!gl?.getExtension('EXT_color_buffer_float')
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
    return ok
  }

  private readonly onLost = (e: Event): void => {
    e.preventDefault()
    this.fail('The graphics card stopped responding.')
  }

  private fail(message: string): void {
    if (this.dead) return
    this.dead = true
    this.events.failed(message)
  }

  setSize(width: number, height: number): void {
    this.size = { w: Math.max(1, Math.round(width)), h: Math.max(1, Math.round(height)) }
    this.renderer.setSize(this.size.w, this.size.h, false)
    if (this.view) this.setCamera(this.view)
  }

  async setScene(scene: RenderScene, setup: RenderSetup, camera: EngineCamera): Promise<void> {
    this.report('building')
    this.view = camera
    applyCamera(this.camera, camera, this.size.w, this.size.h)
    applyLook(THREE, this.renderer, setup)
    this.builder.setScene(scene, setup, camera)
    try {
      this.tracer.setScene(this.builder.scene, this.camera)
      const { attributesArray, materialIndexAttribute, bvh } = (this.tracer as unknown as TracerParts)._pathTracer.material
      handOver(this.renderer, [attributesArray, materialIndexAttribute, bvh.index, bvh.position, bvh.bvhBounds, bvh.bvhContents])
      this.ready = true
    } catch (err) {
      this.fail(err instanceof Error ? err.message : String(err))
    }
  }

  updateMaterials(scene: RenderScene): void {
    this.builder.applyMaterials(scene)
    this.tracer.updateMaterials()
    this.tracer.reset()
  }

  updateLighting(setup: RenderSetup, prepared?: Prepared): void {
    this.builder.applyLighting(setup, prepared)
    this.tracer.updateEnvironment()
    this.tracer.updateLights()
    this.tracer.reset()
  }

  setLook(setup: RenderSetup): void {
    applyLook(THREE, this.renderer, setup)
  }

  setCamera(camera: EngineCamera): void {
    this.view = camera
    applyCamera(this.camera, camera, this.size.w, this.size.h)
    if (this.ready) this.tracer.setCamera(this.camera)
  }

  setTarget(samples: number): void {
    this.max = samples
  }

  pause(on: boolean): void {
    this.paused = on
  }

  step(): void {
    if (this.dead || !this.ready) return
    const done = this.max > 0 && this.tracer.samples >= this.max
    // Sin esperar a la GPU, los pasos se encolan; esperarla quieto trabaría la página: se pregunta en cada cuadro.
    if (this.fence && !this.finished()) return
    if (this.paused || done) return this.report(done ? 'done' : 'rendering')
    this.asked = performance.now()
    try {
      this.tracer.renderSample()
      const gl = this.renderer.getContext() as WebGL2RenderingContext
      this.fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
      gl.flush()
    } catch (err) {
      return this.fail(err instanceof Error ? err.message : String(err))
    }
    this.report(this.tracer.isCompiling ? 'compiling' : this.max > 0 && this.tracer.samples >= this.max ? 'done' : 'rendering')
  }

  /** ¿La GPU terminó el último paso? */
  private finished(): boolean {
    const gl = this.renderer.getContext() as WebGL2RenderingContext
    if (gl.clientWaitSync(this.fence!, 0, 0) === gl.TIMEOUT_EXPIRED) return false
    gl.deleteSync(this.fence)
    this.fence = null
    if (!this.tracer.isCompiling) this.adapt(performance.now() - this.asked)
    return true
  }

  /** Reparte cada muestra en más o menos partes, según lo que tarda esta GPU. Sólo entre muestras completas. */
  private adapt(ms: number): void {
    if (this.tracer.samples % 1 > 1e-6) return
    const n = this.tracer.tiles.x
    if (ms > STEP_MS * 1.6 && n < MAX_TILES) this.tracer.tiles.set(n + 1, n + 1)
    else if (ms < STEP_MS * 0.4 && n > 1) this.tracer.tiles.set(n - 1, n - 1)
  }

  private report(stage: EngineStage): void {
    this.events.progress({ stage, samples: this.ready ? Math.floor(this.tracer.samples) : 0, maxSamples: this.max })
  }

  async readPixels(): Promise<Pixels> {
    return grabCanvas(this.canvas)
  }

  async readHdr(): Promise<{ width: number; height: number; data: Float32Array }> {
    const { w, h } = this.size
    const data = new Float32Array(w * h * 4)
    this.renderer.readRenderTargetPixels(this.tracer.target, 0, 0, w, h, data)
    return { width: w, height: h, data: flipRows(data, w, h) }
  }

  dispose(): void {
    this.dead = true
    this.canvas.removeEventListener('webglcontextlost', this.onLost)
    // El `dispose` de esta versión de la biblioteca siempre falla (cierra un `_renderQuad` que no existe): se cierran sus partes.
    const t = this.tracer as unknown as Record<'_pathTracer' | '_lowResPathTracer', { dispose(): void; material: { dispose(): void } }> & { _quad: { dispose(): void; material: { dispose(): void } } }
    closeAll([
      () => t._pathTracer.dispose(),
      () => t._pathTracer.material.dispose(),
      () => t._lowResPathTracer.dispose(),
      () => t._quad.material.dispose(),
      () => t._quad.dispose(),
      () => this.builder.dispose(),
      () => this.renderer.dispose(),
      () => this.renderer.forceContextLoss(),
    ])
  }
}
