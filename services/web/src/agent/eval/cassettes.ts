import { parseCassette, type Cassette } from './replayProvider'

/** Archivos de `cassettes/` (Vite/Vitest los incluye al compilar el test). */
const FILES = import.meta.glob('./cassettes/*.json', { eager: true, import: 'default' })

/** Cassettes del set por id de caso (el nombre del archivo). */
export const CASSETTES: ReadonlyMap<string, Cassette> = new Map(
  Object.entries(FILES).map(([path, data]) => [path.replace(/^.*\/|\.json$/g, ''), parseCassette(data)]),
)
