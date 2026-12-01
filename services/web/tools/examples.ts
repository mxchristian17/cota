import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'

/**
 * Ejemplos de la bienvenida (PRD105): copia del `examples/` de la raíz del repositorio a `examples/` del sitio los
 * dibujos que ofrece la bienvenida, con su imagen, y declara cuáles hay en `__COTA_EXAMPLES__`. Sólo se ofrecen los
 * que tienen los dos archivos; sin la carpeta (el repo privado) la lista queda vacía. En `npm run dev` se sirven
 * desde la carpeta.
 */

export interface ExampleEntry {
  file: string
  image: string
  title: string
  note: string
}

/** Los ejemplos candidatos, en el orden de las tarjetas. */
export const EXAMPLES: ExampleEntry[] = [
  { file: 'cuadro-ruta-56.cota', image: 'cuadro-ruta-56-thumb.jpg', title: 'Road bike frame', note: 'Exact solids from a STEP, with two dimensioned sheets' },
  { file: 'freno-disco.cota', image: 'freno-disco-thumb.jpg', title: 'Disc brake', note: '23 solids built with typed commands' },
  { file: 'soporte-rodamiento.cota', image: 'soporte-rodamiento-thumb.jpg', title: 'Bearing support', note: 'A 3D part and its drawing sheet' },
]

const REPO_ROOT = fileURLToPath(new URL('../../..', import.meta.url))

/** Los ejemplos cuyos dos archivos están en `dir`. */
export function availableExamples(dir: string, list: ExampleEntry[] = EXAMPLES): ExampleEntry[] {
  return list.filter((e) => existsSync(join(dir, e.file)) && existsSync(join(dir, e.image)))
}

/** Los archivos que se publican en `examples/`. */
export const exampleFiles = (list: ExampleEntry[]): string[] => list.flatMap((e) => [e.file, e.image])

const TYPES: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.cota': 'application/json', '.ccad': 'application/json' }

export function examples(dir = join(REPO_ROOT, 'examples')): Plugin {
  const list = availableExamples(dir)
  const files = new Set(exampleFiles(list))
  return {
    name: 'cota-examples',
    config: () => ({ define: { __COTA_EXAMPLES__: JSON.stringify(list) } }),
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const m = /\/examples\/([^/?#]+)/.exec(req.url ?? '')
        const name = m && decodeURIComponent(m[1])
        if (!name || !files.has(name)) return next()
        const ext = name.slice(name.lastIndexOf('.'))
        res.setHeader('Content-Type', TYPES[ext] ?? 'application/octet-stream')
        res.end(readFileSync(join(dir, name)))
      })
    },
    generateBundle() {
      for (const name of files) this.emitFile({ type: 'asset', fileName: `examples/${name}`, source: readFileSync(join(dir, name)) })
    },
  }
}
