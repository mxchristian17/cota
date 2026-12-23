import { useStore } from '../../store/store'
import type { Entity } from '../../core/document/types'
import { assignMaterial, editMap, editParam, isRendered, makeUnique, ownMaterial, unusedMaterials } from '../../core/materials/assign'
import type { DocumentModel } from '../../core/document/DocumentModel'
import { addLibrary, LIBRARY_FILE_EXT, patchLibrary, readLibraryFile, removeLibrary, saveToLibrary, writeLibraryFile, type SavedMaterial } from '../../core/materials/libraries'
import type { LibraryItem } from '../../core/materials/library'
import { MATERIAL_DEFAULTS, type MapSlot, type MaterialDef, type MaterialParam, type TextureRef } from '../../core/materials/types'
import type { Vec3 } from '../../core/math'
import type { RenderLight, RenderSetup, SceneCamera } from '../../core/render/setup'
import * as scene from '../../core/render/scene'
import type { NewCamera } from '../../core/render/scene'
import { addEnvironment, dropEnvironment, INCLUDED_ENVIRONMENTS, lightWith, readEnvironments, removeEnvironment, type EnvironmentImage } from '../../core/render/environments'
import { deviceBudget } from '../../render/realistic/budget'
import type { Pixels } from '../../render/realistic/types'
import type { RenderEditKind } from '../../store/render'

/** Cambios de materiales y ajustes del render: cada uno deja un paso de deshacer (un arrastre entero, uno solo). */
const st = useStore.getState

/** Baja un archivo; quien llama suelta la dirección que devuelve. */
export function saveFile(blob: Blob, name: string): string {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  return url
}

/** Piezas elegidas que pueden llevar material. */
export function chosen(ids: readonly string[] = st().selection): Entity[] {
  return ids.flatMap((id) => st().doc.getEntity(id) ?? []).filter(isRendered)
}

/** Clic en una pieza: suma; con Shift, quita. En el vacío suelta todo. */
export function pickPiece(id: string | null, remove: boolean): void {
  const cur = st().selection
  if (!id) {
    if (!remove) useStore.setState({ selection: [] })
    return
  }
  useStore.setState({ selection: remove ? cur.filter((x) => x !== id) : cur.includes(id) ? cur : [...cur, id] })
}
export function pickPieces(ids: string[], remove: boolean): void {
  const cur = st().selection
  useStore.setState({ selection: remove ? cur.filter((x) => !ids.includes(x)) : [...new Set([...cur, ...ids])] })
}

export function setMaterialParam(key: MaterialParam, value: unknown, live: boolean): void {
  const ids = st().selection
  const bare = chosen().some((e) => !e.material)
  st().editRender('Material', bare || key === 'mapProjection' ? 'scene' : 'material', (doc) => editParam(doc, chosen(), key, value), live ? `mat:${key}:${ids.join()}` : undefined)
}

export function setMaterialMap(slot: MapSlot, tex: TextureRef | null): void {
  st().editRender('Texture', chosen().some((e) => !e.material) ? 'scene' : 'material', (doc) => editMap(doc, chosen(), slot, tex))
}

/** Un material de la biblioteca de fábrica, de una propia o del dibujo (el único con id). */
export type AnyMaterial = LibraryItem | SavedMaterial | MaterialDef

/** Aplica un material a unas piezas. */
export function applyMaterial(m: AnyMaterial, ids: readonly string[] = st().selection): void {
  const ents = chosen(ids)
  if (!ents.length) return
  st().editRender(m.name, 'scene', (doc) => assignMaterial(doc, ents, ownMaterial(doc, m).id))
}

// --- Bibliotecas propias ----------------------------------------------------------------------------------

/** No cambian ninguna pieza: la imagen no queda vieja. */
const editLibraries = (label: string, fn: (doc: DocumentModel) => void): void => st().editRender(label, 'look', fn)

