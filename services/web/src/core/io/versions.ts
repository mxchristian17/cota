/**
 * Autoversionado: cada guardado de un dibujo con `meta.autoVersion` deja además una copia numerada. En la
 * carpeta de trabajo van en `<carpeta del dibujo>/.versions/<nombre>/<nombre> v003.cota` (una carpeta oculta: la lista
 * de OPEN las salta). Puro y testeable.
 */
import { DRAWING_EXT, joinPath, sanitizeSegment, stripExtension } from './paths'

export const VERSIONS_DIR = '.versions'

const baseName = (name: string): string => sanitizeSegment(stripExtension(name)) || 'drawing1'

/** Carpeta de las versiones del dibujo `name` guardado en `docFolder`. */
export function versionFolder(docFolder: string, name: string): string {
  return joinPath(joinPath(docFolder, VERSIONS_DIR), baseName(name))
}

/** `pieza v003.cota`: tres cifras para que el explorador del sistema las ordene bien hasta la 999. */
export function versionFileName(name: string, n: number, ext: string = DRAWING_EXT): string {
  return `${baseName(name)} v${String(n).padStart(3, '0')}${ext}`
}

/** Número de una versión por el nombre de su archivo (`pieza v012.cota` → 12), o null si no es una. */
export function versionNumber(fileName: string, ext: string = DRAWING_EXT): number | null {
  if (!fileName.toLowerCase().endsWith(ext)) return null
  const m = / v(\d+)$/i.exec(fileName.slice(0, -ext.length))
  if (!m) return null
  const n = Number(m[1])
  return n > 0 ? n : null
}

/** La siguiente a la más alta (no pisa ninguna, aunque falten números en el medio). */
export function nextVersion(existing: Iterable<number>): number {
  let max = 0
  for (const n of existing) if (n > max) max = n
  return max + 1
}

/** Una versión para listar: número, fecha ISO y, en la carpeta, la ruta del archivo. */
export interface VersionInfo {
  n: number
  at: string
  path?: string
}

/** Versiones de la carpeta (nombre de archivo y fecha) ordenadas de la última a la primera. */
export function folderVersions(folder: string, files: { name: string; lastModified: number }[], ext: string = DRAWING_EXT): VersionInfo[] {
  const out: VersionInfo[] = []
  for (const f of files) {
    const n = versionNumber(f.name, ext)
    if (n !== null) out.push({ n, at: new Date(f.lastModified || 0).toISOString(), path: joinPath(folder, f.name) })
  }
  return out.sort((a, b) => b.n - a.n)
}
