import { useStore } from '../../store/store'
import type { Entity, SolidEntity } from '../../core/document/types'
import { faceAt, faceMaterials, facePoints, similarFaces } from '../../core/editing/faceLooks'
import { hasLooks } from '../../core/editing/solidActive'
import { solidTopology } from '../../core/editing/topology'
import { assignMaterial, clearFaces, describeSelection, editMap, editParam, isRendered, makeUnique, materialIdOf, ownMaterial, unusedMaterials, type PaintTarget } from '../../core/materials/assign'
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
import { useRender, type PickedFace, type RenderEditKind } from '../../store/render'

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

/** Las caras elegidas, por pieza. */
export function byPart(faces: readonly PickedFace[]): Map<string, PickedFace[]> {
  const out = new Map<string, PickedFace[]>()
  for (const f of faces) out.set(f.id, [...(out.get(f.id) ?? []), f])
  return out
}
/** Lo elegido, para pintarlo: las caras o, si no hay ninguna, las piezas. */
export function targets(ids: readonly string[] = st().selection, faces: readonly PickedFace[] = useRender.getState().faces): PaintTarget[] {
  if (!faces.length) return chosen(ids)
  return [...byPart(faces)].flatMap(([id, picks]) => {
    const entity = st().doc.getEntity(id)
    return entity?.type === 'SOLID3D' ? [{ entity, faces: picks }] : []
  })
}

const setFaces = (faces: readonly PickedFace[]): void => {
  if (faces.length) useStore.setState({ selection: [] })
  useRender.getState().set({ faces })
}
/** Suelta las piezas y las caras elegidas. */
export function pickNothing(): void {
  useStore.setState({ selection: [] })
  setFaces([])
}

/** Clic en una pieza: suma; con Shift, quita. En el vacío suelta todo. */
export function pickPiece(id: string | null, remove: boolean): void {
  const cur = st().selection
  if (!id) {
    if (!remove) pickNothing()
    return
  }
  setFaces([])
  useStore.setState({ selection: remove ? cur.filter((x) => x !== id) : cur.includes(id) ? cur : [...cur, id] })
}
export function pickPieces(ids: string[], remove: boolean): void {
  const cur = st().selection
  setFaces([])
  useStore.setState({ selection: remove ? cur.filter((x) => !ids.includes(x)) : [...new Set([...cur, ...ids])] })
}

/** Qué cara es, en la topología de su pieza; −1 si ya no está. */
function faceIndex(f: PickedFace): number {
  const e = st().doc.getEntity(f.id)
  const topo = e?.type === 'SOLID3D' ? solidTopology(e.props) : null
  return topo ? faceAt(topo, f.at, f.n) : -1
}
const sameFace = (a: PickedFace, b: PickedFace): boolean => a.id === b.id && faceIndex(a) === faceIndex(b)

/** Lo tocado en el modelo o en la imagen. */
export interface Touched {
  id: string
  point: Vec3
  normal: Vec3
}
/** La cara tocada, o por qué no se puede pintar sola. */
export function faceOf(h: Touched): PickedFace | string {
  const e = st().doc.getEntity(h.id)
  if (e?.type === 'INSERT') return 'Faces inside a block cannot be picked. Explode it, or give the whole part a material.'
  if (e?.type !== 'SOLID3D') return 'Only solids have faces to pick. Give the whole part a material.'
  const f = { id: h.id, at: h.point, n: h.normal }
  return faceIndex(f) < 0 ? 'This face could not be found. Try another point of it.' : f
}
/** Clic con las caras a elegir: suma la tocada; con Shift, la quita. En el vacío suelta todo. */
export function pickFace(h: Touched | null, remove: boolean): void {
  if (!h) return remove ? undefined : pickNothing()
  const f = faceOf(h)
  if (typeof f === 'string') return st().notify(f)
  const { faces } = useRender.getState()
  const rest = faces.filter((x) => !sameFace(x, f))
  if (remove) setFaces(rest)
  else if (rest.length === faces.length) setFaces([...faces, f])
}
/** Lo que se toca en el modelo o en la imagen: una pieza o, si se eligen caras, la cara. */
export function pickAt(h: Touched | null, remove: boolean): void {
  if (useRender.getState().by === 'face') pickFace(h, remove)
  else pickPiece(h?.id ?? null, remove)
}
/** Pasa a elegir piezas o caras. Lo elegido no se pierde: de las caras quedan sus piezas. */
export function pickBy(by: 'part' | 'face'): void {
  const { faces, set } = useRender.getState()
  if (by === 'part') useStore.setState({ selection: [...new Set(faces.length ? faces.map((f) => f.id) : st().selection)] })
  else useStore.setState({ selection: [] })
  set({ by, faces: [] })
}
/** Suma las caras de las mismas piezas que se parecen a las elegidas: la misma superficie y del mismo tamaño. */
export function pickSimilar(): void {
  const { faces } = useRender.getState()
  const out = [...faces]
  for (const [id, picks] of byPart(faces)) {
    const e = st().doc.getEntity(id) as SolidEntity
    const topo = solidTopology(e.props)
    if (!topo) continue
    const at = facePoints(topo)
    const have = new Set(picks.map((p) => faceAt(topo, p.at, p.n)))
    for (const f of similarFaces(topo, have)) if (!have.has(f)) out.push({ id, ...at[f] })
  }
  setFaces(out)
}

