import type { DocumentModel } from '../core/document/DocumentModel'
import type { Vec3 } from '../core/math'
import { parseColor } from '../core/commands/impl/layertools'
import { bodyMapping, lookIds, ownFaceMappings } from '../core/editing/faceLooks'
import { trackText } from '../core/animation/timeline'
import { unitToMm } from '../core/layout/scale'
import { isRendered } from '../core/materials/assign'
import { MATERIAL_DEFAULTS, type MaterialDef, type MaterialParam } from '../core/materials/types'
import { addEnvironment, dropEnvironment, INCLUDED_ENVIRONMENTS, lightAzimuth, lightingPatch, lightWith, turnFor, type EnvironmentImage, type SceneHost } from '../core/render/environments'
import { fitCamera } from '../core/render/lens'
import { addCamera, addLight, distance, editCamera, editLight, removeCamera } from '../core/render/scene'
import { patchSetup, RENDER_DEFAULTS, SETUP_CHOICES, SETUP_RANGE, type RenderLight, type RenderSetup, type SceneCamera } from '../core/render/setup'
import type { RenderEditKind } from '../store/render'
import { capTokens } from './context'
import { data, n, p3 } from './describe'
import { boxOf, Report } from './sceneReport'
import type { AgentHost, ToolResult } from './tools'

/** La escena del render para el agente: leerla y cambiarla, con las mismas funciones que la vista de Render. */

const SCENE_MAX_TOKENS = 3000
const MAX_IDS = 12

// --- Leer -------------------------------------------------------------------------------------------------

const cameraLine = (c: SceneCamera, active: boolean): string =>
  `${active ? '*' : '-'} ${c.id} ${data(c.name, 60)}: at ${p3(c.position)} looking at ${p3(c.target)}, ${n(c.focalLength)} mm, ${c.fStop ? `f/${n(c.fStop)}${c.focus ? ` focused at ${p3(c.focus)}` : ''}` : 'all in focus'}, exposure ${n(c.exposure)}${c.straightVerticals ? ', straight verticals' : ''}`
const lightLine = (l: RenderLight): string =>
  `- ${l.id} ${data(l.name, 60)}: ${l.kind} at ${p3(l.position)}${l.kind === 'point' ? '' : ` towards ${p3(l.target)}`}, intensity ${n(l.intensity)}, color ${l.color}${l.kind === 'area' ? `, ${n(l.size[0])}×${n(l.size[1])} mm` : ''}${l.kind === 'spot' ? `, angle ${n(l.angle)}, softness ${n(l.softness)}` : ''}${l.on ? '' : ' (off)'}`

const photoOf = (doc: Pick<DocumentModel, 'environments'>, s: RenderSetup): EnvironmentImage | undefined => (s.lighting === 'image' ? doc.environments.find((e) => e.id === s.envImage) : undefined)

function lightingLines(s: RenderSetup, photo: EnvironmentImage | undefined): string[] {
  const env = photo ? `environment ${data(photo.name, 60)} (${photo.id}), its strongest light comes from azimuth ${n(Math.round(lightAzimuth(photo, s.envRotation)))}, photo taken at ${n(s.envHeight)} mm` : s.lighting
  return [
    `Lighting: ${env}, brightness ${n(s.envIntensity)}, turned ${n(s.envRotation)}°${s.lighting === 'sun' ? `; sun azimuth ${n(s.sunAzimuth)}, elevation ${n(s.sunElevation)}, turbidity ${n(s.turbidity)}, clouds ${n(s.clouds)}` : ''}`,
    `Backdrop: ${s.backdrop} ${s.backdropColor}; behind it ${s.transparent ? 'transparent' : s.showSky ? 'the sky or environment' : s.backgroundColor}. Rounded edges ${n(s.edgeWidth)} mm.`,
    `Image: ${s.width}×${s.height}, ${s.samples} samples, denoise ${s.denoise ? 'on' : 'off'}, tone mapping ${s.toneMapping}. Animation: ${s.animFormat}, ${s.animSide} px, ${s.animSamples} samples.`,
  ]
}

