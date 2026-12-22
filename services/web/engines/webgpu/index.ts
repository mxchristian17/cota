/// <reference types="@webgpu/types" />
import * as THREE from 'three/webgpu'
import { PhysicalCamera } from 'three-gpu-pathtracer'
import { OIDNDenoiser, WebGPUPathTracer } from 'three-gpu-pathtracer/webgpu'
import { initUNetFromURL } from 'oidn-webgpu'
import type { RenderSetup } from '../../src/core/render/setup'
import { applyCamera, applyLook, closeAll, FILM, grabCanvas, SceneBuilder, type LensCamera, type ThreeNs } from '../../src/render/realistic/build'
import type { EngineCamera, EngineEvents, EngineStage, Pixels, Prepared, RenderEngine, RenderScene } from '../../src/render/realistic/types'

/** Tiempo de GPU por cuadro que se busca, en ms. */
const FRAME_MS = 40
/** El armado de la escena se escribe una vez: sólo usa lo que las dos versiones de three tienen igual. */
const NS = THREE as unknown as ThreeNs

const { agxToneMapping, Fn, luminance, mix, pow, vec3 } = THREE.TSL
const filmCurve = Fn(([color, exposure]: [THREE.Node<'vec3'>, THREE.Node<'float'>]) => {
  const c = pow(agxToneMapping(color, exposure) as unknown as THREE.Node<'vec3'>, vec3(FILM.contrast))
  return mix(vec3(luminance(c)), vec3(c), FILM.saturation).clamp(0, 1)
})

/** Motor principal (WebGPU), con limpieza de ruido. Tiene su propia versión de three: nada suyo se mezcla con la app. */
export class GpuEngine implements RenderEngine {
  readonly kind = 'webgpu' as const
  readonly unsupported: ReadonlySet<string> = new Set<string>()
  private readonly builder = new SceneBuilder(NS)
  private readonly camera = new PhysicalCamera() as unknown as LensCamera
  private readonly denoiser: OIDNDenoiser
  private view: EngineCamera | null = null
  private size = { w: 1, h: 1 }
  private stage: EngineStage = 'building'
  private samples = 0
  private max = 0
  private ready = false
  private dead = false
  private finished = false
  private cleaning = false

  private constructor(
    private readonly renderer: THREE.WebGPURenderer,
    private readonly tracer: WebGPUPathTracer,
    private readonly events: EngineEvents,
    weightsUrl: string,
  ) {
    this.denoiser = new OIDNDenoiser({ initUNetFromURL, auxWeightsUrl: weightsUrl })
    // Sin limpieza el render sigue: queda con más ruido, no sin imagen.
    this.denoiser.addEventListener('error', () => tracer.setDenoiser(null))
    tracer.synchronizeRenderSize = false
    tracer.renderDelay = 0
    tracer.fadeDuration = 120
    tracer.dynamicLowRes = true
    tracer.targetFrameTime = FRAME_MS
    tracer.maxBounces = 10
    tracer.addEventListener('progress', (e) => {
      this.stage = e.stage
      if (e.samples) this.samples = e.samples.avg
    })
    tracer.addEventListener('complete', () => {
      this.finished = true
    })
  }

  /** null si este equipo no tiene WebGPU de verdad (un adaptador emulado es más lento que WebGL 2 y se cae). */
  static async create(events: EngineEvents, weightsUrl: string): Promise<GpuEngine | null> {
    const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' }).catch(() => null)
    const info = adapter?.info as (GPUAdapterInfo & { isFallbackAdapter?: boolean }) | undefined
    if (!adapter || info?.isFallbackAdapter || /swiftshader|llvmpipe/i.test(info?.architecture ?? '')) return null
    const renderer = new THREE.WebGPURenderer({ powerPreference: 'high-performance', alpha: true, trackTimestamp: true })
    await renderer.init()
    renderer.library.addToneMapping(filmCurve as never, THREE.CustomToneMapping)
    const device = (renderer.backend as unknown as { isWebGPUBackend?: boolean; device?: GPUDevice }).device
    if (!device) {
      renderer.dispose()
      return null
    }
    renderer.setPixelRatio(1)
    const engine = new GpuEngine(renderer, new WebGPUPathTracer(renderer), events, weightsUrl)
    void device.lost.then((i) => engine.fail(i.message || 'The graphics card stopped responding.'))
    return engine
  }

