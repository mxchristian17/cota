import type { Vec3 } from '../math'

/** Ajustes del render de un dibujo: se guardan con él. Las medidas van en milímetros y los ángulos en grados. */
export type LightingPreset = 'studio' | 'softbox' | 'sun' | 'overcast' | 'night'
export type BackdropKind = 'none' | 'floor' | 'cyclorama'
export type ToneMapping = 'agx' | 'aces' | 'neutral' | 'linear'

/** Una luz puesta por el usuario. */
export interface RenderLight {
  id: string
  name: string
  kind: 'area' | 'point' | 'spot'
  position: Vec3
  target: Vec3
  /** Ancho y alto de una luz de área. */
  size: [number, number]
  color: string
  intensity: number
  on: boolean
}

export interface RenderCamera {
  position: Vec3
  target: Vec3
  /** Distancia focal equivalente a una cámara de 35 mm. */
  focalLength: number
  /** Punto en foco con profundidad de campo; ausente = el centro de la vista. */
  focus?: Vec3
}

export interface RenderSetup {
  lighting: LightingPreset
  /** Brillo de la luz del entorno. */
  envIntensity: number
  /** Giro de la luz del entorno alrededor del eje vertical. */
  envRotation: number
  /** Sol: rumbo (0 = +Y, hacia +X) y altura sobre el horizonte. */
  sunAzimuth: number
  sunElevation: number
  /** Claridad del aire: 2 = cielo limpio, 10 = bruma. */
  turbidity: number
  /** Nubes, de 0 (cielo limpio) a 1. */
  clouds: number
  backdrop: BackdropKind
  backdropColor: string
  /** ¿El fondo de la imagen es el cielo o el entorno? Si no, `backgroundColor`. */
  showSky: boolean
  backgroundColor: string
  /** Fondo transparente en la imagen final. */
  transparent: boolean
  /** Ancho del filo redondeado que toma la luz en las aristas vivas (0 = aristas perfectas). */
  edgeWidth: number
  lights: RenderLight[]
  camera?: RenderCamera
  /** Compensación de exposición, en pasos. */
  exposure: number
  toneMapping: ToneMapping
  /** Profundidad de campo: número f (0 = todo en foco). */
  fStop: number
  /** Las verticales no convergen, como con una lente descentrable. */
  straightVerticals: boolean
  width: number
  height: number
  samples: number
  denoise: boolean
}

export const RENDER_DEFAULTS: Readonly<RenderSetup> = Object.freeze({
  lighting: 'studio',
  envIntensity: 1,
  envRotation: 0,
  sunAzimuth: 135,
  sunElevation: 38,
  turbidity: 3,
  clouds: 0.35,
  backdrop: 'cyclorama',
  backdropColor: '#d8d6d2',
  showSky: false,
  backgroundColor: '#d8d6d2',
  transparent: false,
  edgeWidth: 0.8,
  lights: [],
  exposure: 0,
  toneMapping: 'agx',
  fStop: 0,
  straightVerticals: false,
  width: 1920,
  height: 1280,
  samples: 128,
  denoise: true,
})

const RANGE: Partial<Record<keyof RenderSetup, readonly [number, number]>> = {
  envIntensity: [0, 20],
  envRotation: [-360, 360],
  sunAzimuth: [-360, 360],
  sunElevation: [-5, 90],
  turbidity: [1.7, 10],
  clouds: [0, 1],
  edgeWidth: [0, 20],
  exposure: [-8, 8],
  fStop: [0, 64],
  width: [16, 8192],
  height: [16, 8192],
  samples: [1, 20000],
}
const CHOICES: Partial<Record<keyof RenderSetup, readonly string[]>> = {
  lighting: ['studio', 'softbox', 'sun', 'overcast', 'night'],
  backdrop: ['none', 'floor', 'cyclorama'],
  toneMapping: ['agx', 'aces', 'neutral', 'linear'],
}

const isVec = (v: unknown): v is Vec3 => Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && Number.isFinite(n))
const HEX = /^#[0-9a-f]{6}$/i

function readCamera(v: unknown): RenderCamera | undefined {
  const c = v as Partial<RenderCamera> | undefined
  if (!c || !isVec(c.position) || !isVec(c.target)) return undefined
  const f = typeof c.focalLength === 'number' && Number.isFinite(c.focalLength) ? Math.min(400, Math.max(8, c.focalLength)) : 50
  return { position: c.position, target: c.target, focalLength: f, ...(isVec(c.focus) ? { focus: c.focus } : {}) }
}

function readLight(v: unknown, i: number): RenderLight | null {
  const l = v as Partial<RenderLight> | undefined
  if (!l || !isVec(l.position) || !isVec(l.target) || !['area', 'point', 'spot'].includes(l.kind as string)) return null
  const num = (n: unknown, def: number): number => (typeof n === 'number' && Number.isFinite(n) ? Math.max(0, n) : def)
  return {
    id: typeof l.id === 'string' && l.id ? l.id : `RL${i + 1}`,
    name: typeof l.name === 'string' && l.name ? l.name : `Light ${i + 1}`,
    kind: l.kind as RenderLight['kind'],
    position: l.position,
    target: l.target,
    size: [num(l.size?.[0], 600), num(l.size?.[1], 600)],
    color: typeof l.color === 'string' && HEX.test(l.color) ? l.color.toLowerCase() : '#ffffff',
    intensity: num(l.intensity, 10),
    on: l.on !== false,
  }
}

/** Los ajustes de un archivo o de un cambio, completos y con cada valor en su rango. */
export function readSetup(raw: unknown): RenderSetup {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const out = { ...RENDER_DEFAULTS, lights: [] } as RenderSetup
  for (const key of Object.keys(RENDER_DEFAULTS) as Array<keyof RenderSetup>) {
    const v = r[key]
    const def = RENDER_DEFAULTS[key]
    let ok: unknown
    if (CHOICES[key]) ok = CHOICES[key]!.includes(v as string) ? v : undefined
    else if (typeof def === 'boolean') ok = typeof v === 'boolean' ? v : undefined
    else if (typeof def === 'string') ok = typeof v === 'string' && HEX.test(v) ? v.toLowerCase() : undefined
    else if (typeof def === 'number' && typeof v === 'number' && Number.isFinite(v)) ok = Math.min(RANGE[key]![1], Math.max(RANGE[key]![0], v))
    if (ok !== undefined) Object.assign(out, { [key]: ok })
  }
  for (const k of ['width', 'height', 'samples'] as const) out[k] = Math.round(out[k])
  if (Array.isArray(r.lights)) out.lights = r.lights.flatMap((l, i) => readLight(l, i) ?? [])
  const camera = readCamera(r.camera)
  if (camera) out.camera = camera
  return out
}
