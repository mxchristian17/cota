import type { MaterialDef } from '../../core/materials/types'
import type { RenderSetup } from '../../core/render/setup'

/** Imagen en memoria, 4 bytes por píxel, fila de arriba primero. */
export interface Pixels {
  width: number
  height: number
  data: Uint8ClampedArray
}

/** Una pieza del render: triángulos sueltos en metros, con Y hacia arriba, respecto del centro de la escena. */
export interface RenderPart {
  /** Id del objeto del dibujo (el de la inserción, si salió de un bloque). */
  id: string
  /** Clave en `RenderScene.materials`. */
  material: string
  position: Float32Array
  normal: Float32Array
  /** Triángulos antes de redondear las aristas: de acá salen las líneas de la vista del modelo. */
  plain: Float32Array
  /** En metros: la textura las divide por su tamaño real. */
  uv: Float32Array
  /** xyz + signo, 4 por vértice. */
  tangent: Float32Array
}

export interface RenderBounds {
  min: [number, number, number]
  max: [number, number, number]
}

export interface RenderScene {
  parts: RenderPart[]
  materials: Map<string, MaterialDef>
  /** Imágenes que usan los materiales, por su clave. */
  images: Map<string, Pixels>
  bounds: RenderBounds
  /** Metros por unidad del dibujo y centro (en unidades del dibujo) que se restó. */
  metersPerUnit: number
  origin: [number, number, number]
}

/** Cámara del motor, en el espacio de `RenderScene`. */
export interface EngineCamera {
  position: [number, number, number]
  target: [number, number, number]
  /** Campo visual vertical en grados. */
  fov: number
  fStop: number
  /** Distancia de foco en metros. */
  focus: number
  /** Desplazamiento vertical de la lente (fracción del alto), para las verticales derechas. */
  shiftY: number
}

export type EngineKind = 'webgpu' | 'webgl2'
export type EngineStage = 'building' | 'compiling' | 'rendering' | 'denoising' | 'done'

export interface EngineProgress {
  stage: EngineStage
  /** Muestras por píxel ya acumuladas. */
  samples: number
  maxSamples: number
}

export interface EngineEvents {
  progress(p: EngineProgress): void
  /** El motor dejó de funcionar (se perdió la GPU, un error de compilación). */
  failed(message: string): void
}

/** Un motor de render. El panel sólo conoce esta interfaz. */
export interface RenderEngine {
  readonly kind: EngineKind
  readonly canvas: HTMLCanvasElement
  /** Parámetros del material que este motor no calcula. */
  readonly unsupported: ReadonlySet<string>
  setSize(width: number, height: number): void
  setScene(scene: RenderScene, setup: RenderSetup, camera: EngineCamera): Promise<void>
  /** Cambiaron valores de los materiales, no las piezas ni qué material usan. */
  updateMaterials(scene: RenderScene): void
  updateLighting(setup: RenderSetup): void
  /** Exposición y curva de tonos: no obliga a empezar de nuevo. */
  setLook(setup: RenderSetup): void
  setCamera(camera: EngineCamera): void
  /** Muestras a acumular; 0 = sin parar. */
  setTarget(samples: number, denoise: boolean): void
  /** Un paso de trabajo; lo llama quien maneja los cuadros. */
  step(): void
  pause(on: boolean): void
  /** Píxeles de la imagen revelada, como se ve. */
  readPixels(): Promise<Pixels>
  /** Luz sin revelar, en lineal: 4 valores por píxel, fila de arriba primero. */
  readHdr(): Promise<{ width: number; height: number; data: Float32Array }>
  dispose(): void
}
