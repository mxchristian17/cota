import type { FsDirHandle } from './fileSystem'

/**
 * Dibujos recientes: los últimos abiertos o guardados, el más reciente primero. Se guardan en IndexedDB (los
 * handles de carpeta se pueden guardar ahí, como la carpeta de trabajo) y se muestran en *File ▸ Open recent*.
 */
export type RecentEntry =
  | {
      kind: 'folder'
      /** Ruta dentro de la carpeta, con la extensión (`planos/pieza.cota`). */
      path: string
      /** Nombre sin extensión. */
      name: string
      /** La carpeta de trabajo donde está (para volver a abrirlo aunque hoy se trabaje en otra). */
      dir: FsDirHandle
      dirName: string
      /** Fecha (ISO) de la última vez que se abrió o se guardó. */
      at: string
    }
  | { kind: 'cloud'; id: string; name: string; folder: string; at: string }

/** Cuántos se recuerdan. */
export const RECENT_MAX = 12

/** ¿Es la misma carpeta? Con el handle real (`isSameEntry`); si no se puede comparar, por el nombre. */
export async function sameDir(a: FsDirHandle, b: FsDirHandle): Promise<boolean> {
  if (a === b) return true
  if (typeof a.isSameEntry === 'function') {
    try {
      return await a.isSameEntry(b)
    } catch {
      /* se compara por nombre */
    }
  }
  return a.name === b.name
}

/** ¿Las dos entradas son el mismo dibujo? */
export async function sameDrawing(a: RecentEntry, b: RecentEntry): Promise<boolean> {
  if (a.kind === 'cloud' || b.kind === 'cloud') return a.kind === 'cloud' && b.kind === 'cloud' && a.id === b.id
  return a.path.toLowerCase() === b.path.toLowerCase() && (await sameDir(a.dir, b.dir))
}

/** La lista con `entry` arriba, sin la repetida y con `max` como mucho. */
export async function rememberRecent(list: readonly RecentEntry[], entry: RecentEntry, max = RECENT_MAX): Promise<RecentEntry[]> {
  const rest: RecentEntry[] = []
  for (const e of list) if (!(await sameDrawing(e, entry))) rest.push(e)
  return [entry, ...rest].slice(0, max)
}

/** La lista sin `entry` (un archivo que ya no está). */
export async function forgetRecent(list: readonly RecentEntry[], entry: RecentEntry): Promise<RecentEntry[]> {
  const out: RecentEntry[] = []
  for (const e of list) if (!(await sameDrawing(e, entry))) out.push(e)
  return out
}

/** Lo que se lee al cargar: entradas bien formadas, ordenadas por fecha (la más reciente primero). */
export function validRecent(raw: unknown): RecentEntry[] {
  if (!Array.isArray(raw)) return []
  const ok = raw.filter(
    (e): e is RecentEntry =>
      !!e &&
      typeof e === 'object' &&
      typeof e.name === 'string' &&
      typeof e.at === 'string' &&
      ((e.kind === 'folder' && typeof e.path === 'string' && !!e.dir && typeof e.dirName === 'string') || (e.kind === 'cloud' && typeof e.id === 'string')),
  )
  return ok.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0)).slice(0, RECENT_MAX)
}

/** Dónde está: carpeta de trabajo y subcarpeta, o «Cloud» y su carpeta. */
export function recentWhere(e: RecentEntry): string {
  if (e.kind === 'cloud') return e.folder ? `Cloud/${e.folder}` : 'Cloud'
  const i = e.path.lastIndexOf('/')
  return i >= 0 ? `${e.dirName}/${e.path.slice(0, i)}` : e.dirName
}

const pad = (n: number) => String(n).padStart(2, '0')

/** Fecha corta y relativa: «today 14:30», «yesterday 09:05», «Mon 18:20» (esta semana), «12/03/2026». */
export function recentWhen(iso: string, now = new Date()): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const days = Math.round((day(now) - day(d)) / 86_400_000)
  if (days === 0) return `today ${time}`
  if (days === 1) return `yesterday ${time}`
  if (days > 1 && days < 7) return `${d.toLocaleDateString('en', { weekday: 'short' })} ${time}`
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`
}