  get canvas(): HTMLCanvasElement {
    return this.renderer.domElement
  }

  private fail(message: string): void {
    if (this.dead) return
    this.dead = true
    this.events.failed(message)
  }

  setSize(width: number, height: number): void {
    this.size = { w: Math.max(1, Math.round(width)), h: Math.max(1, Math.round(height)) }
    this.renderer.setSize(this.size.w, this.size.h, false)
    this.tracer.setSize(this.size.w, this.size.h)
    if (this.view) this.setCamera(this.view)
  }

  async setScene(scene: RenderScene, setup: RenderSetup, camera: EngineCamera): Promise<void> {
    this.restart()
    this.stage = 'building'
    this.report()
    this.view = camera
    applyCamera(this.camera, camera, this.size.w, this.size.h)
    applyLook(NS, this.renderer, setup)
    this.builder.setScene(scene, setup, camera)
    try {
      await this.tracer.setScene(this.builder.scene as unknown as THREE.Scene, this.camera as unknown as THREE.Camera)
      this.ready = true
    } catch (err) {
      this.fail(err instanceof Error ? err.message : String(err))
    }
  }

  private restart(): void {
    this.samples = 0
    this.finished = false
  }

  updateMaterials(scene: RenderScene): void {
    this.builder.applyMaterials(scene)
    if (!this.ready) return
    this.restart()
    this.tracer.updateMaterials()
    this.tracer.reset()
  }

  updateLighting(setup: RenderSetup, prepared?: Prepared): void {
    this.builder.applyLighting(setup, prepared)
    if (!this.ready) return
    this.restart()
    this.tracer.updateEnvironment()
    this.tracer.updateLights()
    this.tracer.reset()
  }

  setLook(setup: RenderSetup): void {
    applyLook(NS, this.renderer, setup)
    if (this.ready) this.tracer.renderTo(null)
  }

  setCamera(camera: EngineCamera): void {
    this.view = camera
    applyCamera(this.camera, camera, this.size.w, this.size.h)
    if (!this.ready) return
    this.restart()
    this.tracer.updateCamera()
    this.tracer.reset()
  }

  setTarget(samples: number, denoise: boolean): void {
    this.max = samples
    this.tracer.maxSamples = samples
    // Poner el limpiador reinicia la imagen: sólo si cambió.
    if (denoise !== this.cleaning) {
      this.cleaning = denoise
      this.restart()
      this.tracer.setDenoiser(denoise ? this.denoiser : null)
    }
    if (this.samples < samples) this.finished = false
  }

  pause(on: boolean): void {
    this.tracer.pause = on
  }

  step(): void {
    if (this.dead || !this.ready) return
    try {
      this.tracer.renderSample()
    } catch (err) {
      return this.fail(err instanceof Error ? err.message : String(err))
    }
    this.report()
  }

  private report(): void {
    this.events.progress({ stage: this.finished ? 'done' : this.stage, samples: Math.floor(this.samples), maxSamples: this.max })
  }

  async readPixels(): Promise<Pixels> {
    this.tracer.renderTo(null)
    return grabCanvas(this.canvas)
  }

  async readHdr(): Promise<{ width: number; height: number; data: Float32Array }> {
    const { w, h } = this.size
    const target = new THREE.RenderTarget(w, h, { type: THREE.FloatType, colorSpace: THREE.LinearSRGBColorSpace })
    this.tracer.renderTo(target)
    const px = (await this.renderer.readRenderTargetPixelsAsync(target, 0, 0, w, h)) as Float32Array
    target.dispose()
    // La GPU alinea cada fila a 256 bytes: si vino con relleno, se saca.
    const stride = Math.ceil((w * 16) / 256) * 64
    if (px.length === w * h * 4) return { width: w, height: h, data: px }
    const data = new Float32Array(w * h * 4)
    for (let y = 0; y < h; y++) data.set(px.subarray(y * stride, y * stride + w * 4), y * w * 4)
    return { width: w, height: h, data }
  }

  dispose(): void {
    this.dead = true
    closeAll([() => this.denoiser.dispose(), () => this.tracer.dispose(), () => this.builder.dispose(), () => this.renderer.dispose()])
  }
}
