import { useSyncExternalStore } from 'react'

/** Materiales favoritos de la biblioteca de fábrica: son de la persona, no del dibujo, y quedan en su navegador. */
const KEY = 'cota.render.favorites'

export function readFavorites(json: string | null | undefined): ReadonlySet<string> {
  try {
    const v: unknown = JSON.parse(json ?? '[]')
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 500) : [])
  } catch {
    return new Set()
  }
}

let list: ReadonlySet<string> | null = null
const listeners = new Set<() => void>()
const load = (): ReadonlySet<string> => {
  if (list) return list
  try {
    return (list = readFavorites(globalThis.localStorage?.getItem(KEY)))
  } catch {
    // Almacenamiento bloqueado: valen por esta sesión.
    return (list = new Set())
  }
}

export function toggleFavorite(name: string): void {
  const next = new Set(load())
  if (!next.delete(name)) next.add(name)
  list = next
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify([...next]))
  } catch {
    // Ídem.
  }
  for (const f of listeners) f()
}

export const useFavorites = (): ReadonlySet<string> =>
  useSyncExternalStore((f) => {
    listeners.add(f)
    return () => listeners.delete(f)
  }, load)
