import { useStore } from '../../store/store'
import type { Entity } from '../../core/document/types'
import { addMaterial, assignMaterial, editMap, editParam, isRendered, makeUnique } from '../../core/materials/assign'
import type { LibraryItem } from '../../core/materials/library'
import { MATERIAL_DEFAULTS, type MapSlot, type MaterialDef, type MaterialParam, type TextureRef } from '../../core/materials/types'
import type { RenderSetup } from '../../core/render/setup'
import type { RenderEditKind } from '../../store/render'

/** Cambios de materiales y ajustes del render: cada uno deja un paso de deshacer (un arrastre entero, uno solo). */
const st = useStore.getState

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
  st().editRender('Texture', chosen().some((e) => !e.material) ? 'scene' : 'material', (doc) => {
    editMap(doc, chosen(), slot, tex)
    // Una textura de color con el color oscuro de antes queda negra: se arranca del blanco del material.
    if (tex && slot === 'color' && 'image' in tex) editParam(doc, chosen(), 'color', '#ffffff')
    if (tex && slot === 'emission') editParam(doc, chosen(), 'emission', 5)
    if (tex && slot === 'metalness') editParam(doc, chosen(), 'metalness', 1)
    if (tex && slot === 'roughness') editParam(doc, chosen(), 'roughness', 1)
  })
}

/** Aplica un material (de la biblioteca o del dibujo) a unas piezas. */
export function applyMaterial(m: LibraryItem | MaterialDef, ids: readonly string[] = st().selection): void {
  const ents = chosen(ids)
  if (!ents.length) return
  st().editRender(m.name, 'scene', (doc) => {
    const own = 'id' in m ? doc.materials.find((x) => x.id === m.id) : doc.materials.find((x) => x.name === m.name && sameAsLibrary(x, m))
    assignMaterial(doc, ents, (own ?? addMaterial(doc, m)).id)
  })
}

/** ¿El material del dibujo sigue igual al de la biblioteca? (si se editó, se agrega otro) */
function sameAsLibrary(m: MaterialDef, item: LibraryItem): boolean {
  const sorted = (o: object): string => JSON.stringify(Object.entries(o).filter(([k]) => k !== 'id').sort(([a], [b]) => (a < b ? -1 : 1)))
  return sorted(m) === sorted(item)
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
  applyMaterial({ name: 'New material', category: 'Custom', color: MATERIAL_DEFAULTS.color })
}
/** Borra del dibujo los materiales que ninguna pieza ni capa usa. */
export function purgeMaterials(): number {
  const { doc } = st()
  const used = new Set<string | undefined>(doc.layers.map((l) => l.material))
  for (const e of doc.everyEntity()) used.add(e.material)
  const keep = doc.materials.filter((m) => used.has(m.id))
  const n = doc.materials.length - keep.length
  if (n) st().editRender('Purge materials', 'material', (d) => d.setMaterials(keep))
  return n
}
export function selectByMaterial(id: string): void {
  const { doc } = st()
  const layers = new Set(doc.layers.filter((l) => l.material === id).map((l) => l.id))
  useStore.setState({ selection: doc.modelEntities.filter((e) => isRendered(e) && (e.material ? e.material === id : layers.has(e.layer))).map((e) => e.id) })
}

export function setSetup(kind: RenderEditKind, patch: Partial<RenderSetup>, live = false): void {
  st().editRender(kind === 'camera' ? null : 'Render settings', kind, (doc) => doc.setRenderSetup(patch), live ? `setup:${Object.keys(patch).join()}` : undefined)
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
