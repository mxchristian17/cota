import type { RenderSetup } from './setup'

/**
 * Mapas HDRI de un dibujo. Se guardan con él como dos imágenes comunes: el color hasta el blanco y, aparte,
 * cuántas veces más brilla lo que lo pasa. Pesan unas quince veces menos que el archivo original y los abre cualquier
 * navegador.
 */
export interface EnvironmentImage {
  id: string
  name: string
  /** De los que trae Cota: su clave. Se puede volver a bajar. */
  source?: string
  width: number
  height: number
  /** Color (JPEG). */
  color: string
  /** Brillo por encima del blanco, en gris (PNG, sin pérdida: el sol es un solo punto). */
  gain: string
  /** Pasos de exposición que representa el blanco de `gain`. */
  stops: number
  /** De dónde viene la luz más fuerte, con la foto sin girar: rumbo (0 = +Y, 90 = +X) y altura, en grados. */
  light: [number, number]
}
/** Los que trae Cota (`public/render/hdri/`). */
export const INCLUDED_ENVIRONMENTS: ReadonlyArray<{ source: string; name: string; about: string }> = [
  { source: 'interior', name: 'Interior', about: 'A hotel room with window light.' },
  { source: 'studio', name: 'Photo studio', about: 'A dark studio with two lamps.' },
  { source: 'garden', name: 'Garden', about: 'Daylight through the trees.' },
  { source: 'morning', name: 'Morning', about: 'Low sun over a field.' },
  { source: 'sunset', name: 'Sunset', about: 'Warm light by the water.' },
  { source: 'overcast', name: 'Overcast city', about: 'Soft daylight among buildings.' },
  { source: 'night', name: 'Night', about: 'Stars and distant lights.' },
]

export interface EnvironmentHost {
  readonly environments: readonly EnvironmentImage[]
  setEnvironments(list: EnvironmentImage[]): void
}

/** Una imagen incluida, nunca una dirección: abrir un dibujo no sale a buscar nada. */
const IMAGE = /^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/=]+$/i
const text = (v: unknown): string => (typeof v === 'string' ? v.trim().slice(0, 80) : '')

export function readEnvironments(raw: unknown): EnvironmentImage[] {
  if (!Array.isArray(raw)) return []
  const out: EnvironmentImage[] = []
  for (const e of raw as Array<Partial<EnvironmentImage> | null>) {
    const id = text(e?.id)
    if (!e || !id || out.some((x) => x.id === id)) continue
    const side = (v: unknown): number => (typeof v === 'number' && v >= 2 && v <= 16384 ? Math.round(v) : 0)
    const [width, height] = [side(e.width), side(e.height)]
    if (!width || !height || !IMAGE.test(String(e.color)) || !IMAGE.test(String(e.gain))) continue
    const stops = typeof e.stops === 'number' && e.stops >= 0 && e.stops <= 32 ? e.stops : 0
    const [az, el] = Array.isArray(e.light) && e.light.every((v) => Number.isFinite(v)) && e.light.length === 2 ? e.light : [0, 45]
    out.push({ id, name: text(e.name) || 'Environment', ...(text(e.source) ? { source: text(e.source) } : {}), width, height, color: e.color!, gain: e.gain!, stops, light: [az, el] })
  }
  return out
}

/** El id sale del contenido: la misma imagen no se guarda dos veces, y ninguna otra puede tener el suyo. */
function idOf(e: Omit<EnvironmentImage, 'id'>): string {
  let h = 0x811c9dc5
  for (const s of [e.gain, e.color]) for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193)
  return `HDR${(h >>> 0).toString(36)}`
}

/** Agrega un entorno. Los incluidos que ya no se usan se sueltan: se vuelven a bajar cuando haga falta. */
export function addEnvironment(host: EnvironmentHost, e: Omit<EnvironmentImage, 'id'>): string {
  const id = idOf(e)
  host.setEnvironments([...host.environments.filter((x) => !x.source && x.id !== id), { ...e, id }])
  return id
}

/** Lo que se guarda: sin los incluidos que el render no usa. */
export function withUsedEnvironments<T extends { environments?: EnvironmentImage[]; render?: Partial<RenderSetup> }>(d: T): T {
  if (!d.environments) return d
  const kept = d.environments.filter((e) => !e.source || (d.render?.lighting === 'image' && d.render.envImage === e.id))
  const { environments: _all, ...rest } = d
  void _all
  return (kept.length ? { ...rest, environments: kept } : rest) as T
}

/** Giro de la foto para que su luz más fuerte venga del rumbo `azimuth`. */
export function turnFor(e: Pick<EnvironmentImage, 'light'>, azimuth: number): number {
  return ((((e.light[0] - azimuth + 180) % 360) + 360) % 360) - 180
}
/** De qué rumbo viene la luz más fuerte con la foto girada. */
export const lightAzimuth = (e: Pick<EnvironmentImage, 'light'>, rotation: number): number => (((e.light[0] - rotation) % 360) + 360) % 360

export function removeEnvironment(host: EnvironmentHost, id: string): void {
  host.setEnvironments(host.environments.filter((e) => e.id !== id))
}

/** Lo que suma al archivo, en bytes. */
export const environmentBytes = (e: Pick<EnvironmentImage, 'color' | 'gain'>): number => e.color.length + e.gain.length

export type SceneHost = EnvironmentHost & { readonly renderSetup: RenderSetup; setRenderSetup(p: Partial<RenderSetup>): void }

/** Ilumina con un entorno del dibujo. Al pasar de una foto a otra se conserva cómo estaba el fondo. */
export function lightWith(doc: SceneHost, id: string): void {
  const from = doc.renderSetup.lighting === 'image'
  doc.setRenderSetup({ lighting: 'image', envImage: id, envRotation: 0, ...(from ? {} : { envIntensity: 1, showSky: true, backdrop: 'ground', envHeight: 1600 }) })
}
/** Lo que vuelve a la luz de estudio cuando se deja de usar una foto. */
export const STUDIO_AGAIN: Partial<RenderSetup> = { lighting: 'studio', showSky: false, backdrop: 'cyclorama', envRotation: 0 }
/** Cambia de luz. Afuera se ve el cielo sobre un piso; adentro, el telón. */
export function lightingPatch(s: Pick<RenderSetup, 'lighting'>, lighting: RenderSetup['lighting']): Partial<RenderSetup> {
  const outside = (l: RenderSetup['lighting']): boolean => l === 'sun' || l === 'overcast'
  const out = outside(lighting)
  return { lighting, ...(s.lighting === 'image' || out !== outside(s.lighting) ? { showSky: out, backdrop: out ? 'floor' : 'cyclorama' } : {}) }
}
/** Saca un entorno del dibujo; si lo iluminaba, vuelve la luz de estudio. */
export function dropEnvironment(doc: SceneHost, id: string): void {
  const s = doc.renderSetup
  removeEnvironment(doc, id)
  if (s.envImage === id) doc.setRenderSetup({ envImage: null, ...(s.lighting === 'image' ? STUDIO_AGAIN : {}) })
}
