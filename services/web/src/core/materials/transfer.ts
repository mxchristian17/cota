import type { DocumentData, Entity, Layer, SolidProps } from '../document/types'
import { lookIds, remapLooks } from '../editing/faceLooks'
import { hasLooks } from '../editing/solidActive'
import { freeName, imagesUsed, sameLook } from './material'
import { MAP_SLOTS } from './types'
import type { MapSlot, MaterialDef, TextureRef } from './types'

/** Materiales que viajan con unos objetos a otro dibujo (portapapeles, referencia externa). */
export interface MaterialPack {
  materials?: MaterialDef[]
  textures?: Record<string, string>
}

type Bearer = Pick<Entity, 'material'> | Pick<Layer, 'material'>
/** El sólido de un objeto, si lo es: sus caras pueden llevar otros materiales. */
export const solidOf = (b: object): SolidProps | null => ('type' in b && b.type === 'SOLID3D' && 'props' in b ? (b.props as SolidProps) : null)
/** Los materiales que usa un objeto o una capa: el suyo y los de sus caras. */
export function materialsIn(b: Bearer): string[] {
  const solid = solidOf(b)
  return [...(b.material ? [b.material] : []), ...(solid ? lookIds(solid) : [])]
}

/** Los materiales que usan unos objetos y capas, con sus imágenes; vacío si no usan ninguno. */
export function packMaterials(all: readonly MaterialDef[], texture: (key: string) => string | undefined, bearers: Iterable<Bearer>): MaterialPack {
  const ids = new Set<string>()
  for (const b of bearers) for (const id of materialsIn(b)) ids.add(id)
  const materials = all.filter((m) => ids.has(m.id)).map((m) => structuredClone(m))
  if (!materials.length) return {}
  const textures: Record<string, string> = {}
  for (const k of imagesUsed(materials)) {
    const url = texture(k)
    if (url !== undefined) textures[k] = url
  }
  return { materials, ...(Object.keys(textures).length ? { textures } : {}) }
}

export interface MaterialTarget {
  readonly materials: readonly MaterialDef[]
  setMaterials(list: MaterialDef[]): void
  nextMaterialId(): string
  addTexture(url: string): string
}

/** `Oak 2` → `oak`: el nombre sin el número que le puso `freeName`. */
const rootName = (n: string): string => n.toLowerCase().replace(/ \d+$/, '')

/**
 * Agrega a un dibujo los materiales que llegan con unos objetos. Uno con el mismo nombre y el mismo aspecto es el del
 * dibujo; con el mismo nombre y otro aspecto, entra con el próximo nombre libre: lo pegado se ve como en su origen y lo
 * del dibujo no cambia. Devuelve a qué id pasó cada uno.
 */
export function mergeMaterials(doc: MaterialTarget, pack: MaterialPack): Map<string, string> {
  const ids = new Map<string, string>()
  for (const src of pack.materials ?? []) {
    const m = structuredClone(src)
    for (const slot of MAP_SLOTS) relinkImage(doc, m, slot, pack.textures)
    const same = doc.materials.find((x) => rootName(x.name) === rootName(m.name) && sameLook(x, m))
    if (same) {
      ids.set(src.id, same.id)
      continue
    }
    const made: MaterialDef = { ...m, id: doc.nextMaterialId(), name: freeName(m.name, doc.materials.map((x) => x.name)) }
    doc.setMaterials([...doc.materials, made])
    ids.set(src.id, made.id)
  }
  return ids
}

/** La imagen de un parámetro pasa a la del dibujo de destino; sin sus datos, la textura se quita. */
function relinkImage(doc: MaterialTarget, m: MaterialDef, slot: MapSlot, textures: Record<string, string> | undefined): void {
  const t: TextureRef | undefined = m.maps?.[slot]
  if (!t || !('image' in t)) return
  const url = textures?.[t.image]
  if (url !== undefined) m.maps![slot] = { image: doc.addTexture(url) }
  else delete m.maps![slot]
  if (!Object.keys(m.maps!).length) delete m.maps
}

/** Cambia (en el lugar) el id del material de un objeto, de sus caras o de una capa; uno que no llegó se quita. */
export function remapMaterial<T extends Bearer>(b: T, ids: ReadonlyMap<string, string>): T {
  const solid = solidOf(b)
  if (solid && hasLooks(solid)) remapLooks(solid, (id) => ids.get(id))
  if (b.material === undefined) return b
  const id = ids.get(b.material)
  if (id) b.material = id
  else delete b.material
  return b
}

/** Lo que se guarda: el dibujo sin las imágenes que ya no usa ningún material, del dibujo o de sus bibliotecas. */
export function withUsedTextures(d: DocumentData): DocumentData {
  if (!d.textures) return d
  const used = imagesUsed([...(d.materials ?? []), ...((d.materialLibraries ?? []).flatMap((l) => l.materials) as MaterialDef[])])
  const kept = Object.fromEntries(Object.entries(d.textures).filter(([k]) => used.has(k)))
  const { textures: _all, ...rest } = d
  void _all
  return Object.keys(kept).length ? { ...rest, textures: kept } : rest
}