/** Parámetros propios de un material y sus texturas. */
export function materialLine(m: Omit<MaterialDef, 'id'> & { id?: string }): string {
  const own = (Object.keys(MATERIAL_DEFAULTS) as MaterialParam[]).filter((k) => m[k] !== undefined).map((k) => `${k} ${typeof m[k] === 'number' ? n(m[k] as number) : m[k]}`)
  const maps = Object.entries(m.maps ?? {}).map(([slot, t]) => `${slot}=${'image' in t ? `image ${t.image}` : `${t.proc}${t.seed === undefined ? '' : ` (seed ${n(t.seed)})`}`}`)
  return `${m.id ? `${m.id} ` : ''}${data(m.name, 60)}: ${own.join(', ') || 'all defaults'}${maps.length ? `; maps ${maps.join(', ')}` : ''}`
}

const idList = (list: readonly string[]): string => `${list.slice(0, MAX_IDS).join(', ')}${list.length > MAX_IDS ? `, …${list.length - MAX_IDS} more` : ''}`

/** Los materiales con qué piezas y capas los usan, y las piezas sin ninguno. */
function materialLines(doc: DocumentModel): string[] {
  const own = new Map<string, string[]>()
  const bare: string[] = []
  const faces = new Map<string, string[]>()
  const mapped: string[] = []
  const layers = new Map(doc.layers.map((l) => [l.id, l.material]))
  const parts = doc.modelEntities.filter(isRendered)
  for (const e of parts) {
    if (e.material) own.set(e.material, [...(own.get(e.material) ?? []), e.id])
    else if (!layers.get(e.layer)) bare.push(e.id)
    if (e.type === 'SOLID3D') for (const id of lookIds(e.props)) faces.set(id, [...(faces.get(id) ?? []), e.id])
    const whole = e.type === 'SOLID3D' ? bodyMapping(e.props) : e.type === 'MESH3D' ? e.props.mapping : undefined
    const some = e.type === 'SOLID3D' && ownFaceMappings(e.props).size
    if (whole || some) mapped.push(`${e.id} ${[whole?.kind, some ? `${some} face(s)` : ''].filter(Boolean).join(' + ')}`)
  }
  const users = (m: MaterialDef): string => {
    const on = doc.layers.filter((l) => l.material === m.id).map((l) => data(l.name, 60))
    const ids = own.get(m.id) ?? []
    const some = faces.get(m.id) ?? []
    return [on.length ? `layers ${on.join(', ')}` : '', ids.length ? `${ids.length} object(s): ${idList(ids)}` : '', some.length ? `faces of ${idList(some)}` : ''].filter(Boolean).join('; ') || 'not used in the model'
  }
  return [
    ...(doc.materials.length ? ['Materials in the drawing:', ...doc.materials.map((m) => `- ${materialLine(m)} → ${users(m)}`)] : ['Materials in the drawing: none.']),
    parts.length ? `Objects without a material (they render with their color): ${bare.length ? `${bare.length}: ${idList(bare)}` : 'none'}` : 'There is nothing to render: it shows solids, meshes, regions and blocks with them.',
    ...(mapped.length ? [`Own mapping of the texture: ${idList(mapped)}`] : []),
  ]
}

export function renderSceneText(doc: DocumentModel): string {
  const s = doc.renderSetup
  const box = boxOf(doc, doc.modelEntities.filter(isRendered))
  const textures = doc.textureKeys
  const lines = [
    `Units: ${doc.units}. Model box: ${box ? `${p3(box.min)} .. ${p3(box.max)}` : 'empty'}. Azimuths: 0 = +Y, 90 = +X, 180 = −Y (the front), 270 = −X.`,
    ...lightingLines(s, photoOf(doc, s)),
    ...(s.cameras.length ? ['Cameras (* = the one that renders):', ...s.cameras.map((c) => cameraLine(c, c.id === s.activeCamera))] : ['Cameras: none (the render frames the model by itself).']),
    ...(s.lights.length ? ['Lights:', ...s.lights.map(lightLine)] : ['Lights: none of its own.']),
    ...materialLines(doc),
    ...(doc.libraries.length ? ['Own material libraries:', ...doc.libraries.map((l) => `- ${data(l.name, 60)}: ${l.materials.map((m) => data(m.name, 60)).join(', ') || 'empty'}`)] : []),
    ...(textures.length ? [`Images loaded for textures: ${textures.join(', ')}`] : []),
    ...(doc.environments.length ? [`Environments in the drawing: ${doc.environments.map((e) => `${e.id} ${data(e.name, 60)}`).join(', ')}`] : []),
    `Included environments: ${INCLUDED_ENVIRONMENTS.map((e) => e.source).join(', ')}`,
    ...(doc.animations.length ? ['Animations:', ...doc.animations.map((a) => `- ${data(a.name, 60)}: ${n(a.duration)} s at ${a.fps} fps${a.tracks.map((t, i) => `; track ${i + 1}: ${data(trackText(t, doc.joints, s.cameras), 300)}`).join('')}`)] : ['Animations: none.']),
  ]
  return capTokens(lines.join('\n'), SCENE_MAX_TOKENS, '…(cut: the drawing has more)')
}

