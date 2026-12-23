import type { Vec3 } from '../math'

/** Ajustes del render de un dibujo: se guardan con él. Las medidas van en milímetros y los ángulos en grados. */
export type LightingPreset = 'studio' | 'softbox' | 'sun' | 'overcast' | 'night' | 'image'
/** `ground`: el suelo de la foto de un HDRI. */
export type BackdropKind = 'none' | 'floor' | 'cyclorama' | 'ground'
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
  /** Abertura del foco, en grados de lado a lado, y cuánto se esfuma su borde (0 a 1). */
  angle: number
  softness: number
}

export interface RenderCamera {
  position: Vec3
  target: Vec3
  /** Distancia focal equivalente a una cámara de 35 mm. */
  focalLength: number
  /** Punto en foco con profundidad de campo; ausente = el centro de la vista. */
  focus?: Vec3
}

/** Una cámara del dibujo, con lo que es propio de ella. */
export interface SceneCamera extends RenderCamera {
  id: string
  name: string
  fStop: number
  exposure: number
  straightVerticals: boolean
}

/** `png`: los cuadros numerados, en un zip. */
export type FilmFormat = 'webm' | 'gif' | 'png'

export interface RenderSetup {
  lighting: LightingPreset
  /** HDRI con que se ilumina cuando `lighting` es `image` (id de `environments`), y a qué altura se fotografió. */
  envImage: string | null
  envHeight: number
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
  cameras: SceneCamera[]
  /** Cámara con que se renderiza. */
  activeCamera: string | null
  /** La cámara activa. Con `exposure`, `fStop` y `straightVerticals`, repite lo de esa cámara: así lo leen el motor y las versiones anteriores. */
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
  /** Animación hiperrealista: qué archivo sale, rayos por píxel y lado largo de cada cuadro. */
  animFormat: FilmFormat
  animSamples: number
  animSide: number
}

export const RENDER_DEFAULTS: Readonly<RenderSetup> = Object.freeze({
  lighting: 'studio',
  envImage: null,
  envHeight: 1600,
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
  cameras: [],
  activeCamera: null,
  exposure: 0,
  toneMapping: 'agx',
  fStop: 0,
  straightVerticals: false,
  width: 1920,
  height: 1280,
  samples: 128,
  denoise: true,
  animFormat: 'webm',
  animSamples: 64,
  animSide: 1280,
})

export const SETUP_RANGE: Partial<Record<keyof RenderSetup, readonly [number, number]>> = {
  envIntensity: [0, 20],
  envRotation: [-360, 360],
  envHeight: [100, 50000],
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
  animSamples: [1, 20000],
  animSide: [16, 8192],
}
export const SETUP_CHOICES: Partial<Record<keyof RenderSetup, readonly string[]>> = {
  lighting: ['studio', 'softbox', 'sun', 'overcast', 'night', 'image'],
  backdrop: ['none', 'floor', 'cyclorama', 'ground'],
  animFormat: ['webm', 'gif', 'png'],
  toneMapping: ['agx', 'aces', 'neutral', 'linear'],
}

const isVec = (v: unknown): v is Vec3 => Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && Number.isFinite(n))
const HEX = /^#[0-9a-f]{6}$/i

export function readCamera(v: unknown): RenderCamera | undefined {
  const c = v as Partial<RenderCamera> | undefined
  if (!c || !isVec(c.position) || !isVec(c.target)) return undefined
  const f = typeof c.focalLength === 'number' && Number.isFinite(c.focalLength) ? Math.min(400, Math.max(8, c.focalLength)) : 50
  return { position: c.position, target: c.target, focalLength: f, ...(isVec(c.focus) ? { focus: c.focus } : {}) }
}

/** Un número dentro de un rango, o el de fábrica si no es un número. */
const within = (v: unknown, [lo, hi]: readonly [number, number], def: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : def)
const text = (v: unknown, def: string): string => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 80) : def)

function readSceneCamera(v: unknown, i: number): SceneCamera | null {
  const lens = readCamera(v)
  if (!lens) return null
  const c = v as Partial<SceneCamera>
  return {
    ...lens,
    id: text(c.id, `CAM${i + 1}`),
    name: text(c.name, `Camera ${i + 1}`),
    fStop: within(c.fStop, SETUP_RANGE.fStop!, 0),
    exposure: within(c.exposure, SETUP_RANGE.exposure!, 0),
    straightVerticals: c.straightVerticals === true,
  }
}