export function createLibrary(name: string): string {
  let id = ''
  editLibraries('New material library', (doc) => (id = addLibrary(doc, name).id))
  return id
}
/** Guarda un material en una biblioteca; con `library` null, en una nueva. */
export function keepMaterial(m: MaterialDef, library: string | null, group: string): void {
  editLibraries('Save material to library', (doc) => saveToLibrary(doc, library ?? addLibrary(doc, 'My materials').id, m, group))
}
export function dropMaterial(library: string, m: SavedMaterial): void {
  editLibraries('Remove from library', (doc) => patchLibrary(doc, library, { materials: doc.libraries.find((l) => l.id === library)!.materials.filter((x) => x !== m) }))
}
export function renameLibrary(id: string, name: string): void {
  const clean = name.trim().slice(0, 80)
  if (clean) editLibraries('Rename material library', (doc) => patchLibrary(doc, id, { name: clean }))
}
export function deleteLibrary(id: string): void {
  editLibraries('Remove material library', (doc) => removeLibrary(doc, id))
}
export function exportLibrary(id: string): void {
  const { doc } = st()
  const lib = doc.libraries.find((l) => l.id === id)
  if (!lib) return
  const url = saveFile(new Blob([writeLibraryFile(lib, (k) => doc.texture(k))], { type: 'application/json' }), lib.name.replace(/[^\p{L}\p{N}._ -]+/gu, '-') + LIBRARY_FILE_EXT)
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
/** Trae una biblioteca de un `.cotamat`. Devuelve su id, o null si el archivo no sirve. */
export async function importLibrary(file: File): Promise<string | null> {
  const json = await file.text()
  let id: string | null = null
  editLibraries('Import material library', (doc) => {
    const read = readLibraryFile(json, (url) => doc.addTexture(url))
    if (read) id = addLibrary(doc, read.name, read.materials).id
  })
  return id
}

export function clearMaterial(): void {
  st().editRender('Material by layer', 'scene', (doc) => assignMaterial(doc, chosen(), null))
}
export function separateMaterial(): void {
  st().editRender('Make material unique', 'scene', (doc) => makeUnique(doc, chosen()))
}
export function renameMaterial(id: string, name: string): void {
  const clean = name.trim().slice(0, 80)
  if (!clean) return
  st().editRender('Rename material', 'material', (doc) => doc.setMaterials(doc.materials.map((m) => (m.id === id ? { ...m, name: clean } : m))))
}
/** Un material vacío nuevo para lo elegido. */
export function newMaterial(): void {
  applyMaterial({ name: 'New material', color: MATERIAL_DEFAULTS.color })
}
/** Borra del dibujo los materiales que ninguna pieza ni capa usa. */
export function purgeMaterials(): number {
  const { doc } = st()
  const unused = unusedMaterials(doc)
  const n = unused.length
  if (n) st().editRender('Purge materials', 'material', (d) => d.setMaterials(d.materials.filter((m) => !unused.includes(m))))
  return n
}
export function selectByMaterial(id: string): void {
  const { doc } = st()
  const layers = new Set(doc.layers.filter((l) => l.material === id).map((l) => l.id))
  useStore.setState({ selection: doc.modelEntities.filter((e) => isRendered(e) && (e.material ? e.material === id : layers.has(e.layer))).map((e) => e.id) })
}

/** `label` null = sin paso de deshacer (mover la cámara mirando a través de ella es navegar). */
export function setSetup(kind: RenderEditKind, patch: Partial<RenderSetup>, live = false, label: string | null = kind === 'camera' ? 'Camera' : 'Render settings'): void {
  st().editRender(label, kind, (doc) => doc.setRenderSetup(patch), live ? `setup:${Object.keys(patch).join()}` : undefined)
}

// --- Cámaras y luces ------------------------------------------------------------------------------------

const setup = (): RenderSetup => st().doc.renderSetup
/** Agrega una cámara, que pasa a ser la del render. */
export function addCamera(c: NewCamera): string {
  const patch = scene.addCamera(setup(), c)
  setSetup('camera', patch, false, 'Add camera')
  return patch.activeCamera
}
export function patchCamera(id: string, p: Partial<SceneCamera>, live = false): void {
  // El revelado no empieza de nuevo la imagen.
  const kind: RenderEditKind = Object.keys(p).every((k) => k === 'exposure') ? 'look' : 'camera'
  setSetup(kind, scene.editCamera(setup(), id, p), live, 'Camera')
}
export function removeCamera(id: string): void {
  setSetup('camera', scene.removeCamera(setup(), id), false, 'Remove camera')
}
export const activateCamera = (id: string): void => setSetup('camera', { activeCamera: id })

/** Agrega una luz con una fuerza y un tamaño acordes a la distancia a lo que alumbra. `mm`: milímetros por unidad. */
export function addLight(kind: RenderLight['kind'], position: Vec3, target: Vec3, mm: number): string {
  const { lights, id } = scene.addLight(setup(), { kind, position, target }, mm)
  setSetup('light', { lights }, false, 'Add light')
  return id
}
export function patchLight(id: string, p: Partial<RenderLight>, live = false): void {
  setSetup('light', scene.editLight(setup(), id, p), live)
}
export function removeLight(id: string): void {
  setSetup('light', { lights: setup().lights.filter((l) => l.id !== id) }, false, 'Remove light')
}
/** Otra igual, corrida para que se vea. */
export function copyLight(id: string): string | null {
  const made = scene.duplicateLight(setup(), id)
  if (made) setSetup('light', { lights: made.lights }, false, 'Copy light')
  return made?.id ?? null
}

// --- Mapas HDRI -----------------------------------------------------------------------------------------

/** Ajustes de luz: con el suelo de la foto puesto, girarla o subirla mueve también el piso. */
export const lightKind = (): RenderEditKind => (setup().lighting === 'image' && setup().backdrop === 'ground' ? 'scene' : 'light')

export function chooseEnvironment(id: string): void {
  st().editRender('Environment', 'scene', (doc) => lightWith(doc, id))
}

/** Baja uno de los que trae Cota; null si no se pudo. */
export async function fetchIncluded(source: string): Promise<EnvironmentImage | null> {
  const about = INCLUDED_ENVIRONMENTS.find((e) => e.source === source)
  if (!about) return null
  try {
    const r = await fetch(`${import.meta.env.BASE_URL}render/hdri/${source}.json`)
    return readEnvironments([{ ...((await r.json()) as object), id: 'x', source, name: about.name }])[0] ?? null
  } catch {
    return null
  }
}
/** Pone uno de los que trae Cota: se baja la primera vez y queda guardado en el dibujo. */
export async function chooseIncluded(source: string): Promise<boolean> {
  const { doc } = st()
  const own = doc.environments.find((e) => e.source === source)
  if (own) {
    chooseEnvironment(own.id)
    return true
  }
  const e = await fetchIncluded(source)
  if (!e || st().doc !== doc) return false
  st().editRender('Environment', 'scene', (d) => lightWith(d, addEnvironment(d, e)))
  return true
}

/** Los archivos importados en esta sesión, para poder guardarlos después con más detalle. */
const originals = new Map<string, { file: File; full: number }>()
/** Ancho original de un HDRI importado en esta sesión, si se puede volver a leer. */
export const originalWidth = (id: string): number | undefined => originals.get(id)?.full

const asUrl = (p: Pixels, type: string): string => {
  const c = document.createElement('canvas')
  c.width = p.width
  c.height = p.height
  c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(p.data), p.width, p.height), 0, 0)
  return c.toDataURL(type, 0.92)
}