// --- Cambiar ----------------------------------------------------------------------------------------------

/** Los ajustes sueltos que se pueden pedir. */
export const SETTINGS = (Object.keys(RENDER_DEFAULTS) as Array<keyof RenderSetup>).filter((k) => !['envImage', 'lights', 'cameras', 'activeCamera'].includes(k))

interface CameraArg {
  id?: string
  name?: string
  position?: Vec3
  target?: Vec3
  frame?: { azimuth: number; elevation: number; ids?: string[] }
  focalLength?: number
  fStop?: number
  focus?: Vec3 | null
  exposure?: number
  straightVerticals?: boolean
  active?: boolean
  remove?: boolean
}
type LightArg = Partial<RenderLight> & { remove?: boolean }
export interface SceneArgs {
  settings?: Record<string, unknown>
  environment?: string
  /** Rumbo del que tiene que venir la luz más fuerte del entorno. */
  environmentLightFrom?: number
  removeEnvironment?: string
  cameras?: CameraArg[]
  lights?: LightArg[]
}

/** El primero con ese id o, si no, ese nombre. */
export function named<T extends { id: string; name: string }>(list: readonly T[], key: string): T | undefined {
  const k = key.trim().toLowerCase()
  return list.find((x) => x.id === key) ?? list.find((x) => x.name.toLowerCase() === k)
}

/** La escena mientras se arma el cambio: recién al final va al dibujo, en un paso. */
class Draft implements SceneHost {
  renderSetup: RenderSetup
  environments: EnvironmentImage[]
  constructor(readonly doc: DocumentModel) {
    this.renderSetup = doc.renderSetup
    this.environments = [...doc.environments]
  }
  setRenderSetup(p: Partial<RenderSetup>): void {
    this.renderSetup = patchSetup(this.renderSetup, p)
  }
  setEnvironments(list: EnvironmentImage[]): void {
    this.environments = list
  }
}

/** Un valor suelto listo para el dibujo, o por qué no sirve. */
function settingValue(key: keyof RenderSetup, v: unknown): { value: unknown } | string {
  const choices = SETUP_CHOICES[key]
  if (choices) return choices.includes(v as string) ? { value: v } : `${key} must be one of ${choices.join(', ')}`
  const def = RENDER_DEFAULTS[key]
  if (typeof def === 'boolean') return typeof v === 'boolean' ? { value: v } : `${key} must be true or false`
  if (typeof def === 'string') {
    const c = parseColor(String(v))
    return c ? { value: c } : `${key} must be a color like #d8d6d2`
  }
  const [lo, hi] = SETUP_RANGE[key]!
  return typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? { value: v } : `${key} must be a number from ${lo} to ${hi}`
}

function applySettings(d: Draft, settings: Record<string, unknown>, r: Report): void {
  const patch: Partial<RenderSetup> = {}
  for (const [k, v] of Object.entries(settings)) {
    const key = k as keyof RenderSetup
    if (!SETTINGS.includes(key)) {
      r.no(`settings.${k} is not known (use ${SETTINGS.join(', ')})`)
      continue
    }
    const got = settingValue(key, v)
    if (typeof got === 'string') r.no(got)
    else if (key === 'lighting' && v === 'image' && d.renderSetup.lighting !== 'image') r.no('lighting image needs an environment: pass environment with the name of one')
    else Object.assign(patch, { [key]: got.value })
  }
  if (patch.lighting && patch.lighting !== d.renderSetup.lighting) d.setRenderSetup(lightingPatch(d.renderSetup, patch.lighting))
  if (patch.backdrop === 'ground' && d.renderSetup.lighting !== 'image') {
    delete patch.backdrop
    r.no('backdrop ground is the ground of an environment photo: choose an environment first, or use floor')
  }
  delete patch.lighting
  if (Object.keys(patch).length) d.setRenderSetup(patch)
}