/** Sin dos con el mismo id (un archivo tocado a mano): el repetido no se puede elegir ni borrar por separado. */
const distinct = <T extends { id: string }>(list: T[]): T[] => list.filter((x, i) => list.findIndex((y) => y.id === x.id) === i)

export function readLight(v: unknown, i: number): RenderLight | null {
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
    angle: within(l.angle, [1, 170], 60),
    softness: within(l.softness, [0, 1], 0.4),
  }
}

/** Los ajustes de un archivo o de un cambio, completos y con cada valor en su rango. */
export function readSetup(raw: unknown): RenderSetup {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const out = { ...RENDER_DEFAULTS, lights: [], cameras: [] } as RenderSetup
  for (const key of Object.keys(RENDER_DEFAULTS) as Array<keyof RenderSetup>) {
    const v = r[key]
    const def = RENDER_DEFAULTS[key]
    let ok: unknown
    if (SETUP_CHOICES[key]) ok = SETUP_CHOICES[key]!.includes(v as string) ? v : undefined
    else if (typeof def === 'boolean') ok = typeof v === 'boolean' ? v : undefined
    else if (typeof def === 'string') ok = typeof v === 'string' && HEX.test(v) ? v.toLowerCase() : undefined
    else if (typeof def === 'number' && typeof v === 'number' && Number.isFinite(v)) ok = Math.min(SETUP_RANGE[key]![1], Math.max(SETUP_RANGE[key]![0], v))
    if (ok !== undefined) Object.assign(out, { [key]: ok })
  }
  for (const k of ['width', 'height', 'samples'] as const) out[k] = Math.round(out[k])
  out.envImage = typeof r.envImage === 'string' && r.envImage ? r.envImage : null
  if (out.lighting === 'image' && !out.envImage) out.lighting = RENDER_DEFAULTS.lighting
  // El suelo es el de la foto: sin foto no hay.
  if (out.backdrop === 'ground' && out.lighting !== 'image') out.backdrop = 'floor'
  if (Array.isArray(r.lights)) out.lights = distinct(r.lights.flatMap((l, i) => readLight(l, i) ?? []))
  // Un dibujo de antes tenía una sola cámara, suelta: pasa a ser la primera de la lista.
  out.cameras = Array.isArray(r.cameras) ? distinct(r.cameras.flatMap((c, i) => readSceneCamera(c, i) ?? [])) : []
  if (!out.cameras.length && r.camera) {
    const first = readSceneCamera({ ...(r.camera as object), fStop: out.fStop, exposure: out.exposure, straightVerticals: out.straightVerticals }, 0)
    if (first) out.cameras = [first]
  }
  const active = out.cameras.find((c) => c.id === r.activeCamera) ?? out.cameras[0]
  out.activeCamera = active?.id ?? null
  if (active) {
    const { position, target, focalLength, focus, fStop, exposure, straightVerticals } = active
    Object.assign(out, { camera: { position, target, focalLength, ...(focus ? { focus } : {}) }, fStop, exposure, straightVerticals })
  }
  return out
}

/** Un cambio sobre los ajustes. Lo que es de la cámara va a la activa; si no hay ninguna, `camera` la crea. */
export function patchSetup(prev: RenderSetup, patch: Partial<RenderSetup>): RenderSetup {
  const next = { ...prev, ...patch }
  if (patch.cameras || 'activeCamera' in patch) return readSetup({ ...next, camera: undefined })
  const own = (['fStop', 'exposure', 'straightVerticals'] as const).filter((k) => patch[k] !== undefined)
  if (!('camera' in patch) && !own.length) return readSetup(next)
  const at = prev.cameras.findIndex((c) => c.id === prev.activeCamera)
  if (at < 0) return readSetup({ ...next, cameras: [] })
  if ('camera' in patch && !patch.camera) return readSetup({ ...next, cameras: prev.cameras.filter((_, i) => i !== at), activeCamera: null, camera: undefined })
  // Una cámara nueva sin foco propio no hereda el de la anterior.
  const moved = patch.camera ? { ...prev.cameras[at], focus: undefined, ...patch.camera } : prev.cameras[at]
  const cam = { ...moved, ...Object.fromEntries(own.map((k) => [k, patch[k]])) }
  return readSetup({ ...next, cameras: prev.cameras.map((c, i) => (i === at ? cam : c)) })
}
