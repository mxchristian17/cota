import type { LocalMapping } from './mapping'
import type { MaterialDef } from '../../core/materials/types'
import type { RenderSetup } from '../../core/render/setup'
import type { Environment } from './environment'
import type { PackedHdr } from './hdri'
import type { ShapeOptions } from './shape'
import type { Backdrop } from './backdrop'

/** Imagen en memoria, 4 bytes por píxel, fila de arriba primero. */
export interface Pixels {
  width: number
  height: number
  data: Uint8ClampedArray
}

/** Forma de una pieza, en metros desde su esquina mínima y con Y hacia arriba: las piezas iguales comparten la misma. */
export interface Shape {
  position: Float32Array
  normal: Float32Array
  /** En metros: la textura las divide por su tamaño real. */
  uv: Float32Array
  /** xyz + signo, 4 por vértice. */
  tangent: Float32Array
  index: Uint32Array
}

/** Triángulos sueltos de una pieza tal como vienen del dibujo, sin filos ni texturas. */
export interface RawShape {
  position: Float32Array
  normal: Float32Array
  /** A qué cara pertenece cada triángulo, desde 0; una malla suelta no lo sabe. */
  face?: Uint32Array
  /** Con qué material va cada cara, si la pieza lleva varios. */
  look?: Uint8Array
  /** Cómo se apoya la textura en cada cara, si se eligió: su lugar en `list` más uno; 0, según su forma. */
  maps?: { of: Uint8Array; list: LocalMapping[] }
}

export interface RenderPart {
  /** Id del objeto del dibujo (el de la inserción, si salió de un bloque). */
  id: string
  /** Clave en `RenderScene.materials`. */
  material: string
  shape: Shape
  /** Dónde va la esquina de la forma, respecto del centro de la escena. */
  offset: [number, number, number]
  /** Tamaño de la pieza en metros. */
  size: [number, number, number]
}

export interface RenderBounds {
  min: [number, number, number]
  max: [number, number, number]
}

export interface SceneDetail {
  /** Cuánto pudo correrse la superficie de cada pieza, en metros. */
  error: readonly number[]
  /** Piezas con los filos redondeados, y las que se quedaron sin ellos por falta de lugar. */
  soft: ReadonlySet<number>
  skipped: ReadonlySet<number>
  /** 1 = el detalle completo; más, el equipo no daba para tanto. */
  coarse: number
}
export interface RenderScene {
  parts: RenderPart[]
  materials: Map<string, MaterialDef>
  /** Imágenes que usan los materiales, por su clave. */
  images: Map<string, Pixels>
  /** Con cuánto detalle se convirtió cada pieza (por orden). */
  detail?: SceneDetail
  /** Texturas y cielo ya calculados; lo que falta lo calcula el motor en el momento. */
  prepared?: Prepared
  bounds: RenderBounds
  /** Metros por unidad del dibujo y centro (en unidades del dibujo) que se restó. */
  metersPerUnit: number
  origin: [number, number, number]
  /** El telón de todas las tomas de un video; sin él, el justo para la cámara. */
  drop?: Backdrop
}

export interface Prepared {
  maps: Map<string, Pixels>
  env: { key: string; env: Environment }
}

export type PrepareJob =
  | { kind: 'shape'; raw: RawShape; options: ShapeOptions }
  | { kind: 'maps'; material: MaterialDef; images: ReadonlyMap<string, Pixels>; detail: number; keys: string[] }
  | { kind: 'sky'; setup: RenderSetup; size: number; image?: PackedHdr }
  | { kind: 'hdri'; bytes: ArrayBuffer; width: number }
export type PrepareResult = { kind: 'shape'; shape: Shape } | { kind: 'maps'; maps: Array<[string, Pixels]> } | { kind: 'sky'; env: Environment } | { kind: 'hdri'; packed: (PackedHdr & { light: [number, number]; full: number }) | null }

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
  updateLighting(setup: RenderSetup, prepared?: Prepared): void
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