/** Qué se está editando: un arrastre sobre lo mismo es un solo paso. */
export const editing = (): string => `${st().selection.join()}|${useRender.getState().faces.map((f) => `${f.id}:${f.at.join()}`).join('|')}`
/** Al editar lo que muestra un material ajeno, pasa a tener uno propio: cambian las piezas, no sólo el material. */
const editKind = (): RenderEditKind => (describeSelection(st().doc, targets()).bare ? 'scene' : 'material')

export function setMaterialParam(key: MaterialParam, value: unknown, live: boolean): void {
  st().editRender('Material', editKind(), (doc) => editParam(doc, targets(), key, value), live ? `mat:${key}:${editing()}` : undefined)
}

export function setMaterialMap(slot: MapSlot, tex: TextureRef | null): void {
  st().editRender('Texture', editKind(), (doc) => editMap(doc, targets(), slot, tex))
}

/** Un material de la biblioteca de fábrica, de una propia o del dibujo (el único con id). */
export type AnyMaterial = LibraryItem | SavedMaterial | MaterialDef

/** Aplica un material a unas piezas o caras. */
export function applyMaterial(m: AnyMaterial, to: readonly PaintTarget[] = targets()): void {
  if (!to.length) return
  st().editRender(m.name, 'scene', (doc) => assignMaterial(doc, to, ownMaterial(doc, m).id))
}
/** Suelta un material sobre lo que hay en un punto: a todo lo elegido, si es parte de eso; si no, sólo a la pieza o la cara. */
export function dropOn(m: AnyMaterial, h: Touched): void {
  const { by, faces } = useRender.getState()
  if (by === 'face') {
    const f = faceOf(h)
    if (typeof f === 'string') return st().notify(f)
    if (!faces.some((x) => sameFace(x, f))) setFaces([f])
  } else if (!st().selection.includes(h.id)) useStore.setState({ selection: [h.id] })
  applyMaterial(m)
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
  st().editRender('Remove material', 'scene', (doc) => assignMaterial(doc, targets(), null))
}
export function separateMaterial(): void {
  st().editRender('Make material unique', 'scene', (doc) => makeUnique(doc, targets()))
}
/** Las piezas elegidas vuelven a ser enteras de su material. */
export function clearFaceMaterials(): void {
  st().editRender('Remove face materials', 'scene', (doc) => clearFaces(doc, chosen()))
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
/** Elige lo que usa un material: las piezas o, si se eligen caras o sólo lo llevan caras, esas caras. */
export function selectByMaterial(id: string): void {
  const { doc } = st()
  const parts = doc.modelEntities.filter((e) => isRendered(e) && materialIdOf(e, doc.layers) === id)
  if (parts.length && useRender.getState().by === 'part') return useStore.setState({ selection: parts.map((e) => e.id) })
  const faces = doc.modelEntities.flatMap((e): PickedFace[] => {
    const topo = e.type === 'SOLID3D' && hasLooks(e.props) ? solidTopology(e.props) : null
    if (!topo) return []
    const at = facePoints(topo)
    return [...faceMaterials((e as SolidEntity).props)].flatMap(([f, m]) => (m === id ? [{ id: e.id, ...at[f] }] : []))
  })
  if (!faces.length) return
  useRender.getState().set({ by: 'face' })
  setFaces(faces)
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