export const isHdr = (name: string): boolean => /\.(hdr|exr)$/i.test(name)

/** Lee un .hdr o .exr, lo guarda en el dibujo a `width` de ancho e ilumina con él. Devuelve por qué no se pudo, o null. */
export async function importEnvironment(file: File, width = 2048, instead?: string): Promise<string | null> {
  const budget = deviceBudget()
  if (file.size > budget.photoFile) return `${file.name} is too large for this device. Use a smaller version of it.`
  const doc = st().doc
  const { Preparer } = await import('../../render/realistic/preparer')
  const worker = new Preparer(budget)
  try {
    const p = await worker.hdri(await file.arrayBuffer(), Math.min(width, budget.kind === 'phone' ? 2048 : 4096))
    if (!p) return `${file.name} is not a full panorama. Use one twice as wide as it is tall.`
    if (st().doc !== doc) return null
    const e: Omit<EnvironmentImage, 'id'> = { name: file.name.replace(/\.\w+$/, '').slice(0, 80), width: p.color.width, height: p.color.height, color: asUrl(p.color, 'image/jpeg'), gain: asUrl(p.gain, 'image/png'), stops: p.stops, light: p.light }
    st().editRender('Import environment', 'scene', (d) => {
      const id = addEnvironment(d, e)
      originals.set(id, { file, full: p.full })
      if (instead && instead !== id) {
        removeEnvironment(d, instead)
        d.setRenderSetup({ envImage: id })
      } else lightWith(d, id)
    })
    return null
  } catch {
    return `${file.name} could not be read. Use an equirectangular .hdr or .exr image.`
  } finally {
    worker.dispose()
  }
}
/** Vuelve a guardar un HDRI importado en esta sesión, con otro ancho. */
export async function resizeEnvironment(id: string, width: number): Promise<string | null> {
  const o = originals.get(id)
  return o ? importEnvironment(o.file, width, id) : null
}
export function deleteEnvironment(id: string): void {
  st().editRender('Remove environment', 'scene', (doc) => dropEnvironment(doc, id))
}

/** Guarda una imagen elegida por el usuario en el dibujo, achicada a lo que sirve como textura. */
export async function importTexture(file: File): Promise<string | null> {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const k = Math.min(1, 2048 / Math.max(img.naturalWidth, img.naturalHeight))
    const c = document.createElement('canvas')
    c.width = Math.max(1, Math.round(img.naturalWidth * k))
    c.height = Math.max(1, Math.round(img.naturalHeight * k))
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
    const data = file.type === 'image/png' ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.9)
    return st().doc.addTexture(data)
  } catch {
    return null
  } finally {
    URL.revokeObjectURL(url)
  }
}
