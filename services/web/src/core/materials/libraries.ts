import { freeName, imagesUsed, readMaterial } from './material'
import { MAP_SLOTS, type MaterialDef } from './types'

/** Un material guardado en una biblioteca propia, con su carpeta si tiene. */
export type SavedMaterial = Omit<MaterialDef, 'id'> & { group?: string }

/** Biblioteca de materiales del usuario: se guarda con el dibujo, la use alguna pieza o no. */
export interface MaterialLibraryDef {
  id: string
  name: string
  materials: SavedMaterial[]
}

export interface LibraryHost {
  readonly libraries: readonly MaterialLibraryDef[]
  setLibraries(list: MaterialLibraryDef[]): void
}

const NAME_MAX = 80
const text = (v: unknown): string => (typeof v === 'string' ? v.trim().slice(0, NAME_MAX) : '')

function readSaved(raw: unknown): SavedMaterial | null {
  const m = readMaterial({ ...(raw as object), id: 'x' })
  if (!m) return null
  const { id: _id, ...rest } = m
  void _id
  const group = text((raw as { group?: unknown }).group)
  return group ? { ...rest, group } : rest
}

/** Bibliotecas de un archivo: sólo lo que se entiende. */
export function readLibraries(raw: unknown): MaterialLibraryDef[] {
  if (!Array.isArray(raw)) return []
  const out: MaterialLibraryDef[] = []
  for (const l of raw as Array<Partial<MaterialLibraryDef> | null>) {
    const name = text(l?.name)
    if (!name) continue
    const id = text(l?.id)
    out.push({ id: id && !out.some((x) => x.id === id) ? id : nextLibraryId(out), name, materials: Array.isArray(l?.materials) ? l.materials.flatMap((m) => readSaved(m) ?? []) : [] })
  }
  return out
}

function nextLibraryId(list: readonly MaterialLibraryDef[]): string {
  let i = 1
  while (list.some((l) => l.id === `ML${i}`)) i++
  return `ML${i}`
}

export function addLibrary(host: LibraryHost, name: string, materials: SavedMaterial[] = []): MaterialLibraryDef {
  const made = { id: nextLibraryId(host.libraries), name: freeName(text(name) || 'My materials', host.libraries.map((l) => l.name)), materials }
  host.setLibraries([...host.libraries, made])
  return made
}

export function patchLibrary(host: LibraryHost, id: string, patch: Partial<Pick<MaterialLibraryDef, 'name' | 'materials'>>): void {
  host.setLibraries(host.libraries.map((l) => (l.id === id ? { ...l, ...patch } : l)))
}

export function removeLibrary(host: LibraryHost, id: string): void {
  host.setLibraries(host.libraries.filter((l) => l.id !== id))
}

/** Guarda un material. Uno con su nombre en la misma carpeta se reemplaza: es la forma de actualizarlo. */
export function saveToLibrary(host: LibraryHost, id: string, m: Omit<MaterialDef, 'id'>, group = ''): void {
  const lib = host.libraries.find((l) => l.id === id)
  const saved = readSaved({ ...m, group })
  if (!lib || !saved) return
  const at = lib.materials.findIndex((x) => x.name.toLowerCase() === saved.name.toLowerCase() && (x.group ?? '') === (saved.group ?? ''))
  patchLibrary(host, id, { materials: at < 0 ? [...lib.materials, saved] : lib.materials.map((x, i) => (i === at ? saved : x)) })
}

// --- Archivo .cotamat -------------------------------------------------------------------------------------

export const LIBRARY_FILE_EXT = '.cotamat'
const FORMAT = 'cotamat'
/** Una imagen incluida, nunca una dirección: abrir una biblioteca no sale a buscar nada. */
const IMAGE = /^data:image\/(?:png|jpeg|webp|avif);base64,[a-z0-9+/=]+$/i

/** La biblioteca como archivo, con las imágenes que usa. */
export function writeLibraryFile(lib: MaterialLibraryDef, texture: (key: string) => string | undefined): string {
  const textures: Record<string, string> = {}
  for (const k of imagesUsed(lib.materials as MaterialDef[])) {
    const url = texture(k)
    if (url !== undefined) textures[k] = url
  }
  return JSON.stringify({ format: FORMAT, version: 1, name: lib.name, materials: lib.materials, textures })
}

/** Lee un `.cotamat` y suma sus imágenes con `addTexture`; null si no es uno. */
export function readLibraryFile(json: string, addTexture: (url: string) => string): { name: string; materials: SavedMaterial[] } | null {
  let raw: { format?: unknown; name?: unknown; materials?: unknown; textures?: Record<string, unknown> }
  try {
    raw = JSON.parse(json)
  } catch {
    return null
  }
  if (!raw || typeof raw !== 'object' || raw.format !== FORMAT || !Array.isArray(raw.materials)) return null
  const materials = raw.materials.flatMap((m) => readSaved(m) ?? [])
  for (const m of materials)
    for (const slot of MAP_SLOTS) {
      const t = m.maps?.[slot]
      if (!t || !('image' in t)) continue
      const url = Object.hasOwn(raw.textures ?? {}, t.image) ? raw.textures![t.image] : undefined
      if (typeof url === 'string' && IMAGE.test(url)) m.maps![slot] = { image: addTexture(url) }
      else delete m.maps![slot]
    }
  return { name: text(raw.name) || 'My materials', materials }
}