/** El encuadre pedido, o por qué no se puede. */
function framed(d: Draft, f: NonNullable<CameraArg['frame']>, focal: number): Pick<SceneCamera, 'position' | 'target'> | string {
  const { doc } = d
  const ents = f.ids?.length ? f.ids.flatMap((id) => doc.getEntity(id) ?? []) : doc.modelEntities.filter(isRendered)
  const box = boxOf(doc, ents)
  if (!box) return f.ids?.length ? `none of the objects to frame exist: ${f.ids.join(', ')}` : 'there is nothing to frame: the model has no solids'
  return fitCamera(box, f.azimuth, f.elevation, focal, d.renderSetup.width / d.renderSetup.height)
}

function applyCamera(d: Draft, c: CameraArg, r: Report): void {
  const s = d.renderSetup
  const old = c.id === undefined ? undefined : named(s.cameras, c.id)
  const what = old ? old.id : c.id !== undefined ? data(c.id, 60) : `the new camera${c.name ? ` ${data(c.name, 60)}` : ''}`
  if (c.id !== undefined && !old) return r.no(`there is no camera ${what} (leave id out to add one)`)
  if (c.remove) {
    if (!old) return r.no('remove needs the id of a camera')
    d.setRenderSetup(removeCamera(s, old.id))
    return r.ok(`Removed camera ${old.id}.`)
  }
  const focal = Math.min(400, Math.max(8, c.focalLength ?? old?.focalLength ?? 50))
  const at = c.frame ? framed(d, c.frame, focal) : { position: c.position ?? old?.position, target: c.target ?? old?.target }
  if (typeof at === 'string') return r.no(`${what}: ${at}`)
  if (!at.position || !at.target) return r.no(`${what} needs position and target, or frame`)
  if (distance(at.position, at.target) < 1e-6) return r.no(`${what}: position and target are the same point`)
  const { id: _id, frame: _frame, active, remove: _remove, focus, ...rest } = c
  void [_id, _frame, _remove]
  const patch = { ...rest, position: at.position, target: at.target, focalLength: focal, ...(focus === undefined ? {} : { focus: focus ?? undefined }) }
  let id = old?.id
  if (id) d.setRenderSetup(editCamera(s, id, patch))
  else {
    const made = addCamera(s, patch)
    id = made.activeCamera
    d.setRenderSetup(active === false && s.activeCamera ? { cameras: made.cameras } : made)
  }
  if (active && d.renderSetup.activeCamera !== id) d.setRenderSetup({ activeCamera: id })
  const now = d.renderSetup.cameras.find((x) => x.id === id)!
  r.ok(`${old ? 'Changed' : 'Added'} camera ${cameraLine(now, false).slice(2)}${d.renderSetup.activeCamera === id ? ' (it renders)' : ''}`)
}

function applyLight(d: Draft, l: LightArg, r: Report): void {
  const s = d.renderSetup
  const old = l.id === undefined ? undefined : named(s.lights, l.id)
  if (l.id !== undefined && !old) return r.no(`there is no light ${data(l.id, 60)} (leave id out to add one)`)
  if (l.remove) {
    if (!old) return r.no('remove needs the id of a light')
    d.setRenderSetup({ lights: s.lights.filter((x) => x.id !== old.id) })
    return r.ok(`Removed light ${old.id}.`)
  }
  const color = l.color === undefined ? undefined : parseColor(l.color)
  if (color === null) return r.no(`the color of light ${old?.id ?? data(l.name ?? 'new', 60)} must be like #ffe0b0`)
  const { id: _id, remove: _remove, ...rest } = l
  void [_id, _remove]
  const patch = { ...rest, ...(color ? { color } : {}) }
  let id = old?.id
  if (id) d.setRenderSetup(editLight(s, id, patch))
  else {
    const box = boxOf(d.doc, d.doc.modelEntities.filter(isRendered))
    const target = l.target ?? (box && ([0, 1, 2].map((i) => (box.min[i] + box.max[i]) / 2) as Vec3))
    if (!l.kind || !l.position || !target) return r.no('a new light needs kind and position (and target, when there is no model to aim at)')
    const made = addLight(s, { ...patch, kind: l.kind, position: l.position, target }, unitToMm(d.doc.units))
    id = made.id
    d.setRenderSetup({ lights: made.lights })
  }
  r.ok(`${old ? 'Changed' : 'Added'} light ${lightLine(d.renderSetup.lights.find((x) => x.id === id)!).slice(2)}`)
}

/** Ilumina con un entorno del dibujo o uno de los incluidos, que se baja la primera vez. */
async function applyEnvironment(host: AgentHost, d: Draft, name: string, r: Report): Promise<void> {
  const k = name.trim().toLowerCase()
  const have = named(d.environments, name) ?? d.environments.find((e) => e.source === k)
  if (have) {
    lightWith(d, have.id)
    return r.ok(`Lit by environment ${data(have.name, 60)}.`)
  }
  const about = INCLUDED_ENVIRONMENTS.find((e) => e.source === k || e.name.toLowerCase() === k)
  if (!about) return r.no(`there is no environment ${data(name, 60)}. Included: ${INCLUDED_ENVIRONMENTS.map((e) => e.source).join(', ')}. Only the user can load an HDRI file, in Render ▸ Environment`)
  const got = await host.environment?.(about.source)
  if (!got) return r.no(`the environment ${about.source} could not be loaded here`)
  lightWith(d, addEnvironment(d, got))
  r.ok(`Lit by environment ${about.name}, now saved in the drawing.`)
}

/** Qué tan a fondo hay que rehacer la imagen. */
function kindOf(a: RenderSetup, b: RenderSetup): RenderEditKind {
  const keys = (Object.keys(b) as Array<keyof RenderSetup>).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]))
  const only = (...list: Array<keyof RenderSetup>): boolean => keys.every((k) => list.includes(k))
  if (only('animFormat', 'animSamples', 'animSide', 'toneMapping')) return 'look'
  if (only('cameras', 'activeCamera', 'camera', 'fStop', 'exposure', 'straightVerticals')) return 'camera'
  if (only('width', 'height', 'samples', 'denoise')) return 'output'
  return only('lights', 'sunAzimuth', 'sunElevation', 'turbidity', 'clouds', 'envIntensity', 'envRotation') ? 'light' : 'scene'
}

/** `edit_render_scene`: un paso de deshacer con todo lo pedido que se pudo. */
export async function editRenderScene(host: AgentHost, a: SceneArgs): Promise<ToolResult> {
  const { doc } = host
  const r = new Report()
  const from = doc.renderSetup
  const d = new Draft(doc)
  if (a.environment !== undefined) await applyEnvironment(host, d, a.environment, r)
  if (a.settings) applySettings(d, a.settings, r)
  if (a.environmentLightFrom !== undefined) {
    const photo = photoOf(d, d.renderSetup)
    if (photo) d.setRenderSetup({ envRotation: turnFor(photo, a.environmentLightFrom) })
    else r.no('environmentLightFrom turns an environment photo: choose an environment first')
  }
  if (a.removeEnvironment !== undefined) {
    const e = named(d.environments, a.removeEnvironment)
    if (e) dropEnvironment(d, e.id)
    else r.no(`there is no environment ${data(a.removeEnvironment, 60)} in the drawing`)
  }
  for (const c of a.cameras ?? []) applyCamera(d, c, r)
  for (const l of a.lights ?? []) applyLight(d, l, r)
  // Mientras se bajaba un entorno, el dibujo pudo ser reemplazado por otro.
  if (host.doc !== doc) return { text: 'The drawing was replaced while this was running: nothing was changed.', isError: true }
  const photos = d.environments.length !== doc.environments.length || d.environments.some((e, i) => e.id !== doc.environments[i].id)
  const changed = photos || JSON.stringify(from) !== JSON.stringify(d.renderSetup)
  if (changed)
    host.editRender!('Render scene', photos ? 'scene' : kindOf(from, d.renderSetup), (doc) => {
      if (photos) doc.setEnvironments(d.environments)
      doc.setRenderSetup(d.renderSetup)
    })
  if (a.settings || a.environment !== undefined || a.environmentLightFrom !== undefined || a.removeEnvironment !== undefined) r.done.push(...lightingLines(d.renderSetup, photoOf(d, d.renderSetup)))
  return r.result(changed)
}
